// Edit / Delete buttons for any record. Delete moves it to the Recycle bin (restorable for 30 days);
// both are written to the history with the old values.
import { useMemo, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { IconButton, FormModal, confirmDialog, toast } from './ui';
import { useDB } from '../data/store';
import { LIVE } from '../config';
import { EDITABLE, colLabel, fieldsFor, linkedRecords, linkedSummary } from '../lib/editable';

/** Collections that are money ledgers or system logs: never edited by hand. */
export const LOCKED = new Set(['walletTx', 'payruns', 'audit', 'notifications', 'smsLog', 'shopStock']);

export function deleteRecord(col, id, { what } = {}) {
  const linked = linkedRecords(col, id, useDB.getState());
  const also = linked.length ? ` These linked records go with it: ${linkedSummary(linked)}.` : '';
  return confirmDialog(`Delete this ${(what || colLabel(col)).toLowerCase()}?`, `It goes to the Recycle bin and can be restored for 30 days.${also} Totals and stock are recalculated.`, { confirmLabel: 'Delete' }).then((ok) => {
    if (!ok) return false;
    useDB.getState().remove(col, id);
    toast.success('Moved to the Recycle bin', 'Restore it from Recycle bin if this was a mistake.');
    return true;
  });
}

/** Edit form for one record. fields: optional override of the standard fields. */
export function EditRecordModal({ col, id, open, onClose, fields: custom, title, onSaved }) {
  const db = useDB();
  const rec = (db[col] || []).find((r) => r.id === id);
  // Fields and starting values are taken once when the form opens, so live updates from other phones don't wipe typing.
  const { fields, initial } = useMemo(() => {
    if (!rec) return {};
    const fl = (custom || fieldsFor(col, rec, db)).map((f) => {
      // A select must always show the current value, even an unusual one.
      if (f.type !== 'select' || typeof f.options === 'function') return f;
      const v = rec[f.name];
      return v && !f.options.some((o) => o.value === v) ? { ...f, options: [{ value: v, label: String(v) }, ...f.options] } : f;
    });
    return { fields: fl, initial: Object.fromEntries(fl.map((f) => [f.name, rec[f.name] ?? (f.type === 'checkbox' ? false : '')])) };
  }, [open, id, !rec]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rec || !fields) return null;
  const save = (v) => {
    const patch = Object.fromEntries(fields.map((f) => [f.name, f.type === 'number' ? (v[f.name] === '' ? null : Number(v[f.name])) : v[f.name]]));
    useDB.getState().editRecord(col, id, patch);
    toast.success('Changes saved');
    onSaved?.(patch);
    onClose();
  };
  return <FormModal open={open} onClose={onClose} title={title || `Edit ${colLabel(col).toLowerCase()}`} subtitle="The old values are kept in the history" fields={fields} initial={initial} onSubmit={save} />;
}

/** Pencil + bin buttons. Pass rec (needs .id). Stops clicks reaching a clickable row or card. */
export default function RecordActions({ col, rec, fields, canEdit = true, canDelete = true, onDeleted, className = '' }) {
  const [open, setOpen] = useState(false);
  if (!rec?.id || LOCKED.has(col)) return null;
  // Live staff logins are removed under Accounts & approvals, not here.
  if (LIVE && col === 'users') canDelete = false;
  const stop = (fn) => (e) => {
    e.stopPropagation();
    e.preventDefault();
    fn();
  };
  const editable = canEdit && (EDITABLE[col] || fields);
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} onClick={(e) => e.stopPropagation()}>
      {editable && <IconButton icon={Pencil} label="Edit" onClick={stop(() => setOpen(true))} />}
      {canDelete && <IconButton icon={Trash2} label="Delete" className="hover:text-red-600" onClick={stop(() => deleteRecord(col, rec.id).then((ok) => ok && onDeleted?.()))} />}
      {open && <EditRecordModal col={col} id={rec.id} open={open} onClose={() => setOpen(false)} fields={fields} />}
    </span>
  );
}

/** DataTable column with the two buttons. */
export const actionsColumn = (col, opts = {}) => ({ key: '_actions', label: '', nosort: true, className: 'w-px whitespace-nowrap text-right', render: (r) => <RecordActions col={typeof col === 'function' ? col(r) : col} rec={r} {...opts} /> });
