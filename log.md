# D Odogwu change log

This is the file to come back to when something goes wrong. It records every change that is in effect, why we made it, and what it does to the system. The newest change is at the top.

**Rules for this file**
- A change is logged only when it takes effect, which means it is merged into `main` on GitHub. Ideas, plans and unfinished work don't go here.
- The entry is part of the same merge as the change, so the two can't drift apart.
- Entries are not rewritten later. If a change is undone or replaced, that gets a new entry.
- This file is public. No passwords, keys, customer details or server addresses.

**Contents:** [When something goes wrong](#when-something-goes-wrong) · [Rules that must not change](#rules-that-must-not-change) · [Changes](#changes) · [Entry template](#entry-template)

---

## When something goes wrong

1. Note the time, the page, and the exact message on the screen.
2. Read the server's messages: `docker compose logs --tail=100 backend`
3. See which version is running: `git log --oneline -1`
4. Find the area in the table below and read those entries, newest first. Each one ends with what to check.

| What you see | Read |
|---|---|
| A page is blank or crashes when you move around | The newest entry, then 6 |
| Can't move a job to Duty paid | 17, 16 |
| Can't set an arrival date | 18, 16 |
| A vehicle has no port or stage of its own, or can't be added to a container's job | 19 |
| A staff member can't see a job | 9 |
| Everything is view-only | 3, 2 |
| A job is marked stuck or late | 8, 16 |
| Demurrage or missing papers look wrong | 10 |
| Costs, payments or balances look wrong | 4 |
| The app is slow or stops answering when many people use it | 24 |
| Asked for a code, not asked for a code, or locked out | 14, 7 |
| The browser says the site is not secure, or the certificate has run out | 28 |
| A warning says the app is down, or a test failed on GitHub | 27 |
| Backups fail, or something must be brought back | 26 |
| Emails don't arrive | 7, 13 |
| Colours or layout look wrong | 15, 12, 11 |
| The backend won't start after an update | The newest entry that says "Database: changed" |
| Another system connected to ours stopped working | 19, 16, 8, 5 (each changed the API or webhook events) |

### Backups
A backup is made every day at 2 am in Nigeria, tested, and kept for two weeks in the `dodogwu-backups` folder beside the project.
```bash
docker compose run --rm backup now     # make one now, for example before an update
docker compose run --rm backup list    # show them
```
To go back to one, which replaces everything entered since:
```bash
docker compose stop backend
docker compose run --rm backup restore NAME
docker compose up -d
```
Backups hold customer data. Never put them inside the project folder, because the project is public.

### Undoing a change
Every entry has an ID.
- **Database: no change.** `git revert -m 1 ID`, then `docker compose up -d --build`. This is simple for the newest change. An older one may clash with what was built on top of it.
- **Database: changed.** Don't undo the code by itself, because the old code can't start on the new database. It needs the backup taken before that update, and anything entered since then would be lost. A new fix is usually better than going back.

Never run `docker compose down -v`. The `-v` deletes the database and every upload.

---

## Rules that must not change

Decided by Faruq. A change that breaks one of these is a fault, even if everything else works.

1. PAAR is for containers only, never for vehicles that came on their own (RoRo).
2. PAAR goes applied, then approved. It can happen while the ship is still at sea.
3. PAAR must be approved before duty is paid.
4. The stages are: in transit, arrived, duty paid, examination, released, picked up.
5. One bill of lading is one job. A RoRo vehicle is always its own job.
6. A job is stuck after more than 24 hours in one stage.
7. When a trial or plan ends, the account becomes view-only. Nothing is deleted.
8. Staff see only the jobs assigned to them.
9. Every customer sees only their own records. The platform manager never sees customer records.
10. The platform manager always needs a code to sign in.
11. No backdoors, and nothing that puts users at risk.

---

## Changes

### 28. HTTPS for a server with a domain
30 December 2026 · Pull request #28 · Database: no change

- **What changed:**
  - `sh ops/https.sh example.com` gets a free Let's Encrypt certificate and switches the site to HTTPS. A new `certbot` service renews the certificate by itself.
  - With HTTPS on, plain HTTP and `www` addresses go to the one HTTPS address. Browsers are told to use only HTTPS for 30 days.
  - The nginx settings are now in four files: `nginx.conf` (general), `app.conf` (what the site serves), `http.conf` and `https.conf`. The rules in `app.conf` are the same ones as before.
- **Why:** Without HTTPS, passwords and customer records cross the internet unprotected.
- **Effect:** Nothing changes on your own computer, which stays on plain HTTP. A server changes only after the command is run on it. The command also fills in `APP_URL`, `CORS_ORIGINS` and `COMPOSE_FILE` in `.env`.
- **If something goes wrong:**
  - The command stops at step 2: the domain or its `www` does not point at the server yet, or port 80 is closed. The site stays on HTTP. Fix it and run the command again.
  - The certificate ran out: look at `docker compose logs --tail=50 certbot`, then run the command again.
  - After an update that only changes nginx settings, run `docker compose restart nginx`.
- **Code:** `ops/https.sh`, `docker-compose.https.yml`, `docker-compose.yml`, `nginx/`, `.github/workflows/tests.yml`

### 27. An address to watch, a limit on logs, and tests that run by themselves
29 December 2026 · Pull request #27 · ID `77f8ad9` · Database: no change

- **What changed:**
  - `/api/health` answers `ok` only when nginx, the app and the database all work. An outside monitor can watch it and send a warning when it stops. `docker compose ps` now shows whether the backend is healthy.
  - Each service keeps at most 50 MB of messages.
  - GitHub runs all the tests on every pull request and after every merge. It also builds the whole system, starts it, signs in, makes a backup and restores it.
- **Why:** Nobody would have known the app was down until a customer complained. Logs had no limit and could have filled the disk. The tests ran only when somebody remembered.
- **Effect:** Nothing changes in the app. Services are recreated on this update, so their older messages are cleared once.
- **Not covered yet:** No warning is sent until a monitor is pointed at the live address. See "A warning when the app is down" in the README.
- **If something goes wrong:**
  - `{"status":"down"}` means the app works but can't reach the database. Look at `docker compose logs --tail=50 db`.
  - Error 502 means the backend isn't running. Look at `docker compose logs --tail=100 backend`.
  - A failed test is on the Actions tab on GitHub. Don't merge until it passes.
- **Code:** `backend/app/main.py`, `docker-compose.yml`, `.github/workflows/tests.yml`, `backend/tests/test_health.py`

### 26. A tested backup every day
27 December 2026 · Pull request #26 · ID `18cedd2` · Database: no change

- **What changed:** A new `backup` service saves the database and the uploaded papers once a day. It restores each backup into a spare database to prove it works, then keeps it for 14 days. One command goes back to a chosen backup.
- **Why:** There was only one copy of everything, and backing up depended on somebody remembering.
- **Effect:** Nothing changes in the app. The backups are in `dodogwu-backups`, beside the project folder. Papers that haven't changed are shared between backups, so they take little extra space. A paper deleted in the app stays in the backups for up to 14 days.
- **Not covered yet:** The backups are on the same computer as the app. A copy elsewhere will be set up with the VPS.
- **If something goes wrong:**
  - `docker compose logs --tail=20 backup` should show "saved and tested" for today. After "FAILED" it tries again every 10 minutes.
  - "WARNING: papers are on record but their files are not on the server" means some uploads are missing from the disk. The backup itself is fine.
  - Restoring saves the current state first, so a wrong restore can be undone.
- **Code:** `ops/backup.sh`, `ops/Dockerfile`, `docker-compose.yml`, `.env.example`

### 25. Deleted papers are really removed
27 December 2026 · Pull request #25 · ID `ccf8e60` · Database: no change

- **What changed:** Deleting a paper, or a job with its papers, now also deletes the files from the server's disk.
- **Why:** Before this, a deleted paper left the list but its file stayed on the disk. That wasted space, and a customer who deletes something expects it to be gone.
- **Effect:** A deleted paper can't be brought back, except from a backup made before it was deleted. Only managers and owners can delete, as before.
- **If something goes wrong:** "Could not remove a deleted paper" in the backend's messages names the file that is still on the disk. Papers deleted before this change were not cleaned up.
- **Code:** `backend/app/services/file_service.py`, `backend/app/api/routers/documents.py`, `shipments.py`

### 24. A crowd can't freeze the app
27 December 2026 · Pull request #24 · ID `7619187` · Database: no change

- **What changed:** When it is very busy, requests wait in line, first come, first served. A request also gives its database connection back as soon as its answer is ready.
- **Why:** In testing, 200 people opening pages at the same instant made every request wait for the others, and the app froze.
- **Effect:** Nobody notices on a normal day. At very busy moments pages open more slowly but still open: 400 people at the same instant were all answered, the slowest after 14 seconds. A customer's slow webhook no longer holds up other people.
- **If something goes wrong:** If pages are slow for everybody at busy times, the server needs more power. "QueuePool limit" in the backend's messages means this protection isn't working.
- **Code:** `backend/app/core/busy.py`, `backend/app/database.py`, `backend/app/main.py`. Endpoints now use `db_session` instead of `Depends(get_db)`.

### 23. Newer versions of five libraries
27 December 2026 · Pull request #23 · ID `8e53bb7` · Edited and tested by Faruq · Database: no change

- **What changed:** FastAPI (0.115.5 to 0.168.5), python-jose (3.3.0 to 3.5.0), python-multipart (0.0.20 to 0.0.37), pytest (8.3.4 to 9.2.0) and react-router-dom (6 to 7.18.8).
- **Why:** The older versions had known security problems that the newer ones fix.
- **Effect:** Nothing looks or works differently. The next `docker compose up -d --build` takes longer once, because it downloads the new versions.
- **If something goes wrong:** Faruq added a job, uploaded a paper and downloaded it on these versions before they went in. If a page or upload misbehaves right after this update, compare with the versions above in the two files below.
- **Code:** `backend/requirements.txt`, `frontend/package.json`, `frontend/package-lock.json`

### 22. The add cards sit below a job's details
27 December 2026 · Pull request #22 · ID `e6a8275` · Database: no change

- **What changed:** On Add shipment and Edit shipment, the "Add another vehicle" and "Add a container" cards moved below Arrival, just above Client.
- **Why:** They sat between the vehicle and its Progress and Arrival sections, which split one job's details in two.
- **Effect:** Screen only. On an empty form the cards are still at the top, because that is the first choice to make.
- **Code:** `frontend/src/pages/ShipmentFormPage.tsx`

### 21. Safer backups
27 December 2026 · Pull request #21 · ID `76a46a2` · Database: no change

- **What changed:** The README's backup command now saves in your home folder, and also copies the uploaded papers. Git ignores backup files inside the project folder.
- **Why:** The old command saved the backup inside the project folder. The project is public, so customer data could have been uploaded to GitHub by mistake.
- **Effect:** None on the app. Files ending in `.sql` or `.dump`, folders with "backup" in the name, and anything starting with `dodogwu-` are not sent to GitHub.
- **If something goes wrong:** A backup made with the old command may still be in the project folder as `backup.sql`. Move it out with `mv backup.sql ~/`. If a file you do want on GitHub is being ignored, `git check-ignore -v FILE` shows the line responsible.
- **Code:** `.gitignore`, `README.md`

### 20. This change log
27 December 2026 · Pull request #20 · ID `a0d86f2` · Database: no change

- **What changed:** Added this file, and a line in the README that points to it.
- **Why:** To have one place to go back to when there is an issue.
- **Effect:** None on the app. From here on, every change arrives with its entry.

### 19. RoRo vehicles and containers are separate jobs
27 December 2026 · Pull request #19 · ID `4b3b910` · Database: no change

- **What changed:**
  - On Add shipment, a vehicle and a container added together become separate jobs for the same client. Each has its own port, terminal, bill of lading, arrival date, stage and assignee.
  - One button saves them all. If one has a mistake, none is saved.
  - Containers added together stay in one job.
  - A job page lists the client's other jobs, and the shipments list can be filtered to one client.
- **Why:** A vehicle added with a container was saved inside the container's job, so it couldn't have its own port or move through the stages.
- **Effect:** The server refuses a job that mixes a RoRo vehicle with a container or with another RoRo vehicle. Older mixed jobs still open and can be edited, but are not split by themselves.
- **For connected systems:** New `POST /api/shipments/batch`, and `?client=` on the list. A mixed job sent to `POST /api/shipments` is now refused.
- **If something goes wrong:**
  - "A vehicle that came on its own is a separate job" is the new rule working.
  - To split an older mixed job, open Edit details, remove the vehicle and save, then add the vehicle as a new shipment.
  - Client linking uses the whole name. "Ade" and "Ade Ltd" count as two clients; capital letters don't matter.
- **Code:** `backend/app/api/routers/shipments.py`, `backend/app/schemas/shipment.py`, `frontend/src/pages/ShipmentFormPage.tsx`, `ShipmentsPage.tsx`, `ShipmentDetailPage.tsx`

### 18. The form explains a future arrival date
27 December 2026 · Pull request #18 · ID `67604ac` · Database: no change

- **What changed:** A job marked Arrived or later no longer greys out future days without a reason. The form says why the date clashes, and on a new job one button switches it to In transit and keeps the date.
- **Why:** Dates after today couldn't be picked and nothing said why, so it looked like a bug.
- **Effect:** Screen only. The rule is the same: cargo that has arrived can't have an arrival date in the future.
- **If something goes wrong:** If the ship is still coming, the stage must be In transit. For a saved job, open it, choose Other stage, then In transit.
- **Code:** `frontend/src/pages/ShipmentFormPage.tsx`

### 17b. Files kept out of GitHub
26 December 2026 · Made by Faruq · ID `f179ec2` · Database: no change

- **What changed:** `.gitignore` now also lists itself, `IMPLEMENTATION_REPORT.md` and `customs-clearing-platform-design.md`.
- **Effect:** None on the app. New copies of those files are not sent to GitHub. Files that were already there stay there.
- **Code:** `.gitignore`

### 17. PAAR must be approved before duty is paid
26 December 2026 · Pull request #17 · ID `7c6962f` · Database: no change

- **What changed:** A container can't move to Duty paid or any later stage until its PAAR is approved. An approved PAAR can't be taken back once duty is paid.
- **Why:** That is how clearing works. Change 16 had allowed duty before the PAAR, which was wrong.
- **Effect:** Enforced by the server, so no screen or connected system can get round it. Vehicles are not affected.
- **If something goes wrong:** "The PAAR must be approved before duty can be paid" is the rule working. Mark the PAAR as applied, then approved, then move the job.
- **Code:** `backend/app/api/routers/shipments.py`, `backend/app/models/shipment.py`, `frontend/src/components/PaarTrack.tsx`, `StageProgress.tsx`

### 16. In transit stage, with PAAR beside it
26 December 2026 · Pull request #16 · ID `6837588` · **Database: changed** (0010)

- **What changed:** Added In transit as the first stage, with an expected arrival date. PAAR became its own track beside the stages, for containers only.
- **Why:** Jobs start before the ship lands, and PAAR can be processed while it is at sea.
- **Effect:** Late ships, and PAARs waiting more than 24 hours, are flagged. Marking a job as arrived asks for the real day. Existing jobs were converted by the update.
- **For connected systems:** PAAR is no longer a stage. It has its own field and `POST /api/shipments/:id/paar`.
- **If something goes wrong:** A job in the wrong stage can be moved with Other stage. Moving back asks for a reason, which stays in the history.
- **Code:** `backend/alembic/versions/0010_in_transit.py`, `backend/app/models/shipment.py`, `frontend/src/shipments.ts`, `frontend/src/components/PaarTrack.tsx`

### 15. Customer pages match the platform look
26 December 2026 · Pull request #15 · ID `1745838` · Database: no change

- **What changed:** All customer pages were redesigned to match the platform side, on a port blue band.
- **Why:** The platform side looked better than the side customers use.
- **Effect:** Appearance only. Solo agents with one seat no longer see anything about assigning jobs.
- **If something goes wrong:** If old colours show after an update, refresh with Ctrl+Shift+R.
- **Code:** `frontend/src/theme.ts`, `frontend/src/components/platform/look.tsx`, `frontend/src/components/cargo.tsx`

### 14. Trust a device for 30 days
26 December 2026 · Pull request #14 · ID `8d0c909` · **Database: changed** (0009)

- **What changed:** Customers can tick "Don't ask for a code on this device for 30 days" when they sign in.
- **Why:** Typing a code at every sign-in was too much for everyday use.
- **Effect:** The password is still needed every time, and the platform manager always needs a code. Trust ends on every device when the password or two-factor login changes.
- **If something goes wrong:** If someone is asked again early, they probably changed their password, cleared the browser's data or used another browser. Lost devices can be removed under Account and security.
- **Code:** `backend/app/services/trusted_devices.py`, `backend/app/api/routers/auth.py`, `frontend/src/pages/LoginPage.tsx`, `AccountPage.tsx`

### 13. The name D Odogwu, an icon and a collapsible menu
25 December 2026 · Pull request #13 · ID `df277ea` · Database: no change

- **What changed:** The product is called D Odogwu on every page, in emails and in authenticator apps. Added a browser icon, and a side menu that collapses on computers and phones.
- **Why:** The product needed its own name and identity.
- **Effect:** Sign-in pages and emails say it is not part of the Nigeria Customs Service. The project folder and database are still called `vcms`, which is expected.
- **If something goes wrong:** If emails still show the old name, change `EMAIL_FROM` in `.env`. An old browser icon goes away when the browser's saved files are cleared.
- **Code:** `frontend/src/components/Brand.tsx`, `Layout.tsx`, `frontend/public/`, `backend/app/services/email_service.py`

### 12. Platform look on the remaining platform pages
25 December 2026 · Pull request #12 · ID `c0da2f2` · Database: no change

- **What changed:** Organisations, single account, Plans, Email and How it works were redesigned to match the overview.
- **Effect:** Appearance only, for the platform manager.
- **Code:** `frontend/src/pages/platform/`, `frontend/src/components/platform/look.tsx`

### 11. The platform account gets its own look
25 December 2026 · Pull request #11 · ID `423985d` · Database: no change

- **What changed:** New colours, headings and menu for the platform manager. The overview shows each customer as a container coloured by status.
- **Why:** The pages were too plain, and the platform side needed to stand apart from the customer side.
- **Effect:** Appearance only, for the platform manager.
- **Code:** `frontend/src/theme.ts`, `frontend/src/components/platform/Yard.tsx`, `frontend/src/pages/platform/OverviewPage.tsx`

### 10. Issues, demurrage, missing papers and a new dashboard
25 December 2026 · Pull request #10 · ID `0e82bd8` · **Database: changed** (0008)

- **What changed:** Jobs can have issues with notes, files and who is handling them. Each container counts down its free days, with a warning 3 days before they end. Each stage lists the papers usually needed. The dashboard puts the most urgent jobs first.
- **Why:** To show what needs attention before it costs money.
- **Effect:** A job with an open issue can't be marked picked up. Jobs on the old "Customs hold" status were given an open issue.
- **If something goes wrong:** No demurrage warning means the free days and first free day were not entered for that container. The list of papers is our assumption and still needs checking with an agent.
- **Code:** `backend/app/services/issues.py`, `backend/app/models/issue.py`, `backend/app/core/dates.py`, `frontend/src/documents.ts`, `frontend/src/pages/DashboardPage.tsx`

### 9. Staff see only the jobs assigned to them
25 December 2026 · Pull request #9 · ID `a69c4b0` · **Database: changed** (0007)

- **What changed:** Owners and managers assign jobs. Staff see only theirs, on every page.
- **Why:** Staff should see only what they work on.
- **Effect:** A job that a staff member adds is assigned to them. Disabling someone returns their unfinished jobs to be handed out.
- **If something goes wrong:** If a staff member can't see a job, check who it is assigned to. On the shipments list, "Nobody yet" shows the jobs without anyone.
- **Code:** `backend/app/core/tenancy.py`, `frontend/src/components/AssigneeField.tsx`

### 8. Clearing stages and stuck jobs
25 December 2026 · Pull request #8 · ID `f3da517` · **Database: changed** (0006)

- **What changed:** Jobs move through named clearing stages, with a full history and the time spent in each. Jobs that stay over 24 hours in one stage are flagged as stuck.
- **Why:** To see where each job is and what is not moving.
- **Effect:** Moving back needs a reason. PAAR was a stage here; change 16 replaced that.
- **For connected systems:** `status` became `stage`, changed with `POST /api/shipments/:id/stage`. Events became `shipment.stage_changed` and `shipment.picked_up`.
- **If something goes wrong:** The 24 hours come from `STUCK_AFTER_HOURS` in `.env`.
- **Code:** `backend/app/models/shipment.py`, `frontend/src/components/StageProgress.tsx`, `StageLabel.tsx`

### 7. Password reset, email confirmation and two-factor login
25 December 2026 · Pull request #7 · ID `705fb43` · **Database: changed** (0005)

- **What changed:** Added email confirmation, password reset by email, and login codes from an authenticator app, with recovery codes.
- **Why:** The system holds customers' business records, so a password alone is not enough.
- **Effect:** Owners and the platform manager must use a code. For managers and staff it is optional. Changing the password signs out other devices.
- **If something goes wrong:**
  - No emails: the `SMTP_*` lines in `.env` are empty or wrong. As the platform manager, use Email, then Send a test email.
  - Code refused: check that the phone sets its time automatically. Five wrong codes lock it for 15 minutes.
  - Lost phone: the owner resets staff on the Team page, and the platform manager resets owners. The README has the server command for the platform manager.
  - Everyone signed out and codes stopped matching: `SECRET_KEY` in `.env` was changed. Put the old one back.
- **Code:** `backend/app/api/routers/auth.py`, `backend/app/services/two_factor.py`, `email_service.py`, `email_tokens.py`, `backend/app/manage.py`

### 6. Fixed a crash when moving between pages
25 December 2026 · Pull request #6 · ID `5e4c33b` · Database: no change

- **What changed:** Fixed how the app scrolls to the top on a new page.
- **Why:** Change 5 introduced it. In newer browsers, moving between pages broke the app.
- **Effect:** Pages open normally again.
- **Code:** `frontend/src/components/Layout.tsx`

### 5. Shipments, containers and a list of ports
25 December 2026 · Pull request #5 · ID `cb3ee0a` · **Database: changed** (0004)

- **What changed:** Vehicle records became shipments, which can hold containers with vehicles or other cargo. Added Nigerian ports with their terminals and bonded terminals. Mistakes in VINs and container numbers are caught.
- **Why:** Agents clear containers as well as vehicles, and typing port names by hand led to mistakes.
- **Effect:** Existing records were converted and kept their papers and balances. A terminal that is not on the list can be typed, and is remembered.
- **For connected systems:** `/api/vehicles` became `/api/shipments`, and events became `shipment.*`.
- **If something goes wrong:** A VIN has 17 characters and never I, O or Q. A VIN can be on only one job in an account. To add or correct a port, edit `backend/app/reference/ports.py`.
- **Code:** `backend/app/models/shipment.py`, `backend/app/reference/ports.py`, `frontend/src/pages/ShipmentFormPage.tsx`

### 4. Costs form, and payments that can be voided
25 December 2026 · Pull request #4 · ID `2f18b28` · **Database: changed** (0003)

- **What changed:** Added a form for duty, clearing fee, port charges, transport and other costs. A client payment entered by mistake can be voided.
- **Why:** Costs had no form, and a wrong payment couldn't be corrected.
- **Effect:** Voided payments stay in the list for the record but don't count towards the balance.
- **If something goes wrong:** If a balance looks wrong, look for a voided or repeated payment on the job's Costs and payments tab.
- **Code:** `backend/app/api/routers/financials.py`, `frontend/src/components/FinancialsTab.tsx`

### 3. View-only when a trial or plan ends
25 December 2026 · Pull request #3 · ID `648d9ff` · Database: no change

- **What changed:** When time runs out, records can be viewed and downloaded but not added or changed.
- **Why:** Customers shouldn't lose their records, but should renew to keep working.
- **Effect:** Enforced by the server. Billing still works. Recording a payment or extending the trial opens the account again at once.
- **If something goes wrong:** The platform manager can check the end date on the organisation's page.
- **Code:** `backend/app/core/security.py`, `backend/app/models/organisation.py`, `frontend/src/components/TrialBanner.tsx`

### 2. Platform management, plans and billing
25 December 2026 · Pull request #2 · ID `7094eb1` · **Database: changed** (0001, 0002)

- **What changed:** Added pages for the platform manager to manage organisations, plans and payments, and a billing page for owners. Database updates now run by themselves when the backend starts.
- **Why:** To run D Odogwu as a business, and to update it without wiping the data.
- **Effect:** Payments are recorded by hand by the platform manager. There is no online payment. Starter plans are hidden from customers until published.
- **If something goes wrong:** If the backend won't start after an update, `docker compose logs backend` shows the database step that failed.
- **Code:** `backend/app/bootstrap.py`, `backend/app/services/subscriptions.py`, `backend/alembic/versions/`, `frontend/src/pages/platform/`

### 1. Organisations, sign-up, invites and roles
25 December 2026 · Pull request #1 · ID `3464883` · **Database: new structure**

- **What changed:** People sign up as an individual (1 seat) or a company (5 seats). Team members join by invite as manager or staff. Every record belongs to one organisation. Faults in the first build were fixed.
- **Why:** So that many agents can use one system without seeing each other's records.
- **Effect:** Databases from the first build could not be carried over.
- **If something goes wrong:** Seeing another organisation's records would be a serious fault. Take the system offline first, then investigate.
- **Code:** `backend/app/core/tenancy.py`, `backend/app/api/routers/team.py`, `auth.py`, `backend/app/models/organisation.py`

### 0. First upload
25 December 2026 · Made by Faruq · ID `c86a793`

- **What changed:** The first version of the project, uploaded to GitHub under the name VCMS.

---

## Entry template

```markdown
### NUMBER. Short name of the change
DATE · Pull request #N · Database: no change / **changed** (NUMBER)

- **What changed:**
- **Why:**
- **Effect:** what people will notice, and which rules or data are affected
- **For connected systems:** only if the API or webhook events changed
- **If something goes wrong:** what to check, and which messages are normal
- **Code:** the main files
```
The merge ID is only known after merging. Until the next entry fills it in, find it with `git log --oneline --grep "pull request #N "`.
