#!/bin/sh
# Starts the whole stack and pushes config and functions to the local Convex backend.
# Safe to run again after editing .env.
set -eu
cd "$(dirname "$0")"

# Build with Docker's default builder, even if another was selected with `buildx use`.
export BUILDX_BUILDER="${BUILDX_BUILDER:-default}"

value() { grep -s "^$1=" .env | tail -1 | cut -d= -f2- || true; }

umask 077
[ -f .env ] || cp .env.example .env
if [ -z "$(value WEBHOOK_SECRET)" ]; then
  grep -v '^WEBHOOK_SECRET=' .env > .env.tmp || true
  echo "WEBHOOK_SECRET=$(openssl rand -hex 32)" >> .env.tmp
  mv .env.tmp .env
fi

[ -d node_modules ] || npm ci --no-fund
docker compose up -d --wait backend dashboard

if ! grep -qs '^CONVEX_SELF_HOSTED_ADMIN_KEY=.' .env.local; then
  key=$(docker compose exec -T backend ./generate_admin_key.sh | tail -1 | tr -d '\r')
  {
    echo "CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210"
    echo "CONVEX_SELF_HOSTED_ADMIN_KEY='$key'"
    echo "NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:3210"
  } > .env.local
fi

issuer=$(value CLERK_JWT_ISSUER_DOMAIN)
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
{
  echo "CLERK_JWT_ISSUER_DOMAIN=${issuer:-https://example.clerk.accounts.dev}"
  echo "N8N_WEBHOOK_URL=http://n8n:5678/webhook/loan-event"
  echo "WEBHOOK_SECRET=$(value WEBHOOK_SECRET)"
  admins=$(value ADMIN_CLERK_IDS)
  [ -z "$admins" ] || echo "ADMIN_CLERK_IDS=$admins"
} > "$tmp"
npx convex env set --force --from-file "$tmp" > /dev/null
npx convex deploy -y

docker compose up -d --build

echo
echo "App:               http://localhost:$(value WEB_PORT | grep . || echo 3005)"
echo "n8n:               http://localhost:5678"
echo "Convex dashboard:  http://localhost:6791   (log in with the admin key in .env.local)"
