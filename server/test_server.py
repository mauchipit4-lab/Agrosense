"""Run with:  py -m unittest discover -s agrosense/server -v
Uses a temporary folder and a pretend AI: no real data, no internet, no quota."""

import base64
import io
import json
import os
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

TEMP = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["DATA_DIR"] = TEMP.name
os.environ["OFFICER_PASSWORD"] = "test-only"
os.environ["LABADAIN_API_KEY"] = ""  # never spend real credit
# The tests empty every table, so they must never see the real DATABASE_URL from .env
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL", "")
sys.path.insert(0, str(Path(__file__).parent))

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

import ai  # noqa: E402
import server  # noqa: E402

server.PIN_COST = 16
server.NO_ACCOUNT = server.hash_pin("none")

GOOD = {"answer": "Tau kompostu.", "crop": "tomato", "certainty": "high", "urgent": False}


def jpeg():
    out = io.BytesIO()
    Image.new("RGB", (50, 40), "green").save(out, "JPEG")
    return base64.b64encode(out.getvalue()).decode()


class Case(unittest.TestCase):
    def setUp(self):
        with server.db() as con:
            for name in ("photos", "questions", "records", "devices", "farmers", "ai_calls", "library"):
                con.execute(f"DELETE FROM {name}")
        server.init_db()
        server.failed_logins.clear()
        server.wrong_pins.tries.clear()
        server.new_accounts.tries.clear()
        self.web = TestClient(server.app)
        self.officer = TestClient(server.app)
        self.officer.post("/api/officer/login", json={"name": "Maria", "password": "test-only"})
        patches = [mock.patch.object(ai, "is_configured", return_value=True),
                   mock.patch.object(ai, "ask", return_value=dict(GOOD))]
        _, self.ask_ai = [p.start() for p in patches]
        for p in patches:
            self.addCleanup(p.stop)
        self.me = self.join()

    def join(self, **changes):
        if changes.get("demo"):
            headers = {"X-Farmer": str(uuid.uuid4()), "X-Secret": uuid.uuid4().hex * 2}
            body = {"name": "Example", "municipality": "dili", "gender": "unsaid", "age_group": "unsaid", "consent": True, "demo": True}
            self.assertEqual(self.web.put("/api/farmer", json=body, headers=headers).status_code, 200)
            return headers
        r = self.register(**changes)
        self.assertEqual(r.status_code, 200, r.text)
        return self.keys(r)

    phones = 77000000

    def register(self, **changes):
        Case.phones += 1
        return self.web.post("/api/account", json={"name": "Ana", "phone": str(Case.phones), "pin": "482913", "municipality": "dili",
                                                   "gender": "woman", "age_group": "under35", "consent": True, **changes})

    def keys(self, r):
        return {"X-Farmer": r.json()["id"], "X-Secret": r.json()["token"]}

    def ask(self, headers=None, qid=None, **changes):
        body = {"text": "Tomate sai kinur", "asked": "2026-12-20T01:00:00Z", **changes}
        return self.web.put(f"/api/questions/{qid or uuid.uuid4()}", json=body, headers=headers or self.me)

    def review(self, qid, **body):
        return self.officer.put(f"/api/officer/review/{qid}", json=body)

    def test_question_sent_twice_is_saved_and_answered_once(self):
        qid = str(uuid.uuid4())
        self.assertEqual(self.ask(qid=qid).json()["status"], "ai")
        self.assertEqual(self.ask(qid=qid).json()["answer"], "Tau kompostu.")
        self.assertEqual(self.ask_ai.call_count, 1)

    def test_ai_failure_keeps_question_for_officer(self):
        self.ask_ai.side_effect = RuntimeError("quota")
        q = self.ask().json()
        self.assertEqual(q["status"], "waiting")
        self.assertEqual(self.review(q["id"], verdict="correct", answer="x").status_code, 422)
        self.assertEqual(self.review(q["id"], verdict="answered", answer="Rega dadeer.").status_code, 200)
        mine = self.web.get("/api/me", headers=self.me).json()["questions"][0]
        self.assertEqual((mine["status"], mine["answer"], mine["reviewer"]), ("checked", "Rega dadeer.", "Maria"))

    def test_busy_ai_is_tried_again_later(self):
        self.ask_ai.side_effect = RuntimeError("busy")
        first, second = self.ask().json(), self.ask().json()
        self.review(second["id"], verdict="answered", answer="Officer answer")
        self.ask_ai.side_effect = None
        server.retry_waiting()  # too soon: the first try could still be running
        self.assertEqual(self.ask_ai.call_count, 2)
        with server.db() as con:
            con.execute("UPDATE questions SET received = ?", (
                (server.datetime.now(server.timezone.utc) - server.timedelta(minutes=5)).isoformat(timespec="seconds"),))
            self.assertEqual(con.execute("SELECT COUNT(*) FROM ai_calls").fetchone()[0], 0)
        server.retry_waiting()
        mine = {q["id"]: q for q in self.web.get("/api/me", headers=self.me).json()["questions"]}
        self.assertEqual(mine[first["id"]]["status"], "ai")
        self.assertEqual(mine[second["id"]]["answer"], "Officer answer")
        self.assertEqual(self.ask_ai.call_count, 3)

    def test_daily_limit_sends_question_to_officer(self):
        with mock.patch.object(server, "AI_PER_FARMER_PER_DAY", 1):
            self.assertEqual(self.ask().json()["status"], "ai")
            self.assertEqual(self.ask().json()["status"], "waiting")
        self.assertEqual(self.ask_ai.call_count, 1)

    def test_farmers_cannot_see_or_change_each_other(self):
        q = self.ask().json()
        other = self.join()
        self.assertEqual(self.web.get("/api/me", headers=other).json()["questions"], [])
        self.assertEqual(self.ask(headers=other, qid=q["id"]).status_code, 409)
        self.assertEqual(self.web.put(f"/api/questions/{q['id']}/helped", json={"helped": True}, headers=other).status_code, 404)
        stolen = {**self.me, "X-Secret": "0" * 64}
        self.assertEqual(self.web.get("/api/me", headers=stolen).status_code, 401)
        body = {"name": "X", "municipality": "dili", "gender": "man", "age_group": "unsaid", "consent": True, "demo": True}
        self.assertEqual(self.web.put("/api/farmer", json=body, headers=stolen).status_code, 401)

    def test_officer_pages_need_login(self):
        for url in ("queue", "impact", "export.csv", f"photo/{uuid.uuid4()}"):
            self.assertEqual(self.web.get(f"/api/officer/{url}").status_code, 401, url)
        for _ in range(10):
            self.web.post("/api/officer/login", json={"name": "Eve", "password": "no"})
        self.assertEqual(self.web.post("/api/officer/login", json={"name": "Eve", "password": "test-only"}).status_code, 429)

    def test_corrected_answer_becomes_guide_and_feeds_the_ai(self):
        q = self.ask().json()
        self.assertEqual(self.review(q["id"], verdict="wrong", answer="Tau kompostu.").status_code, 422)
        self.assertEqual(self.review(q["id"], verdict="wrong", answer="Loke dalan ba bee.", publish_title="Tomate kinur").status_code, 200)
        self.assertEqual(self.review(q["id"], verdict="partly", answer="Other").status_code, 409)
        self.ask()
        guides = self.ask_ai.call_args.args[4]
        self.assertEqual([g["title"] for g in guides], ["Tomate kinur"])  # unchecked starter guides are not used

    def test_photo_is_checked_and_deleted_with_the_farmer(self):
        self.assertEqual(self.ask(photo=base64.b64encode(b"not a photo").decode()).status_code, 422)
        q = self.ask(text="", photo=jpeg()).json()
        self.assertEqual(self.officer.get(f"/api/officer/photo/{q['id']}").status_code, 200)
        self.assertEqual(self.web.delete("/api/farmer", headers=self.me).status_code, 200)
        with server.db() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM photos").fetchone()[0], 0)
        self.assertEqual(self.officer.get("/api/officer/impact").json()["questions"], 0)

    def test_impact_numbers(self):
        man = self.join(gender="man", age_group="35plus", municipality="aileu")
        first = self.ask().json()
        self.ask(asked="2026-12-21T01:00:00Z")
        second = self.ask(headers=man).json()
        self.web.put(f"/api/questions/{first['id']}/helped", json={"helped": True}, headers=self.me)
        self.review(first["id"], verdict="correct", answer="Tau kompostu.")
        self.review(second["id"], verdict="partly", answer="Tau kompostu no rega.")
        d = self.officer.get("/api/officer/impact").json()
        expected = {"farmers": 2, "women_percent": 50, "under35": 1, "asked": 2, "came_back": 1, "questions": 3,
                    "judged": 2, "correct_percent": 50, "helped": 1, "rated": 1}
        self.assertEqual({k: d[k] for k in expected}, expected)

    def test_export_has_no_names_and_no_formulas(self):
        self.ask(text="=HYPERLINK(1)")
        text = self.officer.get("/api/officer/export.csv").text
        self.assertIn("'=HYPERLINK(1)", text)
        self.assertNotIn("Ana", text)
        self.assertNotIn(self.me["X-Farmer"], text)

    def test_bad_input_is_refused(self):
        self.assertEqual(self.ask(text="  ").status_code, 422)
        self.assertIn(self.ask(qid="../../x").status_code, (404, 405))
        self.assertEqual(self.ask(context={"crops": [{"crop": "x", "days": -1}]}).status_code, 422)

    def test_farm_facts_reach_the_ai_but_the_name_does_not(self):
        context = {"crops": [{"crop": "Tomato", "days": 40, "area": 0.1}],
                   "forecast": [{"day": "2026-12-26", "rain": 55, "low": 23, "high": 31}]}
        q = self.ask(context=context).json()
        args = self.ask_ai.call_args.args
        prompt = ai.build_prompt(args[0], *args[2:])
        self.assertIn("Tomato: planted 40 days ago, 0.1 ha", prompt)
        self.assertIn("rain 55 mm", prompt)
        self.assertNotIn("Ana", prompt)
        waiting = self.officer.get("/api/officer/queue").json()["questions"]
        self.assertEqual([w["context"]["crops"][0]["crop"] for w in waiting if w["id"] == q["id"]], ["Tomato"])

    def test_example_farms_are_not_counted(self):
        self.ask(headers=self.join(demo=True))
        d = self.officer.get("/api/officer/impact").json()
        self.assertEqual((d["farmers"], d["questions"]), (1, 0))

    def test_same_farmer_on_two_phones(self):
        first = self.keys(self.register(phone="+670 7712 3456"))
        farm = {"id": "farm-000001", "kind": "farms", "data": {"naran": "To'os 100%?", "luan": 0.5}}
        self.assertEqual(self.web.put("/api/records", json={"records": [farm]}, headers=first).json()["records"], [farm])
        login = self.web.post("/api/login", json={"phone": "77123456", "pin": "482913"})
        second = self.keys(login)
        self.assertEqual((login.json()["profile"]["name"], second["X-Farmer"]), ("Ana", first["X-Farmer"]))
        self.assertEqual(self.web.get("/api/records", headers=second).json()["records"], [farm])
        self.web.put("/api/records", json={"records": [{**farm, "deleted": True}]}, headers=second)
        self.assertEqual(self.web.put("/api/records", json={"records": [farm]}, headers=first).json()["records"], [])  # an old copy does not bring it back
        self.assertEqual(self.web.get("/api/records", headers=self.me).json()["records"], [])
        self.web.post("/api/logout", headers=second)
        self.assertEqual(self.web.get("/api/records", headers=second).status_code, 401)
        self.assertEqual(self.web.get("/api/records", headers=first).status_code, 200)

    def test_pin_is_protected(self):
        self.register(phone="77222333")
        self.assertEqual(self.register(phone="+67077222333").status_code, 409)
        for bad in ({"phone": "12"}, {"pin": "12345"}, {"pin": "abcdef"}, {"consent": False}):
            self.assertEqual(self.register(**bad).status_code, 422, bad)
        login = lambda pin, phone="77222333": self.web.post("/api/login", json={"phone": phone, "pin": pin}).status_code
        self.assertEqual((login("000000"), login("482913", "77999999"), login("482913")), (401, 401, 200))
        self.assertEqual([login("000000") for _ in range(9)][-1], 429)
        self.assertEqual(login("482913"), 429)
        self.assertEqual(self.web.post("/api/officer/new-pin", json={"phone": "77222333"}).status_code, 401)
        pin = self.officer.post("/api/officer/new-pin", json={"phone": "77222333"}).json()["pin"]
        self.assertEqual((login("482913"), login(pin)), (401, 200))
        with server.db() as con:
            self.assertNotIn(pin, str([dict(r) for r in con.execute("SELECT * FROM farmers")]))

    def test_changing_pin_logs_out_other_phones(self):
        me = self.keys(self.register(phone="77333444"))
        other = self.keys(self.web.post("/api/login", json={"phone": "77333444", "pin": "482913"}))
        self.assertEqual(self.web.put("/api/account/pin", json={"old": "111111", "new": "555777"}, headers=me).status_code, 403)
        self.assertEqual(self.web.put("/api/account/pin", json={"old": "482913", "new": "555777"}, headers=me).status_code, 200)
        self.assertEqual([self.web.get("/api/account", headers=x).status_code for x in (me, other)], [200, 401])

    def test_account_can_be_changed_and_fully_deleted(self):
        profile = {"name": "Ana Maria", "municipality": "aileu", "suco": "Seloi", "consent": True}
        self.assertEqual(self.web.put("/api/account", json=profile, headers=self.me).json()["suco"], "Seloi")
        self.web.put("/api/consent", headers=self.me)
        self.assertTrue(self.web.get("/api/account", headers=self.me).json()["ai_consent"])
        self.ask(photo=jpeg())
        self.web.put("/api/records", json={"records": [{"id": "farm-000001", "kind": "farms", "data": {}}]}, headers=self.me)
        self.assertEqual(self.officer.get("/api/officer/impact").json()["records"], 1)
        self.web.delete("/api/questions", headers=self.me)
        self.assertEqual(self.web.get("/api/me", headers=self.me).json()["questions"], [])
        self.ask(photo=jpeg())
        self.assertEqual(self.web.delete("/api/farmer", headers=self.me).status_code, 200)
        with server.db() as con:
            for table in ("farmers", "devices", "records", "questions", "photos", "ai_calls"):
                self.assertEqual(con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0], 0, table)

    def test_visitors_have_no_account_and_a_smaller_ai_share(self):
        visitor = self.join(demo=True)
        self.assertEqual(self.web.get("/api/records", headers=visitor).status_code, 403)
        with mock.patch.object(server, "AI_EXAMPLE_PER_DAY", 1):
            self.assertEqual([self.ask(headers=visitor).json()["status"] for _ in range(2)], ["ai", "waiting"])
            self.assertEqual(self.ask().json()["status"], "ai")

    def test_voice_becomes_text_and_is_not_saved(self):
        sound = base64.b64encode(b"RIFF\x00\x00\x00\x00WAVE" + b"0" * 50).decode()
        send = lambda audio=sound: self.web.post("/api/transcribe", json={"audio": audio, "lang": "tet"}, headers=self.me)
        with mock.patch.object(ai, "transcribe", return_value="Tomate moras") as hear:
            self.assertEqual(send().json(), {"text": "Tomate moras"})
            self.assertEqual([send("!!").status_code, send(base64.b64encode(b"text").decode()).status_code], [422, 422])
            self.assertEqual(self.web.post("/api/transcribe", json={"audio": sound}).status_code, 422)  # not logged in
            hear.return_value = ""
            self.assertEqual(send().status_code, 422)
            with mock.patch.object(server, "AI_PER_FARMER_PER_DAY", 2):
                self.assertEqual(send().status_code, 429)
        with mock.patch.object(ai, "transcribe", side_effect=RuntimeError):
            self.assertEqual(send().status_code, 503)
        with server.db() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM ai_calls").fetchone()[0], 2)  # the failed try is not counted

    def test_radar_only_shows_groups_of_farmers(self):
        self.ask_ai.return_value = {**GOOD, "urgent": True, "crop": "maize"}
        def radar():
            server.radar_cache["at"] = 0
            return self.web.get("/api/radar").json()
        for n in range(2):
            self.ask(); self.ask(headers=self.join(demo=True))
        self.ask(headers=self.join())
        self.assertEqual(radar(), {})  # two farmers and visitors are not enough
        self.ask(headers=self.join())
        self.assertEqual(radar(), {"dili": {"crop": "maize", "farmers": 3}})

    def test_season_reaches_the_ai_and_visitors_wait_behind_farmers(self):
        season = {"rain": 90, "normal": 300, "until": "2026-12-21"}
        self.ask(headers=self.join(demo=True), text="visitor", asked="2026-12-01T01:00:00Z")
        self.ask(text="farmer", context={"season": season})
        self.assertIn("30 percent of normal", "".join(ai.describe_farm(self.ask_ai.call_args.args[5])))
        self.assertEqual([q["text"] for q in self.officer.get("/api/officer/queue").json()["questions"]], ["farmer", "visitor"])
        self.assertEqual(self.ask(context={"season": {**season, "normal": 0}}).status_code, 422)

    def test_tetum_word_list_is_only_sent_for_tetum_answers(self):
        prompt = lambda text: ai.build_prompt(text, "Dili", [], [], {"lang": "en"})
        self.assertNotIn("du'ut aat", ai.SYSTEM_INSTRUCTION + prompt("What should I do with my tomato?"))
        self.assertIn("du'ut aat", prompt("Saida mak ha'u tenke halo ba ha'u-nia tomate?"))

    def test_words_and_manure_rule_from_the_first_pilot_questions(self):
        prompt = ai.build_prompt("Oinsa mak ha'u bele kuda kangkung?", "Bobonaro", [], [])
        for words in ("ke'e rai", "rai mamar", "bee nalihun", "loke valeta", "teen tuan no maran", "Saturday Sábadu", "Never make up a word"):
            self.assertIn(words, prompt)
        self.assertIn("Never recommend fresh manure", ai.SYSTEM_INSTRUCTION)

    def test_only_app_files_are_public(self):
        for path in ("/", "/app.js", "/data/crops.json", "/officer"):
            self.assertEqual(self.web.get(path).status_code, 200, path)
        for path in ("/server/server.py", "/.env", "/README.md", "/..%2f.env", "/server/ai.py", "/render.yaml", "/firestore.rules"):
            self.assertEqual(self.web.get(path).status_code, 404, path)

    def test_ai_reply_is_checked(self):
        self.assertEqual(ai.parse("ok\n@@certainty: sure"),
                         {"answer": "ok", "crop": "general", "certainty": "low", "urgent": False, "next": []})
        self.assertEqual(ai.parse("**Udan** boot.\n\n1. Loke valeta\n\n@@crop: Tomato\n@@certainty: High\n@@urgent: yes\n@@next: A? | B?"),
                         {"answer": "Udan boot.\n\n1. Loke valeta", "crop": "tomato", "certainty": "high", "urgent": True, "next": ["A?", "B?"]})
        self.assertEqual(ai.visible("Udan boot.\n@"), "Udan boot.")  # half-written labels are never shown
        for bad in ("", " ", "@@crop: tomato"):
            self.assertRaises(ValueError, ai.parse, bad)

    def test_answer_language_follows_the_question(self):
        for text, language in (("Oinsa halo kompostu iha uma?", "Tetum"), ("Se mak manan eleisaun?", "Tetum"), ("Tomate nia tahan sai kinur", "Tetum"),
                               ("Ha\u2019u-nia repolhu moras", "Tetum"), ("How do I make compost?", "English"), ("My tomato leaves are yellow", "English"),
                               ("Como posso fazer composto?", "Portuguese"), ("Bagaimana cara membuat kompos?", "Indonesian")):
            self.assertEqual(ai.detect_language(text), language, text)
        self.assertIn("everything in English", ai.build_prompt("", "Dili", [], [], {"lang": "en"}))
        self.assertIn("everything in Tetum", ai.build_prompt("Tomate?", "Dili", [], []))

    def test_answer_arrives_live_and_is_saved(self):
        def slow_ai(*args, on_text=None):
            on_text("Tau")
            on_text("Tau kompostu.")
            return {**GOOD, "next": ["Bainhira?"]}
        self.ask_ai.side_effect = slow_ai
        qid, body = str(uuid.uuid4()), {"text": "Tomate", "asked": "2026-12-20T01:00:00Z"}
        send = lambda: [json.loads(x) for x in self.web.put(f"/api/questions/{qid}?stream=1", json=body, headers=self.me).text.splitlines()]
        lines = send()
        self.assertEqual([x.get("text") for x in lines], ["Tau", "Tau kompostu.", None])
        self.assertEqual((lines[-1]["question"]["status"], lines[-1]["next"]), ("ai", ["Bainhira?"]))
        self.assertEqual(send()[-1]["question"]["answer"], "Tau kompostu.")  # sent again after a lost signal
        self.assertEqual(self.ask_ai.call_count, 1)
        self.ask_ai.side_effect = RuntimeError("busy")
        qid = str(uuid.uuid4())
        self.assertEqual(send()[-1]["question"]["status"], "waiting")


class ModelRace(unittest.TestCase):
    """The real ai.ask with pretend models: a slow or broken model must not make the farmer wait."""

    def race(self, **models):
        def stream(model, parts):
            self.used.append(model)
            for step in models[model]:
                if isinstance(step, Exception):
                    raise step
                if isinstance(step, float):
                    time.sleep(step)
                else:
                    yield step
        self.used, self.seen = [], []
        with mock.patch.object(ai, "_stream", stream), mock.patch.object(ai, "MODELS", list(models)), \
                mock.patch.object(ai, "HEDGE_SECONDS", 0.1), mock.patch.dict(os.environ, {"GEMINI_MODELS": ""}):
            return ai.ask("?", None, "Dili", [], [], on_text=self.seen.append)["answer"]

    def test_fast_model_answers_alone(self):
        self.assertEqual(self.race(a=["Di", "ak\n@@crop: x"], b=["no"]), "Diak")
        self.assertEqual((self.used, self.seen), (["a"], ["Di", "Diak", ]))

    def test_slow_model_is_overtaken(self):
        self.assertEqual(self.race(a=[0.6, "late"], b=["quick"]), "quick")
        self.assertEqual(self.seen, ["quick"])

    def test_broken_model_is_replaced(self):
        self.assertEqual(self.race(a=[RuntimeError("503")], b=["ok"]), "ok")
        self.assertEqual(self.race(a=["half", RuntimeError("cut")], b=["whole"]), "whole")
        self.assertRaises(RuntimeError, self.race, a=[RuntimeError("503")], b=[RuntimeError("503")])


class Labadain(unittest.TestCase):
    """The Tetum AI from Labadain, with a pretend server. Gemini must always be able to take over."""

    def ask(self, text="Oinsa mak ha'u bele kuda kangkung?", photo=None, status=200, key="test"):
        self.sent, self.gemini = [], []
        def reply(request):
            self.sent.append(request)
            pieces = [{"choices": [{"delta": {"content": x}}]} for x in ("Ke'e ", "rai.\n@@certainty: high")] + [{"choices": []}]
            return httpx.Response(status, text="".join(f"data: {json.dumps(p)}\n\n" for p in pieces) + "data: [DONE]\n\n")
        real = ai._stream
        def stream(model, parts):
            if model == ai.LABADAIN_MODEL:
                yield from real(model, parts)
            else:
                self.gemini.append(model)
                yield "Gemini"
        with mock.patch.dict(os.environ, {"LABADAIN_API_KEY": key, "GEMINI_MODELS": ""}), mock.patch.object(ai, "_stream", stream), \
                mock.patch.object(ai, "_labadain_client", lambda: httpx.Client(transport=httpx.MockTransport(reply))):
            return ai.ask(text, photo, "Dili", [], [])["answer"]

    def test_tetum_question_goes_to_labadain(self):
        self.assertEqual((self.ask(), self.gemini), ("Ke'e rai.", []))
        body = json.loads(self.sent[0].content)
        self.assertEqual((body["model"], self.sent[0].headers["authorization"]), (ai.LABADAIN_MODEL, "Bearer test"))
        self.assertIn("kangkung", body["messages"][1]["content"])

    def test_gemini_takes_over_or_is_used_directly(self):
        self.assertEqual((self.ask(status=402), len(self.sent)), ("Gemini", 1))  # for example: no credit left
        for changes in ({"key": ""}, {"photo": b"x"}, {"text": "How do I plant kangkung?"}):
            self.assertEqual((self.ask(**changes), self.sent), ("Gemini", []), changes)


if __name__ == "__main__":
    unittest.main()
