# AgroSense – slice 1 (free)

Farm management for Timor-Leste farmers. Tetum + English. No external AI, no paid services.
Runs as a website (GitHub Pages, free) + Firebase Spark plan (free) + Open-Meteo weather (free, no key).

## What works now
| Part | What it does |
|---|---|
| Registration | Farmer ID, name, municipality, post, suco, aldeia, phone, consent. New farmers wait for approval. |
| My farm | Farms (size, municipality), plantings (crop, date, area), harvest estimate, mark harvested + kg. |
| Money | Expenses by category, sales, profit or loss per crop and for the year (USD). |
| Weather | 7-day rain and temperature for the farmer's municipality + simple warnings. Works offline with the last forecast. |
| Home | Reminders (harvest soon, harvest due, check pests) + money summary + weather warning. |
| Admin | Farmers, pending, active in 30 days, farms, planted area, charts by municipality and crop, approve/block, filter, CSV. |
| Offline | App opens without internet; Firebase keeps data on the phone and syncs later. |

The "agents" are in `agents.js`: plain rules (farm, planning, economics, weather, community). Easy to read and check.

## Phase A: Try it and publish (demo mode, 10 minutes)
1. GitHub (account mauchipit4-lab) > **New repository** > name `agrosense` > Public > Create.
2. **uploading an existing file** > drag in ALL files and the `data` folder > **Commit changes**.
3. **Settings > Pages** > Branch `main`, `/ (root)` > Save. After 1–3 minutes: `https://mauchipit4-lab.github.io/agrosense/`
4. In demo mode, data stays on that one phone. Use it to test and show partners.

## Phase B: Go live with Firebase (free)
1. console.firebase.google.com > **Create project** `agrosense` (Analytics can be off).
2. **Authentication > Get started > Google > Enable**. Then **Settings > Authorized domains > Add** `mauchipit4-lab.github.io`.
3. **Firestore Database > Create database** > location near Asia > production mode.
4. **Firestore > Rules**: paste `firestore.rules`, replace `YOUR_EMAIL@gmail.com` with your email, **Publish**.
5. **Project settings > Your apps > Web (</>)** > Register > copy the config.
6. On GitHub, edit `config.js`: paste the config instead of `null`, and your email in `ADMIN_EMAIL`. Commit.
7. Also edit `sw.js`: change `as-v1` to `as-v2` (do this after every update).
8. Open the app, register yourself, then approve yourself: Firebase console > Firestore > `users` > your document > change `status` to `approved`. From then on, approve farmers in the **Admin** tab.

If the admin page shows an error about an "index", click the link in the error (Firebase creates it in a minute).

## Before real farmers use it
- `data/crops.json` days-to-harvest are DRAFT estimates. Ask an extension officer to check them.
- Municipality weather points are approximate (one point per municipality).
- Check all Tetum text in `i18n.js`.

## Next slices (one small session each)
1. Pest & disease checklist (reuse Doutor Modo `problems.json`).
2. Planting calendar per municipality (validated data).
3. Market prices (user-submitted, clearly labeled).
4. Farmer groups and cooperatives.
5. Portuguese language.
6. Organization manager role.

## AgroSense Assistant (chat)
A chat button (bottom right) opens the assistant. It answers in **Tetum, English or Portuguese**, following the language the farmer writes in. It uses **no AI service and costs nothing**: it works with fixed rules and the farmer's own records.

| Farmers can ask | Examples | Uses |
|---|---|---|
| Weather | "Tempu aban oinsá?", "What's the weather tomorrow?" | `weather.js` (Open-Meteo, same data as the Weather page; at most 1 request per 30 min) |
| Farm | "Ha'u iha to'os hira?", "Hatudu ha'u-nia kuda", "Bainhira mak ha'u kuda tomate?" | the farmer's farms and plantings |
| Money | "Ha'u gasta hira fulan ne'e?", "What is my profit?", "Quanto gastei este mês?" | `economics()` in `agents.js` |
| Record by chat | "Ha'u kuda tomate ohin", "I spent $12.50 on seeds", "Vendi milho 20 dólares" | saves only after the farmer taps **Sin, rai / Yes, save** |
| Advice | watering, soil, fertilizer, planting, harvest, pests | general guidance in `assistant.js` (`KB`) |

How a message is processed (`assistant.js`): check length → detect language → finish any open step (amount, crop, farm, yes/no) → recognize the intent → run one handler → reply with buttons. No loops, no self-calls.

Privacy: the assistant only reads the signed-in farmer's own records (and the Firestore rules enforce this once Firebase is on). Chat history is stored on the farmer's own device, per account, last 60 messages; the bin icon clears it.

Files: `assistant.js` (logic), `chat.js` (chat screen), `weather.js` (shared weather service).
To add advice topics: add an entry to `KB` in `assistant.js` with `words` and `text` for tet/en/pt; have an extension officer check it.
An optional AI model can be connected later at `fallbackModel` in `assistant.js`; the app does not need it.
