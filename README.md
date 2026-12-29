# Million Pixels

A bilingual (English/Arabic) one-million-pixel advertising canvas with an interactive area selector and an advertiser inquiry workflow.

## Current milestone

- Responsive, mobile-friendly public landing page.
- Interactive 1,000 × 1,000 pixel board (40 × 40 selection grid; each cell represents 25 × 25 pixels).
- English / Arabic interface with RTL support.
- Advertiser inquiry form with server-side validation and explicit consent.
- Node.js HTTP server and PostgreSQL persistence for inquiries.
- Idempotency keys prevent duplicate inquiry rows when a client retries after an uncertain network response.
- Browser-side pending inquiry retry queue: an unconfirmed submission is retained locally for up to 24 hours and retried with the same key when connectivity returns.
- No payment processing, no automatic reservation, and no claim that an inquiry guarantees placement.

## Run locally

Requirements: Node.js 26+ and PostgreSQL.

```bash
npm install
cp .env.example .env
# Edit DATABASE_URL in .env to point to your PostgreSQL database.
npm start
```

Open `http://localhost:3000`. The server creates and additively migrates the `advertiser_requests` table on startup, including the idempotency key and request hash. Without `DATABASE_URL`, the board can be previewed but request submission stays disabled.

## Deployment

The app listens on `PORT` and reads `DATABASE_URL`, which makes it suitable for Railway or another Node.js host with PostgreSQL. Provision a PostgreSQL database, attach its connection URL to the app service as `DATABASE_URL`, configure `ADMIN_PASSWORD` and a random `SESSION_SECRET` (at least 32 characters), and deploy the repository. The API stores each accepted inquiry in PostgreSQL before acknowledging it. The browser queue is only a retry aid for that visitor's device; it is not a substitute for the server database. For managed PostgreSQL providers that require TLS, set `PGSSLMODE=require` in the app service environment; keep it `disable` only for trusted local Docker networking. Generate separate strong values for `ADMIN_PASSWORD` and `SESSION_SECRET`. Do not commit secrets.

## Important product limits

This milestone collects advertiser inquiries and provides a password-protected admin review workflow. An admin can approve a request by attaching an HTTPS image URL; approved ads are written to `published_ads` and displayed on the board. Pending requests do not reserve or lock pixel inventory, and competing requests may target the same area; the database prevents overlapping published ads at approval time. The app does not accept payments, process refunds, or guarantee advertising sales. The current visual board is not a live availability map. A browser-stored pending inquiry can be lost if the visitor clears browser data or changes devices before a successful server acknowledgement; only the database-backed success response confirms durable receipt.

## Privacy

The inquiry endpoint stores the business name, contact name, email, website URL, optional message, selected coordinates, request status and timestamp. Add a formal privacy notice, retention policy, abuse controls and a verified contact channel before public promotion. Do not collect payment credentials in this application.
