# D Odogwu

Independent software. Not part of the Nigeria Customs Service or its B'Odogwu platform.

The code, database and webhook headers keep the project's first name, VCMS.

A cloud-first ERP for Nigerian port clearing agents. Tracks vehicle and container imports from arrival through customs clearance to final delivery.

Every change in effect, why it was made and what to check if something goes wrong: [log.md](log.md).

## Quick Start (Docker)

```bash
# 1. Copy environment file and fill in ALL required values
cp .env.example .env
nano .env   # Set POSTGRES_PASSWORD, SECRET_KEY, ADMIN_PASSWORD

# 2. Start everything
docker compose up -d

# 3. Open in browser
open http://localhost
```

Default admin login: whatever you set in ADMIN_EMAIL / ADMIN_PASSWORD.

## Development (without Docker)

### Backend
```bash
cd backend
pip install -r requirements.txt
cp .env.example .env   # edit DATABASE_URL for local postgres
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### Frontend (WSL2 note: use --host 0.0.0.0)
```bash
cd frontend
npm install
# Create frontend/.env with: VITE_API_URL=http://<WSL_IP>:8000/api
npm run dev
```

## On a server, with HTTPS

Point your domain and its `www` at the server, and open ports 80 and 443. Fill in `.env`, then run this once in the project folder:

```bash
sh ops/https.sh example.com
```
It gets a free Let's Encrypt certificate, sends everyone to HTTPS, and fills in `APP_URL`, `CORS_ORIGINS` and `COMPOSE_FILE` in `.env`. The certificate renews itself. After that, `docker compose` commands work as usual.

Don't sign in on a server before this is done: without HTTPS, passwords travel unprotected.

## Updating to a new version

```bash
git pull
docker compose run --rm backup now
docker compose up -d --build
```
Database changes are applied automatically when the backend starts, and your data is kept.
Never run `docker compose down -v` to update: `-v` deletes the database and all uploads.

### Backups
The `backup` service saves the database and the uploaded papers once a day, at 2 am in Nigeria. It tests each backup by restoring it into a spare database, and keeps two weeks of them in `../dodogwu-backups`, beside this project. Set `BACKUP_DIR` in `.env` to use another folder. **Never put them inside this project: it is public, and they hold customer data.**

```bash
docker compose run --rm backup now     # make one now
docker compose run --rm backup list    # show them
docker compose logs --tail=20 backup   # did last night's work?

# Go back to one. It asks you to confirm, and saves the current state first.
docker compose stop backend
docker compose run --rm backup restore NAME
docker compose up -d
```
They are on the same computer as the app, so also copy that folder somewhere else. If the computer is lost, they are lost with it.

### A warning when the app is down
`/api/health` answers `{"status":"ok"}` only when nginx, the app and the database all work, and gives an error otherwise. The warning has to come from outside, because a server that is down can't send one. Once the app is on its own address, add `https://YOUR-DOMAIN/api/health` to an uptime monitor such as UptimeRobot, and it will email you.

Each service keeps at most 50 MB of logs, so they can't fill the disk.

### Changing the database (developers)
```bash
cd backend
alembic revision --autogenerate -m "describe your change"   # then review the file in alembic/versions/
```
It is applied at the next start.

## Architecture

```
nginx (ports 80 and 443)
├── /api/*         → FastAPI backend (port 8000, internal)
├── /docs          → OpenAPI docs (dev only)
└── /*             → React SPA (port 80, internal)

PostgreSQL (port 5432, internal only)
```

## API

OpenAPI docs at `/docs` (development mode only).

### Auth
```
POST /api/auth/login         { email, password } → { access_token, refresh_token }
POST /api/auth/refresh       Bearer <refresh_token> → new tokens
GET  /api/auth/me            → current user
POST /api/auth/change-password
```

### Shipments
One bill of lading is one job. A shipment holds either one vehicle that came on its own (RoRo), or
one or more containers (with vehicles and/or other cargo). The Add shipment page can add several at
once for the same client; they are saved together, or not at all.
```
GET    /api/shipments          ?search=&stage=&stuck=&issues=&assigned_to=&client=&skip=&limit=
POST   /api/shipments          { port, terminal, client_name, vehicles: [...], containers: [{ number, size, cargo_description, vehicles: [...] }] }
POST   /api/shipments/batch    { shipments: [...] }   up to 20 jobs, all saved or none
GET    /api/shipments/:id
PATCH  /api/shipments/:id      send only what changes
POST   /api/shipments/:id/stage  { stage, reason, arrival_date }   reason is required when moving back
POST   /api/shipments/:id/paar   { status, number, reason }   reason is required when moving back
PUT    /api/shipments/:id/assignee  { user_id }   (owner or manager; null for nobody)
DELETE /api/shipments/:id      (owner or manager)
GET    /api/reference/ports    ports with their terminals and bonded terminals
```
Stages, in order: `in_transit`, `arrived`, `duty_paid`, `examination`, `released`, `picked_up`. `arrival_date` is the expected day while in transit. Leaving `in_transit` sets it to the `arrival_date` sent with the move, or today.

PAAR runs beside the stages, only for shipments with a container: `not_applied`, `applied`, `approved`. It goes in that order, and must be approved before a container can move to `duty_paid` or any later stage.

A shipment is flagged as stuck after `STUCK_AFTER_HOURS` (24) in one stage once it has landed, when it is still in transit after its expected day, or when a PAAR has waited that long for approval.

Issues on a shipment:
```
GET    /api/shipments/:id/issues
POST   /api/shipments/:id/issues                   { type, notes, handler_id, opened_at }
PATCH  /api/shipments/:id/issues/:issueId
POST   /api/shipments/:id/issues/:issueId/close    { resolution }
POST   /api/shipments/:id/issues/:issueId/reopen
```
Containers take `free_days` and `free_days_start` for the demurrage clock. The documents expected at each stage are listed in `EXPECTED_DOCUMENTS` in `backend/app/models/shipment.py`.

The list of ports and terminals lives in `backend/app/reference/ports.py`.

### Documents
```
GET    /api/shipments/:id/documents
POST   /api/shipments/:id/documents    multipart/form-data
GET    /api/shipments/:id/documents/:docId/download
DELETE /api/shipments/:id/documents/:docId
```

### Financials
```
GET    /api/shipments/:id/financials
PATCH  /api/shipments/:id/financials
POST   /api/shipments/:id/financials/payments
POST   /api/shipments/:id/financials/payments/:paymentId/void
GET    /api/shipments/:id/financials/payments
```

### Webhooks (admin)
```
GET    /api/webhooks
POST   /api/webhooks
PATCH  /api/webhooks/:id
DELETE /api/webhooks/:id
```

## Webhook Events

| Event | Trigger |
|-------|---------|
| `shipment.created` | New shipment added |
| `shipment.stage_changed` | Moved to another stage |
| `shipment.paar_changed` | PAAR applied for, approved or moved back |
| `shipment.picked_up` | Cargo left the port |
| `document.uploaded` | Document attached |
| `payment.recorded` | Payment logged |

Payloads are signed with HMAC-SHA256. Verify with:
```python
import hashlib, hmac
expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
assert hmac.compare_digest(expected, request.headers["X-VCMS-Signature"])
```

## Accounts, organisations and roles

Every account belongs to an **organisation**. Signing up as an individual creates an organisation with one seat; signing up as a company creates one with five (trial). Seat limits and billing attach to the organisation.

| Role | Can do |
|------|--------|
| OWNER | Everything in their organisation, including team, invites and webhooks |
| MANAGER | Shipments, documents, costs, payments, deletes |
| STAFF | Works only on the shipments assigned to them: updates, moves stages, uploads documents. Any shipment they add is theirs |
| PLATFORM_ADMIN | Service operator (seeded from `.env`). Manages plans, subscriptions, trials and seats, and can suspend organisations. Belongs to no organisation and sees only **counts** of shipments, never a customer's shipments, documents, clients or payments |

Account endpoints: `POST /api/auth/signup`, `POST /api/auth/accept-invite`, `/api/team/*` and `/api/billing/*` (owner), `/api/platform/*` (platform admin).

## Email

Used to confirm addresses, reset passwords, send invites and warn about security changes. Any SMTP provider works. Fill in `APP_URL` and the `SMTP_*` lines in `.env`, run `docker compose up -d`, then sign in as the platform manager and use **Email > Send a test email**.

With `SMTP_HOST` empty the app still runs, but addresses aren't checked, nobody can reset a forgotten password, and invites are links the owner shares by hand.

## Two-factor login

Required for owners and the platform manager, optional for managers and staff. Set `REQUIRE_TWO_FACTOR=false` to make it optional for everyone.

When entering a code, customers can tick "Don't ask for a code on this device for 30 days". The password is still needed every time. Changing or resetting the password, or changing two-factor login, ends it on every device, and devices can be removed one by one under Account and security. The platform manager always needs a code.

If someone loses their phone and recovery codes:

| Who | Who can reset it |
|---|---|
| Manager or staff | Their owner, on the Team page |
| Owner | The platform manager, on the organisation's page |
| Platform manager | Whoever runs the server, with the command below |

```bash
docker compose exec backend python -m app.manage reset-two-factor EMAIL
docker compose exec -it backend python -m app.manage set-password EMAIL
```

Changing `SECRET_KEY` signs everyone out and makes authenticator apps stop matching, so people would need a recovery code or a reset. Keep it safe and don't change it without a reason.

## Tests

```bash
cd backend && pip install -r requirements.txt && python -m pytest -q
```
GitHub runs these on every pull request and after every merge, on both databases. It also builds the whole system with Docker, starts it, and tests a backup (`.github/workflows/tests.yml`). The results are on the Actions tab.

The suite includes cross-organisation attack tests (one organisation trying to read, change or delete another's records).
