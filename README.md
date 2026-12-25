# VCMS — Vehicle Clearing Management System

A cloud-first ERP for Nigerian port clearing agents. Tracks vehicle imports from arrival through customs clearance to final delivery.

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

## Updating to a new version

```bash
docker compose exec db pg_dump -U vcms vcms > backup.sql   # optional safety copy
git pull
docker compose up -d --build
```
Database changes are applied automatically when the backend starts, and your data is kept.
Never run `docker compose down -v` to update: `-v` deletes the database and all uploads.

### Changing the database (developers)
```bash
cd backend
alembic revision --autogenerate -m "describe your change"   # then review the file in alembic/versions/
```
It is applied at the next start.

## Architecture

```
nginx (port 80)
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

### Vehicles
```
GET    /api/vehicles          ?search=&status=
POST   /api/vehicles
GET    /api/vehicles/:id
PATCH  /api/vehicles/:id
DELETE /api/vehicles/:id      (admin only)
```

### Documents
```
GET    /api/vehicles/:id/documents
POST   /api/vehicles/:id/documents    multipart/form-data
GET    /api/vehicles/:id/documents/:docId/download
DELETE /api/vehicles/:id/documents/:docId
```

### Financials
```
GET    /api/vehicles/:id/financials
PATCH  /api/vehicles/:id/financials
POST   /api/vehicles/:id/financials/payments
GET    /api/vehicles/:id/financials/payments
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
| `vehicle.created` | New vehicle registered |
| `vehicle.status_changed` | Status updated |
| `vehicle.delivered` | Status set to `delivered` |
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
| MANAGER | Vehicles, documents, costs, payments, deletes |
| STAFF | Add/update vehicles, upload documents, view everything else |
| PLATFORM_ADMIN | Service operator (seeded from `.env`). Manages plans, subscriptions, trials and seats, and can suspend organisations. Belongs to no organisation and sees only **counts** of vehicles, never a customer's vehicles, documents, clients or payments |

Account endpoints: `POST /api/auth/signup`, `POST /api/auth/accept-invite`, `/api/team/*` and `/api/billing/*` (owner), `/api/platform/*` (platform admin).

## Tests

```bash
cd backend && pip install -r requirements.txt && python -m pytest -q
```
The suite includes cross-organisation attack tests (one organisation trying to read, change or delete another's records).
