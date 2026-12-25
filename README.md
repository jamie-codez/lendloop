# LendLoop

Borrow what you need. Lend what you don't. A neighbourhood tool-lending board built with
Next.js (App Router), Clerk, Convex, n8n and TypeScript.

## Run it locally

Needs Node 22+, Docker with Compose, and a free Clerk application. Convex is self-hosted, so no
Convex account is needed.

1. `./setup.sh` creates `.env`, starts every service and deploys the Convex functions.
2. Create a Clerk application at https://dashboard.clerk.com
3. Activate the Convex integration: https://dashboard.clerk.com/apps/setup/convex
   and copy the Frontend API URL.
4. Under Sessions, add these claims to the session token:
   `{ "email": "{{user.primary_email_address}}", "name": "{{user.full_name}}" }`
5. Get the keys: https://dashboard.clerk.com/last-active?path=api-keys
6. Fill in `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` and
   `CLERK_JWT_ISSUER_DOMAIN` (the Frontend API URL) in `.env`, then run `./setup.sh` again.
7. Sign up in the app, put your Clerk user ID in `ADMIN_CLERK_IDS`, and run `./setup.sh` once more.

| Service | URL |
|---|---|
| App | http://localhost:3005 (change with `WEB_PORT` in `.env`) |
| n8n editor | http://localhost:5678 |
| Convex dashboard | http://localhost:6791 (admin key is in `.env.local`) |
| Convex API and HTTP actions | http://127.0.0.1:3210 and :3211 |

Stop with `docker compose stop`. `docker compose down -v` also deletes the data.

Checks: `npm test`, `npm run typecheck`, `npm run build`.

The UI uses Tailwind CSS and shadcn/ui components.

## Architecture

```
Browser ── Next.js ── Convex (data, roles, rules)
                         │  signed POST /webhook/loan-event
                         ▼
                        n8n ── mock notification (container log)
                         │  daily: signed GET /overdue, signed POST /reminders
                         ▼
                      Convex HTTP actions
```

| Workflow | Trigger | What it does |
|---|---|---|
| `loan-notification` | Webhook | Verifies the signature, drops repeated events, notifies |
| `overdue-reminders` | Daily at 9 (n8n's timezone) | Fetches overdue loans, reminds, records each reminder |
| `error-handler` | Error trigger | Logs any failed run of the other two |

## Security decisions

- **Authorisation lives in Convex.** Every query and mutation checks the caller. Hidden buttons are
  a convenience only. Next.js middleware does not make access decisions.
- **No client can make itself admin.** Admins are listed in a server-side environment variable.
- **Identity comes from the verified token.** No function accepts a user's name, email or ID as
  proof of who they are.
- **Signed in both directions.** HMAC-SHA256 over timestamp, method, path and body; constant-time
  comparison; 5-minute window.
- **Replays and retries are harmless.** Notifications are deduplicated by event ID. A reminder is
  recorded at most once per loan per day.
- **Secrets** stay in environment variables. The exported workflow JSON contains none. Because the
  Code nodes read `$env`, the compose file allows env access in this single-purpose n8n instance.
- **Local only.** Every published port is bound to 127.0.0.1.

## Data minimisation

- The public page returns a tool's ID, name and category. No owner details.
- n8n receives only the recipient's email, tool name, dates, status and record IDs.
- Email addresses are masked in notification logs.
- Members see each other's names, never email addresses.

## Failure handling

- Convex retries a failed notification after 30s, 1m, 2m and 4m, then records it on the loan.
- n8n's HTTP requests retry three times; a failed run goes to `error-handler`.
- A reminder that is sent but not recorded would be sent again on the next run. That is
  deliberate: at-least-once rather than lost.

## What I would change for production

- Real email or Slack delivery, with alerting from `error-handler` to a person.
- n8n behind TLS with sign-in, external task runners, and the secret held in n8n credentials.
- Separate signing secrets per direction, with rotation.
- An outbox table and persistent deduplication instead of workflow static data.
- Pagination; the lists and the overdue query are capped at 200 rows.
- Time zones: dates are currently compared in UTC.
- Rate limits, audit log of admin actions, and end-to-end browser tests in CI.
