# Wobble 🌈 (v2)

A playful anonymous community. Email + password accounts (no real names), random aliases,
moods, tags, meme cards, emoji reactions, reports, and an admin dashboard.
Stack: Node.js, Express, PostgreSQL.

## Run locally
You need Node 18+ and a PostgreSQL database.
```bash
npm install
export DATABASE_URL=postgres://user:pass@localhost/wobble
export ADMIN_EMAIL=you@example.com
npm start        # http://localhost:3000
```
Tables are created automatically on first start.
With no email provider configured, verification is OFF and verification/reset links are printed in the server log.

## Environment variables
| Name | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `ADMIN_EMAIL` | yes | The account with this email becomes admin (it must be verified) |
| `RESEND_API_KEY` | for real launch | Sends verification and reset emails through resend.com. Setting it turns verification ON |
| `MAIL_FROM` | with Resend | e.g. `Wobble <hello@yourdomain.com>` (domain must be verified in Resend) |
| `BASE_URL` | recommended | e.g. `https://wobble.example.com`, used in email links |
| `REQUIRE_VERIFY` | no | `true`/`false` to override the default |
| `HIDE_AFTER_REPORTS` | no | Reports before a post is auto-hidden (default 3) |
| `PGSSL` | no | `true` if your database needs SSL (external connections) |

## Becoming admin (important)
1. Set `ADMIN_EMAIL` to your email.
2. Sign up on the site with that email. With verification ON, you become admin after confirming the email link.
3. An **🛠 Admin** button appears at the top. Open it to:
   - review reported posts (keep, delete, mute or ban the author)
   - search users and mute / ban / restore them
   - set a site-wide announcement banner

If verification is OFF (no email provider yet), **register your admin account immediately** after the first deploy,
otherwise someone who knows your email could register it first.

## Deploy on Render
1. Create a **PostgreSQL** database on Render. Copy its **Internal Database URL**.
2. Create a **Web Service** from this repo (Docker). Add the environment variables above, with `DATABASE_URL` set to that internal URL.
3. Set the health check path to `/healthz`.
4. Free Render databases expire after a limited time. Use a paid database before real users arrive.

## Security notes
- Passwords are hashed with bcrypt and never stored in plain text.
- Sessions use random tokens in HttpOnly cookies; only a hash is stored in the database.
- Requests that change data need a custom header (blocks cross-site forgery).
- Login/signup/reset are rate-limited; login timing does not reveal whether an email exists.
- Banned users lose all sessions immediately; password reset logs out all devices.
- Users must confirm they are 16+. Emails are visible only to admins.

## Not built yet (Phase 2)
Chat rooms, message in a bottle, time capsules, masks, mood weather, daily prompts.
