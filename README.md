# AgroSense

**AI farm advice for Timor-Leste, in Tetun, that knows the farmer's crops and local weather, and is checked by extension officers.**

![AgroSense icon](icon-192.png)

## How it works

1. A farmer creates an account with a phone number and a 6-digit PIN, and records what they planted and when.
2. They ask a question by text or photo, or tap **Make a plan** for the week.
3. The AI answers using their crops, the age of each crop and the 7-day forecast for their municipality.
4. The answer is labelled "not checked yet". An extension officer approves or corrects it, riskiest questions first.
5. Good answers become guides. Guides work without a signal, and the AI uses them as its first source.

| Part | What it does |
|---|---|
| Ask AI | Answers appear while the AI writes (first words usually after 1 to 3 seconds). Photos, weekly plan, steps to tick off, suggested questions, certainty, urgent cases flagged. If one model stalls, a second one answers |
| Officers (`/officer`) | Check answers, manage guides, give a new PIN to a farmer who forgot it, see impact: farmers, women, return visits, accuracy |
| Account | Phone number and PIN. The same records on every phone the farmer logs in to. Edit, change PIN, delete everything |
| Farm and money | Farms, plantings, harvest estimates, costs, sales, profit per crop. Saved on the phone first, then in the farmer's account |
| Weather | 7-day forecast and simple warnings (Open-Meteo) |
| Rain radar | 3D map of all 14 municipalities: rain of the last 60 days compared with the 2001-2020 mean, and the next 7 days. Open without an account at `/#radar` |
| Week ahead | Tap a day on the home screen: the 3D field shows its rain and which crops need protection |
| Voice | Ask by speaking. The words appear in the box to check before sending. The recording is not saved. **Tetum speech is not tested yet** |
| Quick chat | Fast answers from the farmer's own records, using fixed rules. Passes farming questions to Ask AI |
| Weak signal | The app opens offline. Records and questions wait on the phone and are sent later. Creating an account and logging in need a signal |

## Start it on your computer

You need Python and a Gemini API key in a file named `.env` (in this folder or the one above it): `GEMINI_API_KEY=your-key`

```powershell
py -m pip install -r agrosense/server/requirements.txt
```

```powershell
py agrosense/server/server.py
```

- Farmers: http://localhost:8010
- Officers: http://localhost:8010/officer (the password is created in `agrosense_data/officer_password.txt`, next to this folder)

Visitors can tap **Look around with an example farm** without an account. Example farms are labelled and never counted in the impact numbers.

## Files

- **This folder**: the app that runs on the phone. It needs the server for accounts and AI, so GitHub Pages alone is not enough.
- **`server/`**: accounts, records, officer review and impact (`server.py`), AI (`ai.py`), database (`database.py`), tests (`test_server.py`).
- **Rain radar data**: `data/timor.json` holds the borders (© OpenStreetMap contributors, ODbL, via geoBoundaries) and normal rain. Recent rain is ERA5 through Open-Meteo: an estimate for areas about 25 km wide that arrives about 5 days late, not a measurement on one field. Below 60 mm of normal rain the app says "dry season" instead of comparing.
- **`agrosense_data/`** (outside this folder): the database and officer password when it runs on your own computer. **Never upload it.**

## Put it online (free)

Two free services: **Render** runs the server, **Neon** keeps the data. Free Render servers lose their files when they restart, so the database must be Neon.

1. **GitHub:** upload the contents of this folder to the repository.
2. **Neon** (https://neon.com): create a project and copy its connection string. It starts with `postgresql://`. Treat it like a password.
3. **Render** (https://render.com): choose **New > Blueprint** and pick the repository. `render.yaml` fills in the settings. Render asks for three secrets:
   - `GEMINI_API_KEY`: the key from your `.env` file
   - `DATABASE_URL`: the string from Neon
   - `OFFICER_PASSWORD`: a new, long password for extension officers
4. Open the address Render gives you. Create an account, add a farm, then log in on a second phone.

Good to know:

- A free server sleeps after 15 minutes without visitors. The next visitor waits about one minute. **Open the app a few minutes before you show it to anyone.**
- After every change to the app, raise `VERSION` in `sw.js`.
- Limits you can change with settings: `AI_PER_DAY` (300) and `AI_EXAMPLE_PER_DAY` (100, visitors using the example farm).

## Before real farmers use it

- [ ] A fluent Tetun speaker checks `i18n.js` **and at least 20 AI answers**. The AI sometimes writes wrong or mixed Tetun.
- [ ] An extension officer checks the 5 starter guides, the days to harvest in `data/crops.json` and the advice in `assistant.js`.
- [ ] Decide who may read farmers' data, and check the Gemini terms: on the free tier Google may use what is sent to improve its products.
- [ ] Decide how the database is backed up. Nothing does this automatically yet.

## Privacy and safety

- The farmer agrees before anything is sent to the AI. Their name and phone number are not included.
- A warning is always visible next to the question box: the AI can be wrong, ask an officer before using chemicals.
- Tetum questions can go to **Labadain** (LIX, Dili), an AI made for Tetum. It is off until `LABADAIN_API_KEY` is set in Render. Photos and other languages use Gemini, which also takes over when Labadain does not answer.
- Every answer asks "Did this help?". The results are in the officer page under Impact.
- A privacy note in Tetum and English says what is saved, why, who sees it and how to delete it. It is shown when making an account, before the first AI question and in My account.
- Photos are made smaller on the phone, which also removes the GPS position.
- The AI is told never to give pesticide doses and to say when it is unsure.
- PINs are stored scrambled (scrypt), and 8 wrong tries lock a phone number for 15 minutes. The phone number is not checked by SMS.
- Farmers can delete their questions, or their whole account with everything in it.

## Tests

```powershell
py -m unittest discover -s agrosense/server
```
