#!/usr/bin/env bash
# Recycle bin support on the live project:
#   1. Database: the daily disease-watch scan skips records that are in the Recycle bin
#      (supabase/migrations/20261216000000_recycle_bin.sql — only redefines one function; changes no data)
#   2. Deploys "farm-reminders" so SMS reminders skip records in the Recycle bin
# Usage: bash scripts/setup-recycle-bin.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REF=tzslrrptbmhdlhxbfujq
CLI="npx --yes supabase@2.54.11"
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ] && [ -f "$HOME/.supabase/access-token" ]; then SUPABASE_ACCESS_TOKEN="$(cat "$HOME/.supabase/access-token")"; fi
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "✗ Sign in first with: npx supabase login"; exit 1; }
export SUPABASE_ACCESS_TOKEN

echo "→ 1/2  Updating the database…"
python3 - "$REF" <<'PY'
import json, os, sys, urllib.request
sql = open('supabase/migrations/20261216000000_recycle_bin.sql').read()
req = urllib.request.Request(f'https://api.supabase.com/v1/projects/{sys.argv[1]}/database/query', data=json.dumps({'query': sql}).encode(),
    headers={'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'], 'Content-Type': 'application/json', 'User-Agent': 'nkukofie-setup'})
urllib.request.urlopen(req, timeout=120).read()
print('   done')
PY

echo "→ 2/2  Deploying the reminders function…"
$CLI functions deploy farm-reminders --project-ref "$REF" --use-api
echo "✓ Done."
