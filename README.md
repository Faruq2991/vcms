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

### Database migrations (Alembic)
```bash
cd backend
# After changing models, generate a migration:
alembic revision --autogenerate -m "describe your change"
# Apply migrations:
alembic upgrade head
```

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

## Roles

| Role | Capabilities |
|------|-------------|
| ADMIN | Full access — manage users, delete records, configure webhooks |
| STAFF | Create/update vehicles, upload documents, record payments |
| GUEST | Read-only |
