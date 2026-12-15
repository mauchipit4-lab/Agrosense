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
