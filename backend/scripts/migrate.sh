#!/usr/bin/env bash
# Applique les migrations dans l'ordre sur une base VIDE (non idempotent : à relancer après `supabase db reset`).
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL requis, ex: postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
cd "$(dirname "$0")/.."
for f in migrations/*.sql; do
  echo "→ $f"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$DATABASE_URL" -q -c "NOTIFY pgrst, 'reload schema';"   # PostgREST relit le schéma
echo "Migrations appliquées."
