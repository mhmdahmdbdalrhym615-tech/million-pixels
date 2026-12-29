# Million Pixels

A bilingual (English/Arabic) one-million-pixel advertising canvas with an interactive area selector and an advertiser inquiry workflow.

## Current milestone

- Responsive, mobile-friendly public landing page.
- Interactive 1,000 × 1,000 pixel board (40 × 40 selection grid; each cell represents 25 × 25 pixels).
- English / Arabic interface with RTL support.
- Advertiser inquiry form with server-side validation and explicit consent.
- Node.js HTTP server and PostgreSQL persistence for inquiries.
- No payment processing, no automatic reservation, and no claim that an inquiry guarantees placement.

## Run locally

Requirements: Node.js 20+ and PostgreSQL.

```bash
npm install
cp .env.example .env
# Edit DATABASE_URL in .env to point to your PostgreSQL database.
npm start
```

Open `http://localhost:3000`. The server creates the `advertiser_requests` table on startup. Without `DATABASE_URL`, the board can be previewed but request submission stays disabled.

## Deployment

The app listens on `PORT` and reads `DATABASE_URL`, which makes it suitable for Railway or another Node.js host with PostgreSQL. Provision a PostgreSQL database, attach its connection URL to the app service as `DATABASE_URL`, and deploy the repository. Do not commit secrets.

## Important product limits

This milestone collects inquiries only. It does not accept payments, authenticate an admin, allocate or lock pixel inventory, publish advertiser creatives, or guarantee availability. Those functions must be added and security-reviewed before operating a paid advertising marketplace. The current visual board is a selection interface, not a verified live inventory map.

## Privacy

The inquiry endpoint stores the business name, contact name, email, website URL, optional message, selected coordinates, request status and timestamp. Add a formal privacy notice, retention policy, abuse controls and a verified contact channel before public promotion. Do not collect payment credentials in this application.
