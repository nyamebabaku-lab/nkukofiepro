// Super admin: licences (trial / monthly / yearly / lifetime), revoke and restore farms, record cash/MoMo payments,
// custom prices, app updates pushed to every phone (optional forced), and each farm's daily backups.
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Save, Download, Rocket, ShieldOff, ShieldCheck, Wallet, CalendarCog, Tag, Archive } from 'lucide-react';
import { Card, CardHeader, Button, Field, Input, Select, Badge, DataTable, Modal, toast, confirmDialog } from '../../components/ui';
import { supabase } from '../../data/supabase';
import { setBusinessStatus } from '../../lib/accounts';
import { PLANS, licenceState, priceOf } from '../../lib/control';
import { fmtDate, fmtDateTime } from '../../lib/format';

const STATE = { ok: ['Active', 'green'], due: ['Ending soon', 'gold'], grace: ['Grace days', 'red'], locked: ['Read-only', 'red'] };
const addTime = (from, plan) => {
  const d = new Date(`${from}T00:00:00Z`);
  if (plan === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};

export default function LicenceAdmin({ businesses, onChanged }) {
  const [s, setS] = useState(null);
  const [latest, setLatest] = useState(null);
  const [act, setAct] = useState(null); // { kind: 'pay'|'set'|'prices'|'backups', b }
  const load = useCallback(async () => {
    const { data } = await supabase.from('platform_settings').select('*').eq('id', 1).maybeSingle();
    setS(data);
  }, []);
  useEffect(() => {
    load();
    fetch('https://api.github.com/repos/nyamebabaku-lab/nkukofiepro/releases/latest')
      .then((r) => r.json())
      .then((r) => setLatest(Number(String(r.tag_name || '').split('.').pop()) || null))
      .catch(() => {});
  }, [load]);
  if (!s) return <Card className="p-6 text-sm text-slate-500">Loading…</Card>;
  if (!('licence_on' in s)) return <Card className="p-6 text-sm">Licences are not set up on the server yet. Run <code>bash scripts/setup-licences.sh</code> once.</Card>;
  const set = (k, v) => setS({ ...s, [k]: v });
  const save = async (patch) => {
    const body = patch || { licence_on: !!s.licence_on, price_monthly: +s.price_monthly, price_yearly: +s.price_yearly, price_lifetime: +s.price_lifetime, trial_days: +s.trial_days, grace_days: +s.grace_days, backup_keep_days: +s.backup_keep_days, app_notes: s.app_notes || '' };
    const { error } = await supabase.rpc('set_licence_settings', { s: body });
    if (error) return toast.error('Not saved', error.message);
    toast.success('Saved');
    return load();
  };
  const publish = async (force) => {
    if (!latest) return toast.error('Latest build unknown', 'Check the internet and try again.');
    if (force && !(await confirmDialog(`Require version ${latest}?`, 'Phones on an older version cannot be used until they install it. They download it with one tap.', { confirmLabel: 'Require update', danger: false }))) return null;
    return save({ app_version_code: latest, app_notes: s.app_notes || '', ...(force ? { app_min_code: latest } : {}) });
  };
  const revoke = async (b, on) => {
    if (!on && !(await confirmDialog(`Revoke ${b.name}'s licence?`, 'Everyone in this farm is blocked from the apps until you restore it. No data is deleted.', { confirmLabel: 'Revoke' }))) return;
    try {
      await setBusinessStatus(b.id, on ? 'active' : 'suspended', on ? null : 'Licence revoked');
      toast.success(on ? `${b.name} restored` : `${b.name} revoked`);
      onChanged?.();
    } catch (e) {
      toast.error('Not changed', e.message);
    }
  };
  const farms = businesses.filter((b) => b.status !== 'pending' && b.status !== 'deactivated');

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Licences" subtitle="Prices, free trial and what happens when a licence ends" icon={KeyRound} action={<Button size="sm" icon={Save} onClick={() => save()}>Save</Button>} />
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            <Field label="Licensing" className="sm:col-span-3"><label className="flex items-center gap-2 pt-1 text-sm"><input type="checkbox" className="h-5 w-5 accent-brand-600" checked={!!s.licence_on} onChange={(e) => set('licence_on', e.target.checked)} /> Switched on — farms need a valid licence (off = everyone works freely)</label></Field>
            <Field label="Monthly (GH₵)"><Input inputMode="decimal" value={s.price_monthly} onChange={(e) => set('price_monthly', e.target.value)} /></Field>
            <Field label="Yearly (GH₵)"><Input inputMode="decimal" value={s.price_yearly} onChange={(e) => set('price_yearly', e.target.value)} /></Field>
            <Field label="Lifetime (GH₵)"><Input inputMode="decimal" value={s.price_lifetime} onChange={(e) => set('price_lifetime', e.target.value)} /></Field>
            <Field label="Free trial (days)" hint="For new farms"><Input inputMode="numeric" value={s.trial_days} onChange={(e) => set('trial_days', e.target.value)} /></Field>
            <Field label="Grace days" hint="Then read-only"><Input inputMode="numeric" value={s.grace_days} onChange={(e) => set('grace_days', e.target.value)} /></Field>
            <Field label="Keep backups (days)" hint="Daily at 01:30"><Input inputMode="numeric" value={s.backup_keep_days} onChange={(e) => set('backup_keep_days', e.target.value)} /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="App updates" subtitle="New versions reach every phone by themselves. Here you can make one compulsory." icon={Rocket} />
          <div className="space-y-4 p-5 text-sm">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-cream-100 p-3 dark:bg-white/5"><p className="text-xs text-slate-500">Newest build</p><p className="text-lg font-extrabold">{latest ? `2.0.${latest}` : '…'}</p></div>
              <div className="rounded-xl bg-cream-100 p-3 dark:bg-white/5"><p className="text-xs text-slate-500">Sent by hand</p><p className="text-lg font-extrabold">{s.app_version_code ? `2.0.${s.app_version_code}` : '—'}</p></div>
              <div className="rounded-xl bg-cream-100 p-3 dark:bg-white/5"><p className="text-xs text-slate-500">Required from</p><p className="text-lg font-extrabold">{s.app_min_code ? `2.0.${s.app_min_code}` : '—'}</p></div>
            </div>
            <Field label="What's new (shown on phones)"><Input value={s.app_notes || ''} onChange={(e) => set('app_notes', e.target.value)} placeholder="e.g. Recycle bin, licence renewals and faster sync" /></Field>
            <div className="flex flex-wrap gap-2">
              <Button icon={Rocket} disabled={!latest || latest === s.app_version_code} onClick={() => publish(false)}>Send update {latest ? `2.0.${latest}` : ''}</Button>
              <Button variant="secondary" disabled={!latest} onClick={() => publish(true)}>Send & require it</Button>
              {s.app_min_code > 0 && <Button variant="ghost" onClick={() => save({ app_min_code: 0 })}>Stop requiring</Button>}
            </div>
            <p className="text-xs text-slate-500">Phones on 2.0.25 or newer get updates automatically. Phones on 2.0.21–2.0.24 need you to press Send update once. Phones on 2.0.20 or older need the new APK installed by hand once.</p>
          </div>
        </Card>
      </div>

      <DataTable
        rows={farms}
        searchText={(b) => `${b.name} ${b.location} ${b.farm_code}`}
        toolbar={<span className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4" /> Farm licences</span>}
        columns={[
          { key: 'name', label: 'Farm', render: (b) => <div><p className="font-semibold">{b.name}</p><p className="text-xs text-slate-500">{b.location} · {b.farm_code}</p></div> },
          { key: 'plan', label: 'Plan', render: (b) => <div><p>{PLANS[b.plan]?.label || b.plan}</p>{b.custom_prices && <p className="text-xs text-gold-700">custom prices</p>}</div> },
          { key: 'until', label: 'Until', sort: (b) => (b.plan === 'lifetime' ? '9999' : b.licence_until || ''), render: (b) => (b.plan === 'lifetime' ? 'Forever' : fmtDate(b.licence_until)) },
          {
            key: 'st', label: 'Status', sort: (b) => licenceState(b, { ...s, licence_on: true }).state,
            render: (b) => {
              if (b.status === 'suspended') return <Badge tone="red">Revoked</Badge>;
              const st = licenceState(b, { ...s, licence_on: true });
              return <Badge tone={STATE[st.state][1]}>{STATE[st.state][0]}{st.state !== 'ok' || st.days == null ? '' : ` · ${st.days}d`}</Badge>;
            },
          },
          {
            key: 'act', label: '', nosort: true, className: 'w-px whitespace-nowrap',
            render: (b) => (
              <span className="inline-flex flex-wrap gap-1">
                <Button size="sm" icon={Wallet} onClick={() => setAct({ kind: 'pay', b })}>Payment</Button>
                <Button size="sm" variant="ghost" icon={CalendarCog} onClick={() => setAct({ kind: 'set', b })}>Set</Button>
                <Button size="sm" variant="ghost" icon={Tag} onClick={() => setAct({ kind: 'prices', b })}>Prices</Button>
                <Button size="sm" variant="ghost" icon={Archive} onClick={() => setAct({ kind: 'backups', b })}>Backups</Button>
                {b.status === 'suspended' ? <Button size="sm" variant="secondary" icon={ShieldCheck} onClick={() => revoke(b, true)}>Restore</Button> : <Button size="sm" variant="soft-red" icon={ShieldOff} onClick={() => revoke(b, false)}>Revoke</Button>}
              </span>
            ),
          },
        ]}
      />
      {act?.kind === 'pay' && <PayModal b={act.b} s={s} onClose={() => setAct(null)} onDone={onChanged} />}
      {act?.kind === 'set' && <SetModal b={act.b} onClose={() => setAct(null)} onDone={onChanged} />}
      {act?.kind === 'prices' && <PricesModal b={act.b} s={s} onClose={() => setAct(null)} onDone={onChanged} />}
      {act?.kind === 'backups' && <BackupsModal b={act.b} onClose={() => setAct(null)} />}
    </div>
  );
}

function PayModal({ b, s, onClose, onDone }) {
  const [plan, setPlan] = useState(b.plan === 'trial' || b.plan === 'lifetime' ? 'monthly' : b.plan);
  const [amount, setAmount] = useState(priceOf(b, s, plan));
  const [method, setMethod] = useState('MoMo');
  const [note, setNote] = useState('');
  const from = b.licence_until && b.licence_until > new Date().toISOString().slice(0, 10) ? b.licence_until : new Date().toISOString().slice(0, 10);
  const save = async () => {
    const { error } = await supabase.rpc('admin_set_licence', { bid: b.id, p: plan, until: null, amt: +amount || 0, meth: method, note, mode: 'pay' });
    if (error) return toast.error('Not saved', error.message);
    toast.success('Payment recorded', `${b.name}: ${PLANS[plan].label}`);
    onDone?.();
    return onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Record payment · ${b.name}`} subtitle="Cash or MoMo paid to you directly" footer={<Button icon={Save} onClick={save}>Save payment</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan"><Select value={plan} onChange={(e) => { setPlan(e.target.value); setAmount(priceOf(b, s, e.target.value)); }} options={['monthly', 'yearly', 'lifetime'].map((p) => ({ value: p, label: PLANS[p].label }))} /></Field>
        <Field label="Amount (GH₵)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Paid by"><Select value={method} onChange={(e) => setMethod(e.target.value)} options={['MoMo', 'Cash', 'Bank', 'Other']} /></Field>
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. MoMo ref 12345" /></Field>
        <p className="text-sm text-slate-600 sm:col-span-2 dark:text-slate-300">New end date: <b>{plan === 'lifetime' ? 'never ends' : fmtDate(addTime(from, plan))}</b></p>
      </div>
    </Modal>
  );
}

function SetModal({ b, onClose, onDone }) {
  const [plan, setPlan] = useState(b.plan);
  const [until, setUntil] = useState(b.licence_until || new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const save = async () => {
    const { error } = await supabase.rpc('admin_set_licence', { bid: b.id, p: plan, until, amt: 0, meth: '', note, mode: 'set' });
    if (error) return toast.error('Not saved', error.message);
    toast.success('Licence changed');
    onDone?.();
    return onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Set licence · ${b.name}`} subtitle="Change the plan or end date without a payment (gift, correction, longer trial)" footer={<Button icon={Save} onClick={save}>Save</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan"><Select value={plan} onChange={(e) => setPlan(e.target.value)} options={Object.entries(PLANS).map(([value, p]) => ({ value, label: p.label }))} /></Field>
        {plan !== 'lifetime' && <Field label="Valid until"><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>}
        <Field label="Note" className="sm:col-span-2"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function PricesModal({ b, s, onClose, onDone }) {
  const [p, setP] = useState({ monthly: b.custom_prices?.monthly ?? '', yearly: b.custom_prices?.yearly ?? '', lifetime: b.custom_prices?.lifetime ?? '' });
  const save = async () => {
    const prices = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, +v]));
    const { error } = await supabase.rpc('admin_set_prices', { bid: b.id, prices });
    if (error) return toast.error('Not saved', error.message);
    toast.success('Prices saved');
    onDone?.();
    return onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Prices for ${b.name}`} subtitle="Leave empty to use the standard price" footer={<Button icon={Save} onClick={save}>Save</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        {['monthly', 'yearly', 'lifetime'].map((k) => <Field key={k} label={`${PLANS[k].label} (GH₵)`}><Input inputMode="decimal" value={p[k]} placeholder={String(s[`price_${k}`])} onChange={(e) => setP({ ...p, [k]: e.target.value })} /></Field>)}
      </div>
    </Modal>
  );
}

export function BackupsModal({ b, onClose }) {
  const [files, setFiles] = useState(null);
  useEffect(() => {
    supabase.storage.from('backups').list(b.id, { limit: 100, sortBy: { column: 'name', order: 'desc' } }).then(({ data }) => setFiles(data || []));
  }, [b.id]);
  const get = async (f) => {
    const { data, error } = await supabase.storage.from('backups').createSignedUrl(`${b.id}/${f.name}`, 300, { download: `${b.name}-${f.name}` });
    if (error) return toast.error('Not available', error.message);
    window.open(data.signedUrl, '_blank', 'noopener');
    return null;
  };
  return (
    <Modal open onClose={onClose} title={`Backups · ${b.name}`} subtitle="Made every night; download one to keep a copy">
      {!files ? <p className="text-sm text-slate-500">Loading…</p> : !files.length ? <p className="text-sm text-slate-500">No backups yet. The first one is made tonight at 01:30.</p> : (
        <div className="space-y-1">
          {files.map((f) => (
            <div key={f.name} className="flex items-center justify-between rounded-xl px-2 py-1.5 text-sm hover:bg-cream-100 dark:hover:bg-white/5">
              <span>{fmtDate(f.name.slice(0, 10))} <span className="text-xs text-slate-500">· {Math.max(1, Math.round((f.metadata?.size || 0) / 1024))} KB · {fmtDateTime(f.created_at)}</span></span>
              <Button size="sm" variant="ghost" icon={Download} onClick={() => get(f)}>Download</Button>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Files are .json.gz — open with any unzip tool, or keep them safe for a restore.</p>
    </Modal>
  );
}
