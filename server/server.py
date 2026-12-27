"""AgroSense server: farmer app, AI advice, officer review and impact dashboard.

Start:  py agrosense/server/server.py      then open http://localhost:8010
Officers and pilot managers use             http://localhost:8010/officer
"""

import base64
import binascii
import csv
import hashlib
import hmac
import io
import json
import logging
import os
import re
import secrets
import statistics
import threading
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from queue import Queue
from typing import Literal

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from PIL import Image
from pydantic import BaseModel, Field

HERE = Path(__file__).resolve().parent
WEB = HERE.parent  # the app files stay in the repository root, so GitHub Pages also works
load_dotenv(WEB / ".env")
load_dotenv(WEB.parent / ".env")

import ai  # noqa: E402  (after the settings in .env are loaded)
import database  # noqa: E402
from database import db  # noqa: E402

# Outside the repository on purpose: farmers' data must never be uploaded to GitHub by accident
DATA = Path(os.getenv("DATA_DIR") or WEB.parent / "agrosense_data")
PHOTOS = DATA / "photos"
DATA.mkdir(parents=True, exist_ok=True)
database.use_file(DATA / "agrosense.db")

TIMOR_TZ = timezone(timedelta(hours=9))
AI_PER_FARMER_PER_DAY = int(os.getenv("AI_PER_FARMER_PER_DAY", "20"))
AI_PER_DAY = int(os.getenv("AI_PER_DAY", "300"))
AI_EXAMPLE_PER_DAY = int(os.getenv("AI_EXAMPLE_PER_DAY", "100"))  # visitors must not use up the farmers' share
MAX_PHOTO_BYTES = 6_000_000
MAX_VOICE_BYTES = 1_200_000  # 30 seconds and a little more
RETRY_SECONDS = 180
SESSION_HOURS = 12
REFERENCE = json.loads((WEB / "data" / "crops.json").read_text(encoding="utf-8"))
MUNICIPALITIES = {m["id"]: m["naran"] for m in REFERENCE["municipalities"]}

log = logging.getLogger("agrosense")

# ---------- database ----------

TABLES = f"""
CREATE TABLE IF NOT EXISTS farmers (
    id TEXT PRIMARY KEY, secret_hash TEXT NOT NULL, name TEXT NOT NULL, municipality TEXT NOT NULL,
    gender TEXT NOT NULL, age_group TEXT NOT NULL, created TEXT NOT NULL,
    demo INTEGER NOT NULL DEFAULT 0, phone TEXT, pin_hash TEXT, profile TEXT, ai_consent TEXT);
CREATE TABLE IF NOT EXISTS devices (
    token_hash TEXT PRIMARY KEY, farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS records (
    farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE, id TEXT NOT NULL, kind TEXT NOT NULL,
    data TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL, PRIMARY KEY (farmer_id, id));
CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY, farmer_id TEXT NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
    text TEXT NOT NULL, has_photo INTEGER NOT NULL, asked TEXT NOT NULL, received TEXT NOT NULL,
    ai_answer TEXT, crop TEXT, certainty TEXT, urgent INTEGER NOT NULL DEFAULT 0,
    verdict TEXT, final_answer TEXT, reviewer TEXT, reviewed TEXT, helped INTEGER, context TEXT);
CREATE TABLE IF NOT EXISTS photos (
    question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE, data {database.BYTES} NOT NULL);
CREATE TABLE IF NOT EXISTS library (
    id {database.AUTO_ID}, title TEXT NOT NULL, crop TEXT NOT NULL, body TEXT NOT NULL,
    checked_by TEXT, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_calls (farmer_id TEXT NOT NULL, day TEXT NOT NULL, question_id TEXT);
"""


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def today():
    return datetime.now(TIMOR_TZ).date().isoformat()


def init_db():
    with db() as con:
        con.lock()
        for statement in TABLES.split(";"):
            if statement.strip():
                con.execute(statement)
        database.add_missing_columns(con, "farmers", {"phone": "TEXT", "pin_hash": "TEXT", "profile": "TEXT", "ai_consent": "TEXT"})
        database.add_missing_columns(con, "ai_calls", {"question_id": "TEXT"})
        con.execute("CREATE INDEX IF NOT EXISTS q_farmer ON questions(farmer_id, asked)")
        con.execute("CREATE UNIQUE INDEX IF NOT EXISTS f_phone ON farmers(phone)")
        if not con.execute("SELECT 1 FROM library LIMIT 1").fetchone():
            for g in json.loads((HERE / "starter_guides.json").read_text(encoding="utf-8")):
                # checked_by stays empty: the app labels these "not checked yet" until an officer approves them
                con.execute("INSERT INTO library (title, crop, body, updated) VALUES (?, ?, ?, ?)", (g["title"], g["crop"], g["body"], now()))
    move_old_photos()


def move_old_photos():
    """Older versions kept photos as files. Each file is removed only after its copy is safely in the database."""
    for file in PHOTOS.glob("*.jpg") if PHOTOS.is_dir() else ():
        with db() as con:
            if not con.execute("SELECT 1 FROM questions WHERE id = ?", (file.stem,)).fetchone():
                continue
            con.execute("INSERT INTO photos VALUES (?, ?) ON CONFLICT DO NOTHING", (file.stem, file.read_bytes()))
        file.unlink()


def officer_password():
    """From .env, or created once and kept in the data folder."""
    value = os.getenv("OFFICER_PASSWORD", "").strip()
    if value:
        return value
    if database.POSTGRES:
        raise SystemExit("Set OFFICER_PASSWORD: a password made here would be lost at the next restart.")
    file = DATA / "officer_password.txt"
    if not file.exists():
        file.write_text(secrets.token_urlsafe(12), encoding="utf-8")
    return file.read_text(encoding="utf-8").strip()


init_db()
OFFICER_PASSWORD = officer_password()


@asynccontextmanager
async def lifespan(_):
    threading.Thread(target=retry_forever, daemon=True).start()
    if ai.is_configured():
        threading.Thread(target=ai.warm_up, daemon=True).start()
    yield


app = FastAPI(title="AgroSense", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


# Only needed when the app is on another address (for example GitHub Pages) than this server
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]


@app.middleware("http")
async def protect(request: Request, call_next):
    length = request.headers.get("content-length", "")
    if request.method in ("POST", "PUT") and (not length.isdigit() or int(length) > MAX_PHOTO_BYTES * 3 // 2):
        return Response("Too large", status_code=413)
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
        "connect-src 'self' https://api.open-meteo.com https://archive-api.open-meteo.com; object-src 'none'; frame-ancestors 'none'")
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    else:
        response.headers["Cache-Control"] = "no-cache"
    return response


if ALLOWED_ORIGINS:
    app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["GET", "POST", "PUT", "DELETE"],
                       allow_headers=["Content-Type", "X-Farmer", "X-Secret"])


# ---------- farmers ----------

ID = r"^[0-9a-f-]{36}$"


Municipality = Literal[tuple(MUNICIPALITIES)]
Gender = Literal["woman", "man", "unsaid"]
AgeGroup = Literal["under35", "35plus", "unsaid"]


class VisitorIn(BaseModel):
    """Someone looking around with the example farm. Never counted as a farmer."""
    name: str = Field(min_length=1, max_length=80)
    municipality: Municipality
    gender: Gender
    age_group: AgeGroup
    consent: Literal[True]
    demo: Literal[True]


class ProfileIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    municipality: Municipality
    post: str = Field(default="", max_length=60)
    suco: str = Field(default="", max_length=60)
    aldeia: str = Field(default="", max_length=60)
    gender: Gender = "unsaid"
    age_group: AgeGroup = "unsaid"
    consent: Literal[True]


class LoginPhoneIn(BaseModel):
    phone: str = Field(max_length=30)
    pin: str = Field(pattern=r"^[0-9]{6}$")


class RegisterIn(ProfileIn, LoginPhoneIn):
    pass


class PinIn(BaseModel):
    old: str = Field(pattern=r"^[0-9]{6}$")
    new: str = Field(pattern=r"^[0-9]{6}$")


class RecordIn(BaseModel):
    id: str = Field(pattern=r"^[0-9a-z-]{6,40}$")
    kind: Literal["farms", "plantings", "money"]
    data: dict[str, str | float | int | None] = Field(max_length=12)
    deleted: bool = False


class RecordsIn(BaseModel):
    records: list[RecordIn] = Field(max_length=100)


class CropIn(BaseModel):
    crop: str = Field(min_length=1, max_length=40)
    days: int = Field(ge=0, le=20_000)
    area: float = Field(default=0, ge=0, le=10_000, allow_inf_nan=False)


class DayIn(BaseModel):
    day: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    rain: float = Field(ge=0, le=2000, allow_inf_nan=False)
    low: float = Field(ge=-30, le=60, allow_inf_nan=False)
    high: float = Field(ge=-30, le=60, allow_inf_nan=False)


class SeasonIn(BaseModel):
    """Rain in the municipality over the last 60 days with data, and the 2001-2020 mean for the same days."""
    rain: float = Field(ge=0, le=20_000, allow_inf_nan=False)
    normal: float = Field(gt=0, le=20_000, allow_inf_nan=False)
    until: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


class ContextIn(BaseModel):
    """What the app knows about this farm when the question is asked."""
    crops: list[CropIn] = Field(default=[], max_length=12)
    forecast: list[DayIn] = Field(default=[], max_length=7)
    season: SeasonIn | None = None
    lang: Literal["tet", "en"] = "tet"  # language of the app, used when the question itself does not show it


class QuestionIn(BaseModel):
    text: str = Field(default="", max_length=2000)
    photo: str | None = None  # base64 JPEG
    asked: datetime
    context: ContextIn = ContextIn()


class HelpedIn(BaseModel):
    helped: bool


def hash_secret(secret):
    return hashlib.sha256(secret.encode()).hexdigest()  # secret is 256 random bits, so a plain hash is enough


def farmer_headers(x_farmer: str = Header(pattern=ID), x_secret: str = Header(min_length=32, max_length=128)):
    return x_farmer, hash_secret(x_secret)


def current_farmer(who=Depends(farmer_headers)):
    with db() as con:
        row = con.execute("SELECT f.* FROM farmers f WHERE f.id = ? AND (f.secret_hash = ? OR EXISTS "
                          "(SELECT 1 FROM devices d WHERE d.farmer_id = f.id AND d.token_hash = ?))", (who[0], who[1], who[1])).fetchone()
    if not row:
        raise HTTPException(401, "Unknown farmer")
    return dict(row)


def real_farmer(farmer=Depends(current_farmer)):
    if farmer["demo"]:
        raise HTTPException(403, "The example farm has no account")
    return farmer


def check_id(value):
    if not re.match(ID, value):
        raise HTTPException(422, "Bad id")


@app.put("/api/farmer")
def save_visitor(body: VisitorIn, who=Depends(farmer_headers)):
    place = MUNICIPALITIES[body.municipality]
    with db() as con:
        con.execute("INSERT INTO farmers (id, secret_hash, name, municipality, gender, age_group, created, demo) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING",
                    (who[0], who[1], body.name.strip(), place, body.gender, body.age_group, now()))
        if not con.execute("SELECT 1 FROM farmers WHERE id = ? AND secret_hash = ? AND demo = 1", who).fetchone():
            raise HTTPException(401, "Unknown farmer")
    return {"ok": True}


# ---------- accounts: phone number and a 6-digit PIN ----------

class Limiter:
    """Counts tries in the last 15 minutes. Kept in memory: a restart clears it."""

    def __init__(self, most):
        self.most, self.tries, self.guard = most, {}, threading.Lock()

    def check(self, key):
        with self.guard:
            self.tries[key] = [t for t in self.tries.get(key, []) if t > time.time() - 900]
            if len(self.tries) > 5000:
                self.tries = {k: v for k, v in self.tries.items() if v and v[-1] > time.time() - 900}
            if len(self.tries.get(key, [])) >= self.most:
                raise HTTPException(429, "Too many tries. Wait 15 minutes.")

    def add(self, key):
        with self.guard:
            self.tries.setdefault(key, []).append(time.time())

    def clear(self, key):
        with self.guard:
            self.tries.pop(key, None)


wrong_pins = Limiter(8)        # per phone number, so changing address does not help
new_accounts = Limiter(30)     # per address: a whole village may share one


def clean_phone(value):
    """+670 7712 3456, 670 77123456 and 77123456 are the same number."""
    digits = re.sub(r"\D", "", value).removeprefix("00")
    if len(digits) == 8 and digits[0] == "7":
        digits = "670" + digits
    if not 9 <= len(digits) <= 15:
        raise HTTPException(422, "phone")
    return "+" + digits


PIN_COST = 2**14  # makes guessing slow; the tests use less


def hash_pin(pin, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + ":" + hashlib.scrypt(pin.encode(), salt=salt.encode(), n=PIN_COST, r=8, p=1).hex()


NO_ACCOUNT = hash_pin("none")


def pin_matches(pin, stored):
    return hmac.compare_digest(hash_pin(pin, stored.split(":")[0]), stored)


def new_device(con, farmer_id):
    token = secrets.token_hex(32)
    con.execute("INSERT INTO devices VALUES (?, ?, ?)", (hash_secret(token), farmer_id, now()))
    return token


def public_profile(row):
    more = json.loads(row["profile"] or "{}")
    return {"name": row["name"], "phone": row["phone"], "gender": row["gender"], "age_group": row["age_group"], "created": row["created"],
            "ai_consent": bool(row["ai_consent"]), "municipality": more.get("municipality", "dili"),
            **{k: more.get(k, "") for k in ("post", "suco", "aldeia")}}


def profile_columns(body):
    return (body.name.strip(), MUNICIPALITIES[body.municipality], body.gender, body.age_group,
            json.dumps({"municipality": body.municipality, "post": body.post.strip(), "suco": body.suco.strip(), "aldeia": body.aldeia.strip()}))


@app.post("/api/account")
def register(body: RegisterIn, request: Request):
    address = request.client.host if request.client else "?"
    new_accounts.check(address)
    phone, farmer_id, pin_hash = clean_phone(body.phone), str(uuid.uuid4()), hash_pin(body.pin)
    with db() as con:
        con.lock()
        if con.execute("SELECT 1 FROM farmers WHERE phone = ?", (phone,)).fetchone():
            raise HTTPException(409, "phone_used")
        con.execute("INSERT INTO farmers (name, municipality, gender, age_group, profile, id, secret_hash, created, demo, phone, pin_hash) "
                    "VALUES (?, ?, ?, ?, ?, ?, '', ?, 0, ?, ?)", (*profile_columns(body), farmer_id, now(), phone, pin_hash))
        token = new_device(con, farmer_id)
        row = con.execute("SELECT * FROM farmers WHERE id = ?", (farmer_id,)).fetchone()
    new_accounts.add(address)
    return {"id": farmer_id, "token": token, "profile": public_profile(row)}


@app.post("/api/login")
def farmer_login(body: LoginPhoneIn):
    phone = clean_phone(body.phone)
    wrong_pins.check(phone)
    with db() as con:
        row = con.execute("SELECT * FROM farmers WHERE phone = ?", (phone,)).fetchone()
    if not pin_matches(body.pin, row["pin_hash"] if row else NO_ACCOUNT):  # same time and answer when the number is unknown
        wrong_pins.add(phone)
        raise HTTPException(401, "wrong")
    wrong_pins.clear(phone)
    with db() as con:
        token = new_device(con, row["id"])
    return {"id": row["id"], "token": token, "profile": public_profile(row)}


@app.post("/api/logout")
def farmer_logout(who=Depends(farmer_headers)):
    with db() as con:
        con.execute("DELETE FROM devices WHERE farmer_id = ? AND token_hash = ?", who)
    return {"ok": True}


@app.get("/api/account")
def account(farmer=Depends(real_farmer)):
    return public_profile(farmer)


@app.put("/api/account")
def change_account(body: ProfileIn, farmer=Depends(real_farmer)):
    with db() as con:
        con.execute("UPDATE farmers SET name = ?, municipality = ?, gender = ?, age_group = ?, profile = ? WHERE id = ?",
                    (*profile_columns(body), farmer["id"]))
        return public_profile(con.execute("SELECT * FROM farmers WHERE id = ?", (farmer["id"],)).fetchone())


@app.put("/api/account/pin")
def change_pin(body: PinIn, farmer=Depends(real_farmer), who=Depends(farmer_headers)):
    wrong_pins.check(farmer["phone"])
    if not pin_matches(body.old, farmer["pin_hash"]):
        wrong_pins.add(farmer["phone"])
        raise HTTPException(403, "wrong")
    with db() as con:
        con.execute("UPDATE farmers SET pin_hash = ? WHERE id = ?", (hash_pin(body.new), farmer["id"]))
        con.execute("DELETE FROM devices WHERE farmer_id = ? AND token_hash != ?", who)  # other phones must log in again
    return {"ok": True}


@app.put("/api/consent")
def consent(farmer=Depends(real_farmer)):
    with db() as con:
        con.execute("UPDATE farmers SET ai_consent = COALESCE(ai_consent, ?) WHERE id = ?", (now(), farmer["id"]))
    return {"ok": True}


@app.delete("/api/farmer")
def delete_farmer(farmer=Depends(current_farmer)):
    """The account and everything in it: records, questions, photos and logins."""
    with db() as con:
        con.execute("DELETE FROM farmers WHERE id = ?", (farmer["id"],))
        con.execute("DELETE FROM ai_calls WHERE farmer_id = ?", (farmer["id"],))
    return {"ok": True}


@app.delete("/api/questions")
def delete_questions(farmer=Depends(current_farmer)):
    with db() as con:
        con.execute("DELETE FROM questions WHERE farmer_id = ?", (farmer["id"],))
    return {"ok": True}


# ---------- farm and money records ----------

MAX_RECORDS = 5000


def all_records(con, farmer_id):
    return [{"id": r["id"], "kind": r["kind"], "data": json.loads(r["data"])} for r in con.execute(
        "SELECT id, kind, data FROM records WHERE farmer_id = ? AND deleted = 0 ORDER BY id", (farmer_id,))]


@app.get("/api/records")
def get_records(farmer=Depends(real_farmer)):
    with db() as con:
        return {"records": all_records(con, farmer["id"])}


@app.put("/api/records")
def put_records(body: RecordsIn, farmer=Depends(real_farmer)):
    """The phone sends what changed and gets everything back. Safe to send twice. A deleted record stays deleted."""
    if any(isinstance(v, str) and len(v) > 200 for r in body.records for v in r.data.values()):
        raise HTTPException(422, "Text too long")
    with db() as con:
        if con.execute("SELECT COUNT(*) FROM records WHERE farmer_id = ?", (farmer["id"],)).fetchone()[0] + len(body.records) > MAX_RECORDS:
            raise HTTPException(413, "Too many records")
        for r in body.records:
            data = "{}" if r.deleted else json.dumps(r.data, allow_nan=False)
            con.execute("INSERT INTO records (farmer_id, id, kind, data, deleted, updated) VALUES (?, ?, ?, ?, ?, ?) "
                        "ON CONFLICT (farmer_id, id) DO UPDATE SET data = excluded.data, deleted = excluded.deleted, updated = excluded.updated "
                        "WHERE records.deleted = 0", (farmer["id"], r.id, r.kind, data, r.deleted, now()))
        return {"records": all_records(con, farmer["id"])}


def public_question(row):
    return {
        "id": row["id"], "text": row["text"], "has_photo": bool(row["has_photo"]), "asked": row["asked"],
        "answer": row["final_answer"] or row["ai_answer"],
        "status": "checked" if row["verdict"] else "ai" if row["ai_answer"] else "waiting",
        "corrected": row["verdict"] in ("partly", "wrong"),
        "certainty": row["certainty"], "reviewer": row["reviewer"],
        "helped": None if row["helped"] is None else bool(row["helped"]),
    }


@app.get("/api/me")
def me(farmer=Depends(current_farmer)):
    with db() as con:
        questions = con.execute("SELECT * FROM questions WHERE farmer_id = ? ORDER BY asked DESC LIMIT 100",
                                (farmer["id"],)).fetchall()
    return {"questions": [public_question(q) for q in questions]}


@app.get("/api/status")
def status():
    """Lets the app see that a server is connected, and whether the AI is switched on."""
    return {"app": "agrosense", "ai": ai.is_configured()}


@app.get("/api/library")
def library():
    with db() as con:
        return [dict(r) for r in con.execute(
            "SELECT id, title, crop, body, checked_by FROM library ORDER BY checked_by IS NULL, title")]


def words(text):
    return {w for w in re.findall(r"[^\W\d_]{4,}", text.lower())}


def related_guides(con, text):
    """Officer-checked guides sharing the most words with the question."""
    asked = words(text)
    scored = []
    for g in con.execute("SELECT title, crop, body FROM library WHERE checked_by IS NOT NULL"):
        score = 3 * len(asked & words(g["title"] + " " + g["crop"])) + len(asked & words(g["body"]))
        if score >= 2:
            scored.append((score, dict(g)))
    scored.sort(key=lambda s: -s[0])
    return [g for _, g in scored[:3]]


def read_photo(encoded):
    """Decode, check and re-save the photo. Re-saving also removes hidden data such as GPS position."""
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > MAX_PHOTO_BYTES:
            raise HTTPException(413, "Photo too large")
        with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as img:
            if img.width * img.height > 40_000_000:
                raise HTTPException(413, "Photo too large")
            img = img.convert("RGB")
            img.thumbnail((1600, 1600))
            out = io.BytesIO()
            img.save(out, "JPEG", quality=85)
            return out.getvalue()
    except (binascii.Error, ValueError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Photo could not be read")


def read_saved_photo(con, qid):
    row = con.execute("SELECT data FROM photos WHERE question_id = ?", (qid,)).fetchone()
    return bytes(row["data"]) if row else None


def take_ai_turn(con, farmer_id, demo, qid):
    """Count this AI call, unless a daily limit is reached. Limits stop one person using up the free quota."""
    day = today()
    mine = con.execute("SELECT COUNT(*) FROM ai_calls WHERE farmer_id = ? AND day = ?", (farmer_id, day)).fetchone()[0]
    everyone = con.execute("SELECT COUNT(*) FROM ai_calls WHERE day = ?", (day,)).fetchone()[0]
    visitors = con.execute("SELECT COUNT(*) FROM ai_calls c JOIN farmers f ON f.id = c.farmer_id WHERE c.day = ? AND f.demo = 1", (day,)).fetchone()[0]
    if mine >= AI_PER_FARMER_PER_DAY or everyone >= AI_PER_DAY or (demo and visitors >= AI_EXAMPLE_PER_DAY):
        return False
    con.execute("INSERT INTO ai_calls (farmer_id, day, question_id) VALUES (?, ?, ?)", (farmer_id, day, qid))
    return True


def answer_with_ai(qid, on_text=None):
    """Try to add an AI answer. If it fails the question stays saved for an officer. Returns the result, or False."""
    if not ai.is_configured():
        return False
    with db() as con:
        con.lock()
        q = con.execute("SELECT q.*, f.municipality, f.demo FROM questions q JOIN farmers f ON f.id = q.farmer_id "
                        "WHERE q.id = ? AND q.ai_answer IS NULL AND q.verdict IS NULL", (qid,)).fetchone()
        if not q or not take_ai_turn(con, q["farmer_id"], q["demo"], qid):
            return False
        history = [{"text": h["text"], "answer": h["final_answer"] or h["ai_answer"]} for h in con.execute(
            "SELECT * FROM questions WHERE farmer_id = ? AND id != ? AND COALESCE(final_answer, ai_answer) IS NOT NULL "
            "ORDER BY asked DESC LIMIT 3", (q["farmer_id"], qid))][::-1]
        guides = related_guides(con, q["text"])
        photo = read_saved_photo(con, qid) if q["has_photo"] else None
    try:
        result = ai.ask(q["text"], photo, q["municipality"], history, guides, json.loads(q["context"] or "{}"),
                        on_text=on_text)
    except Exception as err:
        log.warning("AI could not answer %s: %s", qid, type(err).__name__)
        with db() as con:  # a failed try does not use up the farmer's daily limit
            con.execute("DELETE FROM ai_calls WHERE question_id = ?", (qid,))
        someone_waits.set()
        return False
    with db() as con:  # if an officer answered in the meantime, the officer's answer wins
        con.execute("UPDATE questions SET ai_answer = ?, crop = ?, certainty = ?, urgent = ? "
                    "WHERE id = ? AND verdict IS NULL",
                    (result["answer"], result["crop"], result["certainty"], result["urgent"], qid))
    return result


someone_waits = threading.Event()  # so an idle server does not keep waking the online database
someone_waits.set()


def retry_waiting():
    """Try again for questions the AI could not answer, for example when Google was busy."""
    newest = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat(timespec="seconds")
    oldest = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat(timespec="seconds")
    with db() as con:
        ids = [r["id"] for r in con.execute(
            "SELECT id FROM questions WHERE ai_answer IS NULL AND verdict IS NULL AND received BETWEEN ? AND ? "
            "ORDER BY RANDOM() LIMIT 10", (oldest, newest))]
        if not ids and not con.execute("SELECT 1 FROM questions WHERE ai_answer IS NULL AND verdict IS NULL AND received > ? LIMIT 1",
                                       (oldest,)).fetchone():
            someone_waits.clear()
    failures = 0
    for qid in ids:
        failures += not answer_with_ai(qid)
        if failures == 2:  # probably still busy: wait for the next round
            break


def retry_forever():
    while True:
        time.sleep(RETRY_SECONDS)
        try:
            if someone_waits.is_set():
                retry_waiting()
        except Exception:
            log.exception("Retry round failed")


def question_row(qid):
    with db() as con:
        return con.execute("SELECT * FROM questions WHERE id = ?", (qid,)).fetchone()


def answer_events(qid):
    """The AI works in its own thread: if the phone loses its signal halfway, the full answer is still saved."""
    events = Queue()

    def work():
        result = False
        try:
            result = answer_with_ai(qid, on_text=lambda text: events.put({"text": text}))
        except Exception:
            log.exception("Answer failed")
        row = question_row(qid)
        events.put({"question": public_question(row) if row else None, "next": (result or {}).get("next", [])})

    threading.Thread(target=work, daemon=True).start()
    while True:
        event = events.get()
        yield event
        if "question" in event:
            return


def live(events):
    return StreamingResponse((json.dumps(e, ensure_ascii=False) + "\n" for e in events),
                             media_type="application/x-ndjson", headers={"X-Accel-Buffering": "no"})


@app.put("/api/questions/{qid}")
def ask_question(qid: str, body: QuestionIn, stream: bool = False, farmer=Depends(current_farmer)):
    """Safe to send twice: phones with weak signal retry with the same id.

    With ?stream=1 the reply is one JSON object per line: {"text": answer so far} many times, then {"question": ...}.
    """
    check_id(qid)
    text = body.text.strip()
    photo = read_photo(body.photo) if body.photo else None
    if not text and not photo:
        raise HTTPException(422, "Empty question")
    asked = body.asked if body.asked.tzinfo else body.asked.replace(tzinfo=timezone.utc)
    asked = min(asked.astimezone(timezone.utc), datetime.now(timezone.utc)).isoformat(timespec="seconds")

    with db() as con:
        con.lock()
        old = con.execute("SELECT * FROM questions WHERE id = ?", (qid,)).fetchone()
        if old:
            if old["farmer_id"] != farmer["id"]:
                raise HTTPException(409, "Id already used")
            return live([{"question": public_question(old), "next": []}]) if stream else public_question(old)
        con.execute("INSERT INTO questions (id, farmer_id, text, has_photo, asked, received, context) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (qid, farmer["id"], text, bool(photo), asked, now(), body.context.model_dump_json()))
        if photo:
            con.execute("INSERT INTO photos VALUES (?, ?)", (qid, photo))

    if stream:
        return live(answer_events(qid))
    answer_with_ai(qid)
    row = question_row(qid)
    if not row:
        raise HTTPException(410, "Deleted")
    return public_question(row)


class VoiceIn(BaseModel):
    audio: str = Field(max_length=MAX_VOICE_BYTES * 4 // 3 + 4)  # base64 WAV
    lang: Literal["tet", "en"] = "tet"


@app.post("/api/transcribe")
def transcribe(body: VoiceIn, farmer=Depends(current_farmer)):
    """Speech to text. The recording is passed on to the AI and then forgotten: it is never saved."""
    try:
        sound = base64.b64decode(body.audio, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "Sound could not be read")
    if sound[:4] != b"RIFF" or sound[8:12] != b"WAVE":
        raise HTTPException(422, "Sound could not be read")
    if not ai.is_configured():
        raise HTTPException(503, "The AI is off")
    turn = "voice-" + str(uuid.uuid4())
    with db() as con:
        con.lock()
        if not take_ai_turn(con, farmer["id"], farmer["demo"], turn):
            raise HTTPException(429, "Daily limit reached")
    try:
        text = ai.transcribe(sound, body.lang)
    except Exception as err:
        log.warning("Speech not understood: %s", type(err).__name__)
        with db() as con:
            con.execute("DELETE FROM ai_calls WHERE question_id = ?", (turn,))
        raise HTTPException(503, "The AI is busy")
    if not text:
        raise HTTPException(422, "No words heard")
    return {"text": text}


radar_cache = {"at": 0, "data": {}}
RADAR_MIN_FARMERS = 3  # fewer could point to one person


@app.get("/api/radar")
def radar():
    """Public: places where several different farmers reported urgent crop problems in the last 30 days. No names, no texts."""
    if time.time() - radar_cache["at"] > 600:
        since = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat(timespec="seconds")
        ids = {name: key for key, name in MUNICIPALITIES.items()}
        data = {}
        with db() as con:
            for row in con.execute("SELECT f.municipality AS place, q.crop AS crop, COUNT(DISTINCT q.farmer_id) AS farmers FROM questions q "
                                   "JOIN farmers f ON f.id = q.farmer_id WHERE f.demo = 0 AND q.urgent = 1 AND q.received > ? AND q.crop IS NOT NULL "
                                   "GROUP BY f.municipality, q.crop ORDER BY farmers DESC", (since,)):
                if row["farmers"] >= RADAR_MIN_FARMERS and row["place"] in ids:
                    data.setdefault(ids[row["place"]], {"crop": row["crop"], "farmers": row["farmers"]})
        radar_cache.update(at=time.time(), data=data)
    return radar_cache["data"]


@app.put("/api/questions/{qid}/helped")
def helped(qid: str, body: HelpedIn, farmer=Depends(current_farmer)):
    with db() as con:
        done = con.execute("UPDATE questions SET helped = ? WHERE id = ? AND farmer_id = ?",
                           (body.helped, qid, farmer["id"])).rowcount
    if not done:
        raise HTTPException(404, "Not found")
    return {"ok": True}


# ---------- officers ----------

sessions = {}      # token -> (name, expiry)
failed_logins = {}  # address -> [times]


class LoginIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    password: str = Field(max_length=200)


class ReviewIn(BaseModel):
    verdict: Literal["correct", "partly", "wrong", "answered"]
    answer: str = Field(min_length=1, max_length=5000)
    publish_title: str = Field(default="", max_length=120)


class GuideIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    crop: str = Field(min_length=1, max_length=40)
    body: str = Field(min_length=1, max_length=5000)


def current_officer(request: Request):
    name, expiry = sessions.get(request.cookies.get("officer", ""), ("", 0))
    if expiry < time.time():
        raise HTTPException(401, "Please log in")
    return name


@app.post("/api/officer/login")
def login(body: LoginIn, request: Request, response: Response):
    address = request.client.host if request.client else "?"
    recent = [t for t in failed_logins.get(address, []) if t > time.time() - 900]
    if len(recent) >= 10:
        raise HTTPException(429, "Too many tries. Wait 15 minutes.")
    if not hmac.compare_digest(body.password.encode(), OFFICER_PASSWORD.encode()):
        failed_logins[address] = recent + [time.time()]
        raise HTTPException(401, "Wrong password")
    failed_logins.pop(address, None)
    token = secrets.token_urlsafe(32)
    sessions[token] = (body.name.strip(), time.time() + SESSION_HOURS * 3600)
    https = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie("officer", token, max_age=SESSION_HOURS * 3600, httponly=True, samesite="strict", secure=https)
    return {"name": body.name.strip()}


@app.post("/api/officer/logout")
def logout(request: Request, response: Response):
    sessions.pop(request.cookies.get("officer", ""), None)
    response.delete_cookie("officer")
    return {"ok": True}


@app.get("/api/officer/queue")
def queue(officer=Depends(current_officer)):
    """Riskiest first: urgent, then no answer yet, then low certainty, then oldest. Real farmers always before visitors of the example farm."""
    with db() as con:
        rows = con.execute("""
            SELECT q.id, q.text, q.has_photo, q.asked, q.ai_answer, q.crop, q.certainty, q.urgent, q.context,
                   f.municipality, f.demo
            FROM questions q JOIN farmers f ON f.id = q.farmer_id WHERE q.verdict IS NULL
            ORDER BY f.demo, q.urgent DESC, q.ai_answer IS NOT NULL,
                     CASE q.certainty WHEN 'low' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, q.asked LIMIT 100""")
        return {"officer": officer, "questions": [{**dict(r), "context": json.loads(r["context"] or "{}")} for r in rows]}


@app.get("/api/officer/photo/{qid}")
def photo(qid: str, officer=Depends(current_officer)):
    check_id(qid)
    with db() as con:
        data = read_saved_photo(con, qid)
    if not data:
        raise HTTPException(404, "No photo")
    return Response(data, media_type="image/jpeg")


@app.put("/api/officer/review/{qid}")
def review(qid: str, body: ReviewIn, officer=Depends(current_officer)):
    with db() as con:
        con.lock()
        q = con.execute("SELECT * FROM questions WHERE id = ?", (qid,)).fetchone()
        if not q:
            raise HTTPException(404, "Not found")
        if q["verdict"]:
            raise HTTPException(409, f"Already reviewed by {q['reviewer']}")
        # "answered" is also fine if a late AI answer arrived while the officer was typing: it is not counted as judged
        if body.verdict != "answered" and not q["ai_answer"]:
            raise HTTPException(422, "Verdict does not match this question")
        # "correct" means unchanged, so accuracy numbers cannot hide edits
        answer = q["ai_answer"] if body.verdict == "correct" else body.answer.strip()
        if not answer:
            raise HTTPException(422, "Please write an answer")
        if body.verdict in ("partly", "wrong") and answer == q["ai_answer"].strip():
            raise HTTPException(422, "Please correct the answer first")
        # A changed answer needs a new "did it help?", an unchanged one keeps the farmer's rating
        helped_now = q["helped"] if body.verdict == "correct" else None
        con.execute("UPDATE questions SET verdict = ?, final_answer = ?, reviewer = ?, reviewed = ?, helped = ? "
                    "WHERE id = ?", (body.verdict, answer, officer, now(), helped_now, qid))
        if body.publish_title.strip():
            con.execute("INSERT INTO library (title, crop, body, checked_by, updated) VALUES (?, ?, ?, ?, ?)",
                        (body.publish_title.strip(), q["crop"] or "general", answer, officer, now()))
    return {"ok": True}


@app.put("/api/officer/library/{gid}")
def save_guide(gid: int, body: GuideIn, officer=Depends(current_officer)):
    """Saving a guide also marks it as checked by this officer. Use id 0 for a new guide."""
    values = (body.title.strip(), body.crop.strip().lower(), body.body.strip(), officer, now())
    with db() as con:
        if gid == 0:
            con.execute("INSERT INTO library (title, crop, body, checked_by, updated) VALUES (?, ?, ?, ?, ?)", values)
        elif not con.execute("UPDATE library SET title = ?, crop = ?, body = ?, checked_by = ?, updated = ? "
                             "WHERE id = ?", (*values, gid)).rowcount:
            raise HTTPException(404, "Not found")
    return {"ok": True}


@app.delete("/api/officer/library/{gid}")
def delete_guide(gid: int, officer=Depends(current_officer)):
    with db() as con:
        con.execute("DELETE FROM library WHERE id = ?", (gid,))
    return {"ok": True}


class PhoneIn(BaseModel):
    phone: str = Field(max_length=30)


@app.post("/api/officer/new-pin")
def new_pin(body: PhoneIn, officer=Depends(current_officer)):
    """For a farmer who forgot the PIN. The officer must know the person: the app cannot check who is asking."""
    phone, pin = clean_phone(body.phone), f"{secrets.randbelow(10**6):06d}"
    with db() as con:
        row = con.execute("SELECT id, name FROM farmers WHERE phone = ?", (phone,)).fetchone()
        if not row:
            raise HTTPException(404, "No farmer has this phone number")
        con.execute("UPDATE farmers SET pin_hash = ? WHERE id = ?", (hash_pin(pin), row["id"]))
        con.execute("DELETE FROM devices WHERE farmer_id = ?", (row["id"],))
    wrong_pins.clear(phone)
    log.info("New PIN made by officer %s", officer)
    return {"name": row["name"], "pin": pin}


def percent(part, whole):
    return round(100 * part / whole) if whole else None


@app.get("/api/officer/impact")
def impact(officer=Depends(current_officer)):
    with db() as con:
        farmers = con.execute("SELECT * FROM farmers WHERE demo = 0").fetchall()
        questions = con.execute("SELECT q.* FROM questions q JOIN farmers f ON f.id = q.farmer_id "
                                "WHERE f.demo = 0").fetchall()
        guides = con.execute("SELECT COUNT(*) FROM library WHERE checked_by IS NOT NULL").fetchone()[0]
        records = con.execute("SELECT COUNT(*) FROM records r JOIN farmers f ON f.id = r.farmer_id WHERE f.demo = 0 AND r.deleted = 0").fetchone()[0]

    month_ago = datetime.now(timezone.utc) - timedelta(days=30)
    days_asked = {}
    recent = set()
    for q in questions:
        when = datetime.fromisoformat(q["asked"])
        days_asked.setdefault(q["farmer_id"], set()).add(when.astimezone(TIMOR_TZ).date())
        if when >= month_ago:
            recent.add(q["farmer_id"])
    judged = [q for q in questions if q["verdict"] in ("correct", "partly", "wrong")]
    rated = [q for q in questions if q["helped"] is not None]
    hours = [(datetime.fromisoformat(q["reviewed"]) - datetime.fromisoformat(q["received"])).total_seconds() / 3600
             for q in questions if q["reviewed"]]
    women = sum(f["gender"] == "woman" for f in farmers)
    young = sum(f["age_group"] == "under35" for f in farmers)
    places, crops = {}, {}
    for f in farmers:
        places[f["municipality"]] = places.get(f["municipality"], 0) + 1
    for q in questions:
        if q["crop"]:
            crops[q["crop"]] = crops.get(q["crop"], 0) + 1
    return {
        "farmers": len(farmers), "women": women, "women_percent": percent(women, len(farmers)),
        "under35": young, "under35_percent": percent(young, len(farmers)),
        "active_30_days": len(recent),
        "asked": len(days_asked), "came_back": sum(len(d) > 1 for d in days_asked.values()),
        "questions": len(questions), "photos": sum(q["has_photo"] for q in questions),
        "reviewed": len(hours), "judged": len(judged),
        "correct": sum(q["verdict"] == "correct" for q in judged),
        "partly": sum(q["verdict"] == "partly" for q in judged),
        "wrong": sum(q["verdict"] == "wrong" for q in judged),
        "correct_percent": percent(sum(q["verdict"] == "correct" for q in judged), len(judged)),
        "rated": len(rated), "helped": sum(q["helped"] for q in rated),
        "helped_percent": percent(sum(q["helped"] for q in rated), len(rated)),
        "median_review_hours": round(statistics.median(hours), 1) if hours else None,
        "guides": guides, "records": records,
        "municipalities": sorted(places.items(), key=lambda p: -p[1]),
        "crops": sorted(crops.items(), key=lambda c: -c[1])[:10],
    }


def safe_cell(value):
    """Stop spreadsheet programs from running farmer text as a formula."""
    return "'" + value if isinstance(value, str) and value[:1] in "=+-@\t\r" and value else value


@app.get("/api/officer/export.csv")
def export(officer=Depends(current_officer)):
    """Questions without names. Farmers appear as F1, F2, ... in the order they joined."""
    columns = ["asked", "municipality", "gender", "age_group", "text", "has_photo", "crop", "certainty", "urgent",
               "ai_answer", "verdict", "final_answer", "reviewer", "reviewed", "helped"]
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["farmer"] + columns)
    with db() as con:
        codes = {r["id"]: f"F{i}" for i, r in enumerate(con.execute("SELECT id FROM farmers WHERE demo = 0 ORDER BY created, id"), 1)}
        for row in con.execute("SELECT q.*, f.municipality, f.gender, f.age_group FROM questions q "
                               "JOIN farmers f ON f.id = q.farmer_id WHERE f.demo = 0 ORDER BY q.asked"):
            writer.writerow([codes[row["farmer_id"]]] + [safe_cell(row[c]) for c in columns])
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="agrosense_{today()}.csv"'})


# ---------- pages ----------

@app.get("/officer")
def officer_page():
    return FileResponse(WEB / "officer.html")


@app.api_route("/{path:path}", methods=["GET", "HEAD"])
def web_file(path: str):
    """Only app files in the repository root are public. Everything else (server code, .env) stays private."""
    path = path or "index.html"
    if path in ("data/crops.json", "data/timor.json"):
        return FileResponse(WEB / path)
    if re.fullmatch(r"[a-z0-9-]+\.(html|js|css|svg|png|json)", path) and (WEB / path).is_file():
        return FileResponse(WEB / path)
    raise HTTPException(404, "Not found")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8010"))
    print(f"\n  Farmers:   http://localhost:{port}\n  Officers:  http://localhost:{port}/officer")
    if not os.getenv("OFFICER_PASSWORD", "").strip():
        print(f"  Officer password is in: {DATA / 'officer_password.txt'}")
    if not ai.is_configured():
        print("  No GEMINI_API_KEY found: questions will wait for an officer.")
    print()
    uvicorn.run(app, host=os.getenv("HOST", "127.0.0.1"), port=port, proxy_headers=bool(os.getenv("RENDER")),
                forwarded_allow_ips="*" if os.getenv("RENDER") else None)
