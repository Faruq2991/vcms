# VCMS Implementation Report

**Project:** Vehicle Clearing Management System  
**Rebuilt:** December 2026  
**Architecture:** Cloud-first, KISS, API-first, Mobile-first  

---

## Executive Summary

VCMS is a full-stack ERP for Nigerian port clearing agents, rebuilt from the ground up with:
- **FastAPI** (Python) backend — fast, typed, auto-docs
- **React + TypeScript** frontend — mobile-first with Material UI
- **PostgreSQL** database — via SQLAlchemy ORM + Alembic migrations
- **Docker Compose** deployment — runs on any VPS with one command
- **Defense-in-depth security** — no backdoors, no security shortcuts

---

## What Was Built

### Three Core Models

**1. Vehicle (Shipment)**
The central entity. Tracks every vehicle from arrival at port through final delivery.

Fields: VIN (17-char, unique), make/model/year, port, terminal, BL number, container number, arrival/delivery dates, status, client info.

Status lifecycle: `arrived → under_inspection → customs_hold → cleared → released → delivered`

**Why VIN as unique key?** The VIN uniquely identifies each vehicle globally. Using it prevents duplicate entries even if the same vehicle is mistakenly submitted twice.

**2. Document**
Metadata only — file bytes live on disk or S3. One vehicle can have many documents.

Supported types: Bill of Lading, Customs Form, Inspection Report, Duty Receipt, Release Order, Client ID, Power of Attorney, Other.

**Why metadata-only?** Storing binary files in PostgreSQL is an anti-pattern. It bloats the DB, makes backups slow, and prevents CDN delivery. The DB stores path/name/MIME type; files live in a dedicated volume.

**3. Financials**
One financials record per vehicle (one-to-one). Tracks five cost categories: customs duty, clearing fee, port charges, transport fee, other.

Payments are stored as immutable `PaymentRecord` rows — once recorded, they cannot be edited or deleted. Balance = total_cost − sum(payments).

**Why immutable payments?** This is intentional. In financial auditing, payments are facts that happened. Editing them would destroy the audit trail. If a mistake is made, a correcting payment is recorded with an explanatory note (same approach used by accounting software like QuickBooks).

---

## Security Decisions

Every security decision is deliberate. Here is what was implemented and why:

### 1. Passwords — bcrypt with 12 rounds
```python
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto", bcrypt__rounds=12)
```
bcrypt is the gold standard for password hashing. 12 rounds means approximately 300ms per hash — fast enough for login, slow enough that brute force takes years. Passwords are **never** stored in plaintext, never logged, never returned in API responses.

### 2. JWT Authentication — short-lived access + long-lived refresh
- Access tokens expire in 60 minutes (configurable)
- Refresh tokens expire in 7 days
- Token rotation: each refresh call issues a new refresh token
- Tokens contain only: `user_id`, `role`, `exp`, `type`
- No sensitive data (email, name) in the token payload

**Why not cookies?** JWTs in Authorization headers avoid CSRF attacks entirely. Cookies require CSRF tokens; Bearer tokens do not.

### 3. CORS — regex pattern, not wildcard
```python
allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|172\.\d+\.\d+\.\d+|...)(:\d+)?$"
```
`allow_origins=["*"]` with `allow_credentials=True` is **invalid** in the CORS spec and would be rejected by browsers. The regex allows any localhost port or private IP in development, while production mode uses an explicit allow-list from `.env`.

### 4. Rate Limiting — defense in depth
Two layers:
- **nginx**: 30 req/min on `/api/*`, 5 req/min on `/api/auth/*` (applied before the request reaches Python)
- **slowapi**: Python-level fallback if nginx is bypassed

Auth endpoints get a strict 5 req/min limit to slow brute force attacks.

### 5. No plaintext secrets anywhere
- `SECRET_KEY` is validated to be at least 32 characters at startup
- `ADMIN_PASSWORD` requires 12+ characters
- PostgreSQL credentials only in `.env`, never in code
- Webhook secrets are stored in DB but **never returned** in GET responses

### 6. File upload security
Every upload goes through three validation steps:
1. **MIME type whitelist** — only PDF, JPG, PNG, WEBP, DOC, DOCX allowed
2. **Size limit** — configurable, default 20MB
3. **Safe filename** — original filename is discarded; a UUID is used for storage (`uuid4().hex + ext`)

The last point prevents **path traversal attacks** (e.g. `../../etc/passwd` as a filename).

### 7. Non-root Docker container
```dockerfile
RUN groupadd -r appuser && useradd -r -g appuser appuser
USER appuser
```
If the Python process is ever compromised, it cannot write outside `/app/uploads` or escalate privileges.

### 8. Network isolation in Docker Compose
The `internal` Docker network has no external routing — only nginx can receive external traffic. The database and backend are completely unreachable from the internet.

### 9. Security headers on every response (nginx)
```
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
X-XSS-Protection: 1; mode=block
Referrer-Policy: strict-origin-when-cross-origin
Content-Security-Policy: default-src 'self'; ...
```
These defend against clickjacking, MIME sniffing, reflected XSS, and cross-origin data leakage.

### 10. Audit log — immutable record of everything
Every state change — vehicle created/updated/deleted, payment recorded, document uploaded, login — is written to `audit_logs` with: user, timestamp, IP address, before/after values.

The audit log cannot be edited through any API endpoint. It is append-only.

### 11. RBAC — explicit, hierarchical
Three roles: ADMIN > STAFF > GUEST.

Sensitive operations require explicit role checks:
- Deleting a vehicle → ADMIN only
- Creating/updating → STAFF or ADMIN
- Read-only → any authenticated user

Guest role is provided for clients or external viewers who need visibility but no write access.

### 12. User enumeration prevention
The login endpoint returns the same error for "user not found" and "wrong password":
```
"Invalid email or password"
```
This prevents attackers from learning which emails are registered. `verify_password` is always called even when the user doesn't exist (to maintain constant response time and prevent timing attacks).

### 13. OpenAPI docs disabled in production
```python
docs_url="/docs" if settings.ENVIRONMENT != "production" else None
```
The interactive API explorer is only available in development mode. In production, the OpenAPI schema is still available at `/openapi.json` for integration tooling, but the interactive UI (which could be used to try attacks) is disabled.

### 14. No backdoors or master passwords
There are no hidden admin accounts, no hardcoded credentials, no "support access" bypass. The admin account is seeded from `.env` on first run and never touched again by the application code.

---

## Why These Technology Choices

### FastAPI (not Django REST Framework)
- Auto-generates OpenAPI spec from type hints — no extra work
- Pydantic v2 validates all input at the boundary — invalid data never reaches business logic
- Async support built-in — needed for webhook dispatch
- Much lighter than Django for a focused API

### PostgreSQL (not SQLite)
SQLite is fine for development but breaks under concurrent writes (which a multi-user ERP will have). PostgreSQL handles concurrent transactions correctly and supports proper constraints.

### Alembic for migrations
Database schema changes are tracked in version-controlled migration files. When you change a model, you generate a migration (`alembic revision --autogenerate`), review it, and apply it (`alembic upgrade head`). This means:
- Changes are reversible (downgrade support)
- Multiple developers stay in sync
- Production upgrades are safe and auditable

### React Query (not Redux/Zustand)
Server state (data from the API) and client state (UI state) are fundamentally different. React Query handles caching, refetching, loading/error states for server data with no boilerplate. No global store needed.

### Material UI v5
A production-grade component library with built-in mobile responsiveness. The design is intentionally clean and functional — this is a business tool, not a marketing site. MUI's Grid system and responsive breakpoints handle the mobile-first requirement without custom CSS.

### Docker Compose (not Kubernetes)
VCMS targets a single-VPS deployment. Docker Compose is the right tool — simple, well-documented, easy to operate without DevOps expertise. Kubernetes would add operational complexity with no benefit at this scale.

---

## Webhook System

External systems can subscribe to VCMS events (vehicle status changes, payments, deliveries) via webhooks.

Each webhook delivery is signed with HMAC-SHA256:
```
X-VCMS-Signature: sha256=<hex_digest>
```
The receiving system verifies the signature using the webhook's shared secret. This ensures the payload came from VCMS and was not tampered with in transit.

**Why not OAuth?** For server-to-server event delivery, shared secrets with HMAC signing (the same approach used by GitHub, Stripe, and Shopify) are simpler and equally secure.

---

## File Storage Architecture

The system uses a **local-first with S3-compatible fallback** design:
- By default: files saved to `/app/uploads` inside the Docker volume
- In production: set `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` in `.env` to switch to Cloudflare R2, AWS S3, Backblaze B2, or any S3-compatible service

No code changes needed to switch from local to S3 — it's a configuration change.

---

## What's Not Included (Intentional KISS Decisions)

- **Email notifications** — can be added by connecting a webhook to SendGrid/Mailgun
- **PDF generation** — can be added as a separate service consuming webhooks
- **Multi-company** — single-tenant by design; multi-tenancy adds significant complexity
- **Real-time updates** (WebSockets) — React Query polling (60s interval on dashboard) covers the use case without the operational complexity of WebSocket connections
- **Redis/Celery** — webhook dispatch uses FastAPI BackgroundTasks (runs in the same process). Sufficient for low-volume; can be replaced with Celery + Redis when throughput demands it.

---

## Deployment Checklist

Before going live:

- [ ] `cp .env.example .env` and fill in all REQUIRED fields
- [ ] `SECRET_KEY`: generate with `python -c "import secrets; print(secrets.token_hex(32))"`
- [ ] `POSTGRES_PASSWORD`: strong random password
- [ ] `ADMIN_PASSWORD`: strong password, 12+ characters
- [ ] Set `CORS_ORIGINS` to your production domain
- [ ] Set `ENVIRONMENT=production` (disables API docs UI, enables strict CORS)
- [ ] Set up HTTPS (add TLS cert to `nginx/certs/`, uncomment HSTS header in nginx.conf)
- [ ] Set up regular PostgreSQL backups (`pg_dump`)
- [ ] Test all endpoints with the Postman collection

---

## Running Alembic Migrations

```bash
# After changing models in backend/app/models/:
cd backend
alembic revision --autogenerate -m "add vehicle notes field"
# Review the generated file in alembic/versions/
alembic upgrade head

# In Docker:
docker compose exec backend alembic upgrade head
```

---

*This system was built with no backdoors, no hardcoded credentials, no security shortcuts, and no debug endpoints that could expose data in production. Every security decision is documented above.*
