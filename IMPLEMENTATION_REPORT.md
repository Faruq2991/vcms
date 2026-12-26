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
- **nginx**: 300 req/min on `/api/*`, 5 req/min on login, signup, invite acceptance and password change (applied before the request reaches Python)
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


---

# Addendum — Step 1: Organisations, signup, roles (December 25, 2026)

## Why
The first build had one hard-coded admin and no signup. Customers need to sign up as an individual or a company, pay once per organisation, and add their own staff.

## Design (the simple kind of multi-tenancy)
- One database, one `organisations` table. Every tenant table (vehicles, documents, financials, payments, webhooks, audit logs) carries `organisation_id`.
- The organisation always comes from the authenticated user, never from the request. A record from another organisation returns **404**, so its existence isn't revealed (`app/core/tenancy.py`).
- An individual is an organisation with one seat, so there is a single code path and no migration when a solo agent hires someone.
- Invites: the owner creates a one-time link (stored only as a SHA-256 hash, valid 7 days). The invitee sets their own password, so owners never handle passwords. Seats count active users plus pending invites.
- The platform admin has no organisation and every data endpoint rejects such a user, so operating the service does not give access to customer data.

## Security corrections to the first build
I found these while reviewing and testing my own code.
1. **Webhook background tasks used a closed database session** and would have failed. They now open their own session.
2. **Webhook URLs could target internal addresses (SSRF)**, which becomes serious once customers create webhooks. Only https URLs resolving to public addresses are accepted, re-checked at delivery, with redirects disabled. Signing secrets are now server-generated and shown once.
3. **Client IP could be spoofed** via `X-Forwarded-For`, defeating rate limits and falsifying audit IPs. nginx now overwrites the header with the real peer address.
4. **The Python rate limiter was configured but never applied.** Limits are now applied to signup, login, refresh, invite-accept and password change.
5. **Login timing leaked whether an email existed** (the report claimed otherwise). A dummy hash is now always verified.
6. **Uploads trusted the declared file type.** The file's real leading bytes must now match, and downloads cannot resolve outside the upload directory.
7. **Production with an empty `CORS_ORIGINS`** fell back to the permissive development rule. Production now never does.
8. **Docker network**: `internal: true` would have blocked the backend's outbound webhooks and S3 calls. The backend now also joins the external network (no ports published); the database remains internal-only.
9. **Frontend failed `npm run build`** under strict TypeScript settings. Fixed, and the production build now passes.
10. Passwords are capped at 72 bytes (a bcrypt limit) and `bcrypt` is pinned to a version compatible with passlib.

## Verification
- 14 automated tests pass (`backend/tests`) on both SQLite and PostgreSQL 16, including: another organisation cannot read/patch/delete vehicles, documents, financials or payments; each role's limits; invites are single-use and seat-limited; deactivated users lose access immediately; a suspended organisation is locked out; the platform admin cannot read tenant data; fake uploads and internal webhook URLs are rejected.
- Frontend type-check and production build pass.
- The app was run as in production (PostgreSQL, two workers, the real nginx config, the built frontend) and driven in a browser: login error, signup, add vehicle, upload, download, payment, invite, accept invite, repeated reloads. That run found and fixed five more faults: a two-worker crash on first start, no error shown for a wrong password, document downloads always failing, rate limits so tight that normal use was blocked, and page reloads logging people out.

### Not done yet
- The Docker images themselves have not been built and run.
- **Two-factor login** is not implemented.
- **S3 storage is incomplete**: uploads go to the bucket but downloads do not read from it. Leave `S3_BUCKET` empty for now.
- Deleting a document removes its record but leaves the file on disk.
- Changing a password does not end sessions already open on other devices.
- PostgreSQL row-level security.

---

# Addendum — Step 2: Platform management, plans and billing (December 25, 2026)

## Why
The platform page was a bare list. It didn't say who was signed in, what the page was for, what plan a customer was on, or what to do next. There was also no way to sell anything.

## What was built
**Platform manager**
- **Overview:** who you are and what you can see, a to-do list (plan requests, setup steps, customers whose time ran out), business figures, a schedule of when each trial or paid period ends, and six-month trends.
- **Organisations:** searchable list, and a page per organisation with plan, seats, usage, payments, people and a history of what was done. Actions: record payment, void the latest payment, extend trial, change plan, extra seats, suspend, reactivate.
- **Plans:** name, price, seats and description per tier, published or not, plus the payment instructions customers see.
- **How it works:** a plain-language guide to the system, the statuses and the roles.

**Customer (owner only)**
- **Billing page:** current plan, days left, seats used, available plans, past payments, and a button to request a plan.
- **Notice** on every page during the last 7 days and after time runs out.

## Decisions
- **Payments are recorded by hand for now.** The customer requests a plan, pays by transfer, and the platform manager records it. No card data touches the system. An online gateway can later call the same `record_payment` function.
- **Paying early never loses days.** New time starts when the current trial or paid period ends.
- **Payments are never edited or deleted.** A mistake is voided, which keeps the row and restores the previous plan and end date.
- **Status is computed from dates, not stored,** so it can't go stale.
- **When time runs out, the account becomes view-only.** Everyone can still sign in, read records and download documents. Adding or changing vehicles, documents, costs, payments, invites and webhooks is refused by the server until a payment is recorded or the trial is extended. Billing, revoking invites and disabling members keep working. The rule is attached to whole routers, so endpoints added later are covered too.
- **Only seat limits are enforced per plan.** Feature lists are descriptions.
- **Starter plans are unpublished.** Their prices are examples, hidden from customers until edited and published.
- **Privacy:** the platform endpoints return counts of vehicles but no vehicle, document, client or customer payment. A test checks this.

## Migrations
Alembic now runs at startup behind a lock. A version 1.1 database is recognised and upgraded in place. This was tested by filling a 1.1 database, starting the new version on it, and confirming every record and the signed-in session survived.

## Verification
25 backend tests pass on SQLite and on PostgreSQL 16 through the real migrations. The new screens were driven in a browser at desktop and phone widths. The Docker images have still not been built in the development environment.

---

# Addendum — Step 3: Costs on a vehicle (December 25, 2026)

- Owners and managers can enter customs duty, clearing fee, port charges, transport and other charges. Before this there was no screen for costs, so totals stayed at zero and balances were wrong.
- A client payment recorded by mistake can be voided. It stops counting but stays in the list, and both actions are in the audit log.
- The server now refuses negative, non-numeric and oversized amounts.
- Migration `0003` adds `payment_records.voided_at`. It is applied at startup and keeps existing data.

---

# Addendum — Step 4: Shipments, containers, ports and terminals (December 25, 2026)

## Why
A record used to be one car, so a container had nowhere to go, and ports were free text that everyone spelled differently.

## What changed
- **The core record is a shipment.** It holds vehicles that came on their own, containers, or both, and as many of each as needed. A container holds vehicles, other cargo, or both. Documents, costs, payments and status belong to the shipment. This matches section 7 of the platform design document.
- **Port and terminal lists.** Choosing a port shows its terminals and bonded terminals. 18 ports are listed: 8 seaports, 7 airports and 3 dry ports.
- **Any other terminal can be typed in**, and is offered again to that organisation next time. There is no complete public list of bonded terminals (a July 2026 newspaper estimate was 70 to 80 in Lagos alone), so only names confirmed in a published source are built in. Sources are noted in `backend/app/reference/ports.py`.
- **Shipments can be edited**, which wasn't possible before.
- **Typing mistakes are caught**: VINs can't contain I, O or Q; container numbers must have the right shape, and a wrong check digit gives a warning.
- Lists show more than the first 50 records, and search covers VIN, make, model, container, bill of lading and client.

## Decisions
- Up to 10 vehicles per container are accepted, with a reminder above the usual 4, because racked containers can carry more.
- One client per shipment. If cars in one container belong to different clients and are billed separately, add one shipment per client with the same container number.
- The API moved from `/api/vehicles` to `/api/shipments`, and webhook events from `vehicle.*` to `shipment.*`. Existing webhook subscriptions are converted.

## Migration 0004
The old vehicles table becomes shipments, so every document, cost and payment stays attached. Cars and container numbers move to their own tables, and ports typed as "PTML", "Five Star", "Apapa" and similar are matched to the new list. Anything unrecognised is kept as typed. Tested on a populated older database.

---

# Addendum — Step 5: Password reset, email confirmation and two-factor login (December 25, 2026)

## What was built
- **Email confirmation.** After signup, nothing but the "check your email" screen works until the address is confirmed. A mistyped address can be corrected there.
- **Password reset** by emailed link, valid for 1 hour and usable once. It signs out every device and does not bypass two-factor.
- **Two-factor login** with an authenticator app, plus 10 one-time recovery codes. Required for owners and the platform manager.
- **Account page** for everyone: change password, manage two-factor.
- **Sessions can be ended.** Changing or resetting a password, or turning two-factor on, signs out other devices immediately.
- New sign-in and signup screens.

## Decisions
- **Links and recovery codes are stored only as hashes**, and authenticator secrets are encrypted, so a leaked database can't be used to sign in.
- **"Forgot password" answers the same way** for known and unknown addresses.
- **Five wrong codes lock the second step for 15 minutes**, counted per account, so changing address or restarting the login doesn't help. Each code works once.
- **Emailed links need a click on a button**, because mail scanners open links and would use them up.
- **With email off, the app keeps working** instead of locking people out. The platform overview says so until it is set up.
- **Recovery without a back door.** Resetting someone's two-factor never gives the person doing it access: the password is still needed, the action is logged, and the account holder is told by email. The server commands need shell access to the server.
- The sign-in limit is now 20 requests a minute per address, because a two-factor sign-in is two requests and an office shares one address.

## Verification
54 backend tests on SQLite and PostgreSQL 16, and a browser run of every flow against a local mail server. Real delivery depends on your email provider and has not been tested.

## Not included
Login tokens are still kept in the browser's storage. Moving them to HTTP-only cookies, as the design document asks, is still to do.

---

# Addendum — Step 6: Clearing stages and the stuck flag (December 25, 2026)

## Rules, as confirmed by the product owner
- Order: PAAR applied, PAAR approved, arrived, duty paid, examination, released, picked up.
- **PAAR applies only to containers.** A shipment of vehicles on their own starts at Arrived and never shows a PAAR stage or number. The server enforces this.
- A shipment is **stuck after 24 hours** in one stage. Change it with `STUCK_AFTER_HOURS`.

## Decisions
- Stages can be skipped forwards, because work is often entered after the fact. Moving back needs a reason.
- Every move is kept with who, when, how long and why, and can't be edited.
- Two cases are not counted as stuck: finished shipments, and containers with an approved PAAR whose arrival date is still ahead, since they are only waiting for the ship.
- A new shipment can start at whatever stage it has really reached.
- A shipment with both a container and loose vehicles uses the PAAR stages.

## Migration 0006
Arrived stays; Under inspection and Customs hold become Examination; Cleared and Released become Released; Delivered becomes Picked up. The old label is kept in each shipment's history. "Customs hold" will come back as an issue on the shipment, as the design document describes.

---

# Addendum — Step 7: Assigned jobs (December 25, 2026)

## Rule, as decided by the product owner
Staff see only the shipments assigned to them. Owners and managers see everything and hand out the work.

## How it works
- The rule lives in one place (`visible_shipments` in `app/core/tenancy.py`) and covers lists, search, documents, costs, history, dashboard figures, activity and terminal suggestions. A job that isn't theirs is reported as "not found".
- A shipment has one assignee. A shipment added by a staff member is theirs. Only owners and managers can reassign.
- Reassigning, demoting or disabling someone takes effect immediately. Disabling someone puts their unfinished jobs back to "nobody yet".
- The full team list, with emails and two-factor status, is now for the owner only. Managers get names to assign to.

## Migration 0007
Jobs added by a staff member are given to them. All others start unassigned, so an owner or manager needs to hand them out.

## Found by the tests
While adding this, a test showed that staff could still download a document from someone else's job through its direct address. That was fixed before release.

---

# Addendum — Step 8: Issues, demurrage clock, missing documents and dashboard (December 25, 2026)

Covers sections 5, 6 and part of 8 of the platform design document.

## Rules
- **Issues.** A shipment can have several open at once. Each has a type, notes, files, the person handling it, when it started and how it was resolved. Open issues must be closed before a shipment is marked picked up. When a job changes hands, its open issues follow it.
- **Demurrage clock.** Free days and the first free day are entered per container, because terms vary. The first day counts as day one. The warning starts 3 days before they run out, and the clock stops at pickup. Days are Nigerian calendar days wherever the server is. The clock counts days, not money.
- **Missing documents.** Bill of lading always; Form M and commercial invoice for containers; PAAR once approved, for containers; duty receipt from Duty paid; release order from Released. **This list is an assumption to check with working agents.** It only informs, and never blocks a stage.
- **Dashboard order.** Demurrage first (longest over, then soonest to run out), then longest stuck, then other open issues. Staff see figures for their own jobs only.

## Migration 0008
Adds issues, free days and three document types. A shipment that was on "Customs hold" and has not moved since gets an open issue, so the hold isn't lost.

## Verification
80 backend tests on SQLite and PostgreSQL 16, an upgrade of an older database, and browser runs at desktop and phone widths.

## Still to do from the design document
- Alerts by email, SMS or WhatsApp. Warnings show only inside the app for now.
- Virus scanning and keeping old versions of documents; S3 downloads.
- Online payment with verified webhooks, and a grace period before view-only.
- Row-level security in PostgreSQL, login tokens in HTTP-only cookies, a log of document downloads.
- Privacy policy, data access and deletion requests, encrypted backups.
- Client view, reports and duty estimator.

---

# Addendum — Step 9: Platform account, new look (December 25, 2026)

Appearance only, and only for the platform manager. Nothing works differently, and no server code changed.

- **Own theme** (`platformTheme` in `frontend/src/theme.ts`): harbour navy, crane yellow for the main action and your place in the menu, and a wide cut of the same typeface for headings. Customer screens keep the original theme and don't download the extra font.
- **Overview page** redesigned: a banner that says how many things need attention, and a "yard" where every customer is a container coloured by status and links to its account. Figures, to-do list, time left and trends are all still there.
- Status is always shown with an icon and a word, never by colour alone.

Checked with no customers and with seven, at desktop, tablet and phone widths. Eight customer and sign-in screens were compared with the previous version and are pixel-identical.

---

# Addendum — Step 10: Platform look, remaining pages (December 25, 2026)

Appearance only, platform manager only. No server code changed.

- **Organisations:** filters are now buttons with counts, each customer has a container with its initials painted by status, seats show as a bar, and a click anywhere on a row opens the account.
- **Single account:** the customer's container hangs from the crane with the time they have left. The main facts are in cards, each action has an icon, and the history is a timeline. "Record payment" moved from the side list to the top of the page.
- **Plans:** published plans have a yellow container top and unpublished ones a grey one. A preview shows customers' view of the payment details as they are typed.
- **Email and How it works** have the same heading band. Their contents are unchanged.
- Shared pieces are in `frontend/src/components/platform/look.tsx`.

---

# Addendum — Step 11: Name, icon and collapsible menu (December 25, 2026)

- **Name:** the product is now called D Odogwu on the customer side, the platform side, in emails and in authenticator apps. It is set in `frontend/src/components/Brand.tsx`, `frontend/index.html`, `frontend/public/manifest.json` and `APP_NAME` in `backend/app/config.py`.
- **Not Customs:** the sign-in pages and every email say it is independent and not part of the Nigeria Customs Service or B'Odogwu, because the names are close and scams have used the B'Odogwu name.
- **Kept as VCMS on purpose:** the webhook headers, the two-factor encryption label, browser storage keys, the database and the repository. Changing these would break existing logins and integrations.
- **Icon:** a yellow D drawn as a shipping container, for browser tabs, bookmarks and phone home screens.
- **Menu:** on larger screens it collapses to icons and the choice is remembered on that device. On phones it opens and closes from the button at the top.

---

# Addendum — Step 12: Trusted devices (December 26, 2026)

People with two-factor login can skip the code on their own device for 30 days.

- It is off unless the person ticks the box, and it never skips the password.
- The browser holds a random secret in a cookie that page scripts can't read (HTTP-only, same-site, and HTTPS-only when `APP_URL` is HTTPS). The database holds only its hash.
- The 30 days run from when the code was entered. Using the device doesn't extend them.
- Changing or resetting the password, or turning two-factor login off or on, ends it on every device.
- The person is emailed when a device is added, and it is written to the audit log. Devices are listed under Account and security and can be removed.
- It isn't offered with a recovery code, or to the platform manager.
- Migration 0009 adds the `trusted_devices` table. It runs by itself at startup.

---

# Addendum — Step 13: Customer side in the platform's look (December 26, 2026)

Appearance only. No server, database or permission changes. The platform manager's own pages look the same, except that Account and security has the new header.

- Companies and solo agents get the same layout, headings, buttons and containers as the platform side, on a port blue band. The platform manager's band stays navy, so the two are not confused.
- **Dashboard:** jobs in progress are containers in a yard, painted by how they are doing, with cards for the main numbers and a lane per stage.
- **Shipments:** filter buttons with counts, a container or car per row, and the whole row opens the shipment.
- **One shipment:** free days or the current stage hang from the crane, and the stages are a row of containers.
- **Team, Billing, Account and the add/edit form** match.
- Colour always comes with an icon or words.
- A solo agent with one seat no longer sees anything about assigning jobs, since there is nobody to assign them to.

---

# Addendum — Step 14: In transit, with PAAR beside it (December 26, 2026)

- **In transit** is the first stage for vehicles and containers, and the default for new jobs, so a job can be logged before its ship arrives.
- While in transit the arrival date is the expected day. Moving to Arrived asks for the real day. Cargo marked as arrived can't have an arrival date in the future.
- A ship that is late is flagged with "Has it arrived?". One that is still on time is never flagged as stuck.
- **PAAR** is no longer part of the stages. It has its own track (not applied, applied, approved) that can finish at sea or after landing. Containers only. A PAAR that waits 24 hours for approval is flagged.
- Moves on both tracks are in the history, and moving either back needs a reason.
- Migration 0010 converts existing jobs: those at a PAAR stage become in transit with that PAAR status; "Arrived" with a future arrival date becomes in transit; other containers count as PAAR approved, unless only an application was recorded.
- For integrations: the stages `paar_applied` and `paar_approved` are gone, and there is a new `shipment.paar_changed` event.

---

# Addendum — Step 15: No duty without an approved PAAR (December 26, 2026)

- A container can be in transit or arrived while its PAAR is applied for and approved, but it can't move to Duty paid, or any stage after it, until the PAAR is approved.
- The server enforces this for moving, jumping ahead, adding a job that is already under way, and adding a container to an existing job. The screens show why a step is closed.
- A PAAR must be applied for before it is approved, and can't be taken back once duty is paid unless the shipment first moves back to Arrived.
- Vehicles on their own are not affected.
