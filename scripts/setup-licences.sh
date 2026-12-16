#!/usr/bin/env bash
# Licences, app updates, read-only lock, daily backups and the Recycle bin on the live project.
#   1. Database: supabase/migrations/20261216000000_recycle_bin.sql and 20261216010000_licences.sql
#      (adds columns/tables/functions, a private "backups" bucket and a nightly job; deletes no data.
#       Licensing stays OFF until you switch it on in Admin → Platform → Licences & updates.)
#   2. Deploys the Edge Functions: pay (licence payments), backup (nightly), farm-reminders
# Usage: bash scripts/setup-licences.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REF=tzslrrptbmhdlhxbfujq
CLI="npx --yes supabase@2.54.11"
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ] && [ -f "$HOME/.supabase/access-token" ]; then SUPABASE_ACCESS_TOKEN="$(cat "$HOME/.supabase/access-token")"; fi
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "✗ Sign in first with: npx supabase login"; exit 1; }
export SUPABASE_ACCESS_TOKEN

echo "→ 1/2  Updating the database…"
for f in 20261216000000_recycle_bin.sql 20261216010000_licences.sql; do
python3 - "$REF" "supabase/migrations/$f" <<'PY'
import json, os, sys, urllib.request
sql = open(sys.argv[2]).read()
req = urllib.request.Request(f'https://api.supabase.com/v1/projects/{sys.argv[1]}/database/query', data=json.dumps({'query': sql}).encode(),
    headers={'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'], 'Content-Type': 'application/json', 'User-Agent': 'nkukofie-setup'})
urllib.request.urlopen(req, timeout=120).read()
print('   ' + sys.argv[2].split('/')[-1] + ' done')
PY
done

echo "→ 2/2  Deploying functions…"
$CLI functions deploy pay --project-ref "$REF" --no-verify-jwt --use-api
$CLI functions deploy backup --project-ref "$REF" --no-verify-jwt --use-api
$CLI functions deploy farm-reminders --project-ref "$REF" --no-verify-jwt --use-api
echo "✓ Done. Next: Admin app → Platform → Licences & updates."
