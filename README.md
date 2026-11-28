# SafeMove 360

SafeMove 360 is a local-first mobility information system for The Gambia. The current release includes a React/Vite web application, a FastAPI service, and a persistent SQLite database.

## Run it on Windows

Install Python 3.11 or newer and Node.js 20.19+ or 22.12+. From the project root, create an isolated backend environment and install its dependencies:

```powershell
py -3.11 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
```

In the first terminal, start the API from the project root:

```powershell
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

In another terminal, start the frontend:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open the local address printed by Vite (normally `http://127.0.0.1:5173`). Vite proxies `/api` requests to the local backend. Interactive API documentation is available at `http://127.0.0.1:8000/api/docs`.

The SQLite database is created at `backend/data/safemove.db`. The directory is ignored by Git. Use the in-app local backup before replacing or deleting it; database migrations are not yet configured.

## Included workflows

- **SafeRoad Intelligence:** create, locate, search, filter, sort, view, and delete road concern reports. Reports and self-assessed severity are stored locally and always remain marked **unverified**. Map markers follow the report filters, with a matching accessible report list. Select a location by clicking the map or request device location explicitly. No photo upload or independent verification is implemented.
- **AccessRoute / Journey Equity Engine:** compare up to five options you supply using 0–100 factor assessments and personal weights. Unknown data is excluded and reduces reported coverage. Save reusable priority profiles in this browser. This does not discover roads or calculate turn-by-turn routes.
- **CommunityRide:** save, review, and delete local ride interests. In the default local setup these are unpaid interests, not bookings. The service does not connect to transport providers, match vehicles, or dispatch rides.
- **FairFare:** calculate total and per-passenger estimates using the distance and fare rates you enter. Results are not provider quotes. Wave checkout recalculates the total on the server from these inputs.
- **SafeAssist:** read general safety guidance. There is no live tracking, emergency notification, or dispatch integration.
- **Mobility Equity Dashboard:** inspect real counts from the local database and a 12-month report/request activity chart. Counts are not official statistics, verified hazards, or evidence of improved road safety.
- **Local backup:** download a versioned JSON backup of reports and ride interests, then merge a backup into the current database. Existing records stay in place and repeated imports skip matching records. Backups include precise report locations and ride request details; store them somewhere private.

## Wave checkout readiness

Passenger checkout is disabled by default. Keep `SAFEMOVE_WAVE_MODE` unset (or set to `disabled`) during local development; no Wave charges are made in that mode, and locally saved ride interests are not paid bookings.

The backend can create a Wave checkout only when `SAFEMOVE_WAVE_MODE=live`, a server-side `SAFEMOVE_WAVE_API_KEY` is present, and both `SAFEMOVE_WAVE_SUCCESS_URL` and `SAFEMOVE_WAVE_ERROR_URL` are HTTPS URLs. Never put the API key in frontend code or commit it to the repository. The backend verifies the checkout directly with Wave, including its client reference, amount, currency, and completed/succeeded status, before saving a ride interest; a return-page redirect is not proof of payment.

For a pending checkout, the passenger panel displays a QR generated in the browser from the exact Wave launch URL, with a direct checkout link as a fallback.

Do not enable live mode in this local-first development build. Before any real charges, confirm GMD support for the merchant account with Wave and complete the security, privacy, deployment, and operational work described below.

## Data and deployment limits

This is a **single-user local installation** with no sign-in or role management. The API and development frontend bind to the loopback interface by default. Records are readable by anyone who can use this computer and can be removed in the workspace. Do not bind the backend to a public or shared network, deploy this build as a public service, or place sensitive passenger information in it. Authentication, authorization, privacy/retention controls for multi-user deployments, production database migrations, backups, and operational security must be added before hosting it for others.

Interactive map imagery is provided by OpenStreetMap. Tile requests send ordinary connection data to the map tile provider; the browser's location is not requested unless a person chooses the location button, and report coordinates are sent to the local SafeMove API only when that person submits the form. See the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

## Tests and checks

```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests
Set-Location frontend
npm run lint
npm run build
```

## Next steps for a public service

Before any public launch: agree on data ownership and moderation with Gambian communities and authorities; add verified data sources, user accounts and authorization, abuse prevention, a consent and retention policy, database migrations, encrypted backups, monitoring and security review; and arrange real integrations and operational support with transport and emergency-service providers. Keep all unconnected services clearly labelled as unavailable.
