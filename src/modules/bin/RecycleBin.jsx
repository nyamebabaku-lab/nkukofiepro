// Recycle bin (everyone): deleted records stay here for 30 days and can be put back.
// History (owner): every edit, delete and restore, with who did it and the old values.
import { useMemo, useState } from 'react';
import { Trash2, RotateCcw, History, XCircle } from 'lucide-react';
import { PageHeader, Card, Button, Badge, DataTable, EmptyState, Tabs, confirmDialog, toast } from '../../components/ui';
import { useDB } from '../../data/store';
import { useCurrentUser } from '../../data/selectors';
import { describe, colLabel, fieldsFor, showValue, linkedSummary } from '../../lib/editable';
import { fmtDateTime } from '../../lib/format';

export const KEEP_DAYS = 30;
const daysLeft = (at) => Math.max(0, KEEP_DAYS - Math.floor((Date.now() - new Date(at).getTime()) / 86400000));

export default function RecycleBin() {
  const db = useDB();
  const user = useCurrentUser();
  const isOwner = user?.role === 'owner';
  const [tab, setTab] = useState('bin');
  const who = (id) => db.users.find((u) => u.id === id)?.name || '—';
  const all = db.trash || [];
  // One row per delete: the item itself, with the records that went with it counted.
  const trash = all.filter((t) => t.root !== false).map((t) => ({ ...t, linked: all.filter((x) => x.group === t.group && x.key !== t.key) }));

  const restore = (t) => {
    db.restore(t.key);
    toast.success('Restored', describe(t.col, t.rec, db));
  };
  const forever = async (keys) => {
    if (!(await confirmDialog(keys.length > 1 ? `Delete ${keys.length} items for good?` : 'Delete for good?', 'This cannot be undone.', { confirmLabel: 'Delete for good' }))) return;
    db.purge(keys);
    toast.success('Deleted for good');
  };

  const history = useMemo(() => db.audit.filter((a) => ['Edited', 'Deleted', 'Restored'].includes(a.action)), [db.audit]);

  return (
    <div>
      <PageHeader title="Recycle bin & history" subtitle={`Deleted items can be restored for ${KEEP_DAYS} days`} />
      {isOwner && <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[{ value: 'bin', label: `Recycle bin (${trash.length})` }, { value: 'history', label: 'Change history' }]} />}

      {tab === 'bin' && (
        <>
          {!trash.length ? (
            <Card className="p-6"><EmptyState icon={Trash2} title="The Recycle bin is empty" text="Anything you delete comes here first, so it can be put back." /></Card>
          ) : (
            <DataTable
              rows={trash}
              searchText={(t) => `${colLabel(t.col)} ${describe(t.col, t.rec, db)}`}
              toolbar={isOwner && <Button size="sm" variant="ghost" icon={XCircle} onClick={() => forever(trash.map((t) => t.key))}>Empty the bin</Button>}
              columns={[
                { key: 'what', label: 'Item', render: (t) => <div><p className="font-semibold">{colLabel(t.col)}</p><p className="text-xs text-slate-500">{describe(t.col, t.rec, db).split(' · ').slice(1).join(' · ')}</p>{t.linked.length > 0 && <p className="text-xs text-slate-500">with {linkedSummary(t.linked)}</p>}</div> },
                { key: 'at', label: 'Deleted', render: (t) => <div><p>{fmtDateTime(t.at)}</p><p className="text-xs text-slate-500">by {who(t.by)}</p></div> },
                { key: 'left', label: 'Kept', render: (t) => <Badge tone={daysLeft(t.at) < 5 ? 'red' : 'slate'}>{daysLeft(t.at)} days left</Badge>, hideOnMobile: true },
                {
                  key: 'act', label: '', nosort: true, className: 'w-px whitespace-nowrap text-right',
                  render: (t) => (
                    <span className="inline-flex gap-1">
                      <Button size="sm" icon={RotateCcw} onClick={() => restore(t)}>Restore</Button>
                      {user?.role !== 'worker' && <Button size="sm" variant="ghost" onClick={() => forever([t.key])}>Delete for good</Button>}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </>
      )}

      {tab === 'history' && isOwner && (
        <DataTable
          rows={history}
          searchText={(a) => `${a.detail} ${who(a.userId)} ${a.action}`}
          toolbar={<span className="flex items-center gap-2 text-sm font-semibold"><History className="h-4 w-4" /> Edits, deletes and restores</span>}
          empty={<EmptyState icon={History} title="No changes yet" text="When someone edits or deletes a record, it shows here with the old values." />}
          columns={[
            { key: 'at', label: 'When', render: (a) => fmtDateTime(a.at) },
            { key: 'who', label: 'Who', render: (a) => who(a.userId) },
            { key: 'action', label: 'Change', render: (a) => <Badge tone={a.action === 'Deleted' ? 'red' : a.action === 'Restored' ? 'green' : 'gold'}>{a.action}</Badge> },
            { key: 'detail', label: 'Record', className: 'whitespace-normal min-w-[180px]' },
            { key: 'diff', label: 'What changed', className: 'whitespace-normal min-w-[220px]', render: (a) => <Changes a={a} db={db} /> },
          ]}
        />
      )}
    </div>
  );
}

function Changes({ a, db }) {
  if (a.action !== 'Edited' || !a.before) return <span className="text-slate-400">—</span>;
  const labels = Object.fromEntries(fieldsFor(a.col, a.before, db).map((f) => [f.name, f.label]));
  const name = (k, v) => {
    if (typeof v !== 'string' || !/Id$/.test(k)) return showValue(v);
    const list = { flockId: db.flocks, farmId: db.farms, itemId: db.items, productId: db.products, customerId: db.customers, supplierId: db.suppliers, userId: db.users, assigneeId: db.users, doneBy: db.users, penId: db.pens, assetId: db.assets }[k];
    const r = list?.find((x) => x.id === v);
    return r ? r.code || r.name : v;
  };
  return (
    <ul className="space-y-0.5 text-xs">
      {Object.keys(a.after || {}).map((k) => (
        <li key={k}><b>{labels[k] || k}:</b> <span className="text-red-600 line-through dark:text-red-400">{name(k, a.before[k])}</span> → <span className="text-brand-700 dark:text-brand-300">{name(k, a.after[k])}</span></li>
      ))}
    </ul>
  );
}
