#!/usr/bin/env bash
# Get back into the Nkukɔ Fie Pro Admin app (super admin).
#   - shows who the super admin is now
#   - sets a NEW password for the phone number you choose (creates the login if it doesn't exist)
#   - makes that account the super admin (optionally removes super admin from the old account)
# Nothing is deleted. The password is typed here only, never saved or shown.
# Usage: bash scripts/reclaim-admin.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REF=tzslrrptbmhdlhxbfujq
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ] && [ -f "$HOME/.supabase/access-token" ]; then SUPABASE_ACCESS_TOKEN="$(cat "$HOME/.supabase/access-token")"; fi
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || { echo "✗ Sign in first with: npx supabase login"; exit 1; }
export SUPABASE_ACCESS_TOKEN REF

python3 - <<'PY'
import getpass, json, os, re, sys, urllib.request, urllib.error
REF, TOK = os.environ['REF'], os.environ['SUPABASE_ACCESS_TOKEN']
def call(url, method='GET', body=None, headers=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Content-Type': 'application/json', 'User-Agent': 'nkukofie-setup', **(headers or {})})
    try: return json.loads(urllib.request.urlopen(req, timeout=60).read() or 'null')
    except urllib.error.HTTPError as e: sys.exit(f'✗ {e.code}: {e.read().decode()[:300]}')
mgmt = {'Authorization': 'Bearer ' + TOK}
def sql(q): return call(f'https://api.supabase.com/v1/projects/{REF}/database/query', 'POST', {'query': q}, mgmt)
def lit(s): return "'" + str(s).replace("'", "''") + "'"

cur = sql("select p.full_name, p.phone, p.status, u.email from profiles p left join auth.users u on u.id = p.user_id where p.role = 'super_admin'")
print('\nSuper admin now:' if cur else '\nThere is no super admin yet.')
for r in cur: print(f"  • {r['full_name']}  {r['phone']}  ({r['status']})")

raw = input('\nPhone number to sign in to the Admin app with (e.g. 0244123456): ').strip()
d = re.sub(r'\D', '', raw)
if d.startswith('233'): d = '0' + d[3:]
if len(d) == 9: d = '0' + d
if not re.fullmatch(r'0\d{9}', d): sys.exit('✗ That is not a Ghana phone number.')
email = f'233{d[1:]}@phone.nkukofie.app'
name = input('Your full name: ').strip() or 'Super admin'

prof = sql(f"select p.role, p.business_id, b.name as farm from profiles p join auth.users u on u.id = p.user_id left join businesses b on b.id = p.business_id where u.email = {lit(email)}")
if prof and prof[0]['role'] != 'super_admin':
    sys.exit(f"✗ {d} is already a {prof[0]['role']} account{(' at ' + prof[0]['farm']) if prof[0]['farm'] else ''}. "
             "Making it super admin would take it away from that farm. Run again with a different phone number.")

while True:
    pw = getpass.getpass('New password (at least 8 characters, not shown): ')
    if len(pw) < 8: print('  Too short.'); continue
    if getpass.getpass('Type it again: ') != pw: print('  They do not match.'); continue
    break

keys = call(f'https://api.supabase.com/v1/projects/{REF}/api-keys?reveal=true', headers=mgmt)
srv = next((k['api_key'] for k in keys if k.get('name') == 'service_role'), None) or sys.exit('✗ Could not read the service key.')
auth = {'apikey': srv, 'Authorization': 'Bearer ' + srv}
base = f'https://{REF}.supabase.co/auth/v1/admin/users'
uid = (sql(f"select id from auth.users where email = {lit(email)}") or [{}])[0].get('id')
if uid:
    call(f'{base}/{uid}', 'PUT', {'password': pw, 'email_confirm': True, 'ban_duration': 'none'}, auth)
    print('✓ Password changed for', d)
else:
    uid = call(base, 'POST', {'email': email, 'password': pw, 'email_confirm': True}, auth)['id']
    print('✓ Login created for', d)

others = [r for r in cur if r['email'] != email]
drop = others and input(f"Remove super admin from the old account{'s' if len(others) > 1 else ''} ({', '.join(r['phone'] for r in others)})? [y/N] ").strip().lower() == 'y'
sql(f"""
insert into profiles (user_id, full_name, phone, role, status, decided_at)
values ({lit(uid)}, {lit(name)}, {lit(d)}, 'super_admin', 'active', now())
on conflict (user_id) do update set role = 'super_admin', status = 'active', business_id = null, full_name = excluded.full_name;
{f"update profiles set role = 'customer', status = 'deactivated', note = 'super admin moved to {d}' where role = 'super_admin' and user_id <> {lit(uid)};" if drop else ''}
""")
print(f'✓ {d} is the super admin.' + (' Old super admin switched off.' if drop else ''))
print('\nOpen the Admin app → sign in with that phone number and the new password.')
PY
