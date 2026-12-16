// Daily backup of every active farm: all its records as gzipped JSON in the private "backups" bucket
// (backups/<business_id>/<date>.json.gz). Older files than platform_settings.backup_keep_days are removed.
// Called by pg_cron at 01:30 with the cron secret. Owners download theirs in Settings → Data & logs.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function backupOne(bid: string, day: string, keep: number) {
  const rows: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('records').select('col,id,data,updated_at').eq('business_id', bid).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const body = await gzip(JSON.stringify({ business_id: bid, at: new Date().toISOString(), rows }));
  const { error } = await admin.storage.from('backups').upload(`${bid}/${day}.json.gz`, body, { contentType: 'application/gzip', upsert: true });
  if (error) throw error;
  const cutoff = new Date(Date.now() - keep * 86400000).toISOString().slice(0, 10);
  const { data: files } = await admin.storage.from('backups').list(bid, { limit: 1000 });
  const old = (files || []).filter((f) => f.name.slice(0, 10) < cutoff).map((f) => `${bid}/${f.name}`);
  if (old.length) await admin.storage.from('backups').remove(old);
  return rows.length;
}

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) return json({ ok: false, error: 'Not allowed' }, 401);
  const day = new Date().toISOString().slice(0, 10);
  const [{ data: set }, { data: list }] = await Promise.all([
    admin.from('platform_settings').select('backup_keep_days').eq('id', 1).maybeSingle(),
    admin.from('businesses').select('id').eq('status', 'active'),
  ]);
  const keep = Math.max(1, set?.backup_keep_days ?? 14);
  const out: Record<string, unknown> = {};
  for (const b of list || []) {
    try {
      out[b.id] = await backupOne(b.id, day, keep);
    } catch (e) {
      out[b.id] = `error: ${(e as Error).message}`;
    }
  }
  return json({ ok: true, day, out });
});
