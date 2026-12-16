// What a person can edit on each kind of record, and how a record is named in the Recycle bin and history.
// Fields use the FormFields format (components/ui). Options that depend on farm data are functions of db.
import { ITEM_CATEGORIES, PRODUCT_CATEGORIES } from './stock';

const opt = (list, label = (x) => x.name) => (list || []).map((x) => ({ value: x.id, label: label(x) }));
const farms = (db) => opt(db.farms);
const flocks = (db) => opt(db.flocks, (f) => `${f.code}${f.status !== 'active' ? ' (closed)' : ''}`);
const items = (db) => opt(db.items);
const products = (db) => opt(db.products);
const people = (db) => opt(db.users);
const customers = (db) => opt(db.customers);
const suppliers = (db) => opt(db.suppliers);
const pens = (db) => (v) => opt(db.pens.filter((p) => !v.farmId || p.farmId === v.farmId));
const list = (...a) => a.map((x) => (typeof x === 'string' ? { value: x, label: x[0].toUpperCase() + x.slice(1) } : x));

const date = (name = 'date', label = 'Date', required = true) => ({ name, label, type: 'date', required });
const num = (name, label, extra = {}) => ({ name, label, type: 'number', step: 'any', min: 0, ...extra });
const text = (name, label, extra = {}) => ({ name, label, ...extra });
const note = (name = 'note', label = 'Note') => ({ name, label, type: 'textarea' });
const sel = (name, label, options, extra = {}) => ({ name, label, type: 'select', options, ...extra });

/** Collection → { label, fields(db) }. */
export const EDITABLE = {
  farms: { label: 'Farm', fields: () => [text('name', 'Name', { required: true }), text('short', 'Short name'), text('location', 'Location'), text('phone', 'Phone'), num('acres', 'Acres'), date('established', 'Established', false)] },
  pens: { label: 'Pen / house', fields: (db) => [sel('farmId', 'Farm', farms(db), { required: true }), text('name', 'Name', { required: true }), text('type', 'Type'), num('capacity', 'Capacity (birds)')] },
  flocks: {
    label: 'Flock',
    fields: (db) => [text('code', 'Flock code', { required: true }), sel('farmId', 'Farm', farms(db), { required: true }), sel('penId', 'Pen / house', pens(db)), text('breed', 'Breed'), date('hatchDate', 'Hatch date', false), date('placedAt', 'Date placed', false), num('opening', 'Birds placed'), num('costPerBird', 'Cost per bird (GH₵)'), text('source', 'Source / hatchery'), sel('status', 'Status', list('active', 'closed')), note('notes', 'Notes')],
  },
  feedLogs: { label: 'Feed record', fields: (db) => [date(), sel('flockId', 'Flock', flocks(db), { required: true }), sel('itemId', 'Feed', items(db)), num('kg', 'Feed (kg)', { required: true }), num('water', 'Water (litres)')] },
  eggLogs: { label: 'Egg record', fields: (db) => [date(), sel('flockId', 'Flock', flocks(db), { required: true }), num('jumbo', 'Jumbo'), num('large', 'Large'), num('medium', 'Medium'), num('small', 'Small'), num('cracked', 'Cracked / broken')] },
  weightLogs: { label: 'Weight record', fields: (db) => [date(), sel('flockId', 'Flock', flocks(db), { required: true }), num('sample', 'Birds weighed'), num('avgG', 'Average weight (g)', { required: true }), num('uniformity', 'Uniformity (%)')] },
  mortality: { label: 'Deaths record', fields: (db) => [date(), sel('flockId', 'Flock', flocks(db), { required: true }), num('dead', 'Dead'), num('culled', 'Culled'), text('cause', 'Cause')] },
  envLogs: { label: 'House conditions', fields: (db) => [date(), text('time', 'Time', { type: 'time' }), sel('farmId', 'Farm', farms(db)), sel('penId', 'Pen / house', pens(db)), num('temp', 'Temperature (°C)', { min: undefined }), num('humidity', 'Humidity (%)'), text('ammonia', 'Ammonia smell'), note()] },
  flockMoves: { label: 'Flock movement', fields: (db) => [date(), sel('flockId', 'Flock', flocks(db), { required: true }), num('qty', 'Birds', { required: true }), text('kind', 'Type'), note()] },
  vaccinations: {
    label: 'Vaccination',
    fields: (db) => [sel('flockId', 'Flock', flocks(db), { required: true }), text('name', 'Vaccine', { required: true }), text('method', 'Method'), date('dueDate', 'Due date'), sel('status', 'Status', list('due', 'done', 'skipped')), date('doneAt', 'Date given', false), text('batchNo', 'Batch no.'), sel('itemId', 'From stock', items(db)), num('qty', 'Quantity used'), note()],
  },
  treatments: {
    label: 'Treatment',
    fields: (db) => [date(), sel('flockId', 'Flock', flocks(db), { required: true }), text('drug', 'Drug / medicine', { required: true }), sel('itemId', 'From stock', items(db)), num('qty', 'Quantity used'), num('days', 'Days'), text('reason', 'Reason'), num('withdrawalDays', 'Withdrawal (days)'), date('withdrawalUntil', 'Withdrawal ends', false), text('vet', 'Vet')],
  },
  hatchBatches: {
    label: 'Hatch batch',
    fields: (db) => [text('code', 'Batch code'), sel('farmId', 'Farm', farms(db)), date('setDate', 'Date set'), num('eggsSet', 'Eggs set', { required: true }), text('source', 'Egg source'), num('costPerEgg', 'Cost per egg (GH₵)'), date('candleDate', 'Candling date', false), num('fertile', 'Fertile eggs'), date('hatchDate', 'Hatch date', false), num('hatched', 'Chicks hatched'), sel('status', 'Status', list('incubating', 'candled', 'closed'))],
  },
  items: { label: 'Stock item', fields: () => [text('name', 'Name', { required: true }), sel('category', 'Category', ITEM_CATEGORIES.map(({ value, label }) => ({ value, label }))), text('unit', 'Unit'), num('cost', 'Cost per unit (GH₵)'), num('reorder', 'Re-order level'), date('expiry', 'Expiry', false)] },
  stockMoves: { label: 'Stock movement', fields: (db) => [date(), sel('itemId', 'Item', items(db), { required: true }), sel('farmId', 'Farm', farms(db)), num('qty', 'Quantity', { min: undefined, required: true }), num('cost', 'Cost (GH₵)'), sel('supplierId', 'Bought from', suppliers(db)), text('ref', 'Reference'), note()] },
  suppliers: { label: 'Supplier', fields: () => [text('name', 'Name', { required: true }), text('phone', 'Phone'), text('supplies', 'Supplies'), text('location', 'Location')] },
  products: { label: 'Product', fields: () => [text('name', 'Name', { required: true }), sel('category', 'Category', PRODUCT_CATEGORIES.map(({ value, label }) => ({ value, label }))), text('unit', 'Unit'), num('price', 'Price (GH₵)', { required: true }), num('wholesalePrice', 'Wholesale price (GH₵)'), num('wholesaleMin', 'Wholesale from (qty)'), note('description', 'Description'), { name: 'onPortal', label: 'Show in the shop', type: 'checkbox' }, { name: 'active', label: 'For sale', type: 'checkbox' }] },
  productMoves: { label: 'Product stock change', fields: (db) => [date(), sel('productId', 'Product', products(db), { required: true }), sel('farmId', 'Farm', farms(db)), num('qty', 'Quantity', { min: undefined, required: true }), text('kind', 'Type'), note()] },
  customers: { label: 'Customer', fields: () => [text('name', 'Name', { required: true }), sel('type', 'Type', list('retail', 'trader', 'business')), text('phone', 'Phone'), text('email', 'Email'), text('location', 'Location'), note('notes', 'Notes')] },
  orders: { label: 'Order', fields: (db) => [sel('customerId', 'Customer', customers(db)), text('customerName', 'Customer name'), text('phone', 'Phone'), date('pickupDate', 'Pick-up date', false), num('discount', 'Discount (GH₵)'), sel('status', 'Status', list('pending', 'booked', 'ready', 'picked', 'cancelled')), note()] },
  payments: { label: 'Payment', fields: (db) => [sel('customerId', 'Customer', customers(db)), num('amount', 'Amount (GH₵)', { required: true }), text('method', 'Method'), text('account', 'Account / number'), text('ref', 'Reference'), note()] },
  expenses: { label: 'Expense', fields: (db) => [date(), sel('farmId', 'Farm', farms(db)), text('category', 'Category', { required: true }), num('amount', 'Amount (GH₵)', { required: true }), note('description', 'Description'), sel('supplierId', 'Paid to', suppliers(db)), sel('flockId', 'Flock', flocks(db))] },
  users: { label: 'Staff member', fields: () => [text('name', 'Name', { required: true }), text('phone', 'Phone'), text('position', 'Position'), num('salary', 'Monthly salary (GH₵)'), date('startDate', 'Start date', false), sel('status', 'Status', list('active', 'inactive'))] },
  tasks: { label: 'Task', fields: (db) => [text('title', 'Task', { required: true }), sel('farmId', 'Farm', farms(db)), sel('assigneeId', 'Assigned to', people(db)), text('time', 'Time', { type: 'time' }), text('category', 'Category'), sel('repeat', 'Repeat', list('daily', 'weekly', 'once')), { name: 'important', label: 'Important', type: 'checkbox' }, { name: 'active', label: 'Active', type: 'checkbox' }] },
  taskRuns: { label: 'Task done', fields: (db) => [date(), sel('doneBy', 'Done by', people(db)), note()] },
  attendance: { label: 'Attendance', fields: (db) => [date(), sel('userId', 'Staff', people(db), { required: true }), sel('farmId', 'Farm', farms(db)), text('in', 'Clock in', { type: 'time' }), text('out', 'Clock out', { type: 'time' })] },
  advances: { label: 'Salary advance', fields: (db) => [date(), sel('userId', 'Staff', people(db), { required: true }), num('amount', 'Amount (GH₵)', { required: true }), note()] },
  assets: { label: 'Equipment', fields: (db) => [text('name', 'Name', { required: true }), sel('farmId', 'Farm', farms(db)), text('category', 'Category'), date('purchaseDate', 'Bought on', false), num('cost', 'Cost (GH₵)'), text('serial', 'Serial no.'), date('nextService', 'Next service', false), sel('status', 'Status', list('working', 'needs repair'))] },
  maintenance: { label: 'Repair / service', fields: (db) => [date(), sel('farmId', 'Farm', farms(db)), sel('assetId', 'Equipment', opt(db.assets)), note('description', 'What was done'), num('cost', 'Cost (GH₵)'), text('vendor', 'Done by'), sel('status', 'Status', list('open', 'done'))] },
  vetCases: { label: 'AI vet question', fields: () => [note('text', 'Question')] },
  vaccineTemplates: { label: 'Vaccination schedule', fields: () => [text('name', 'Name', { required: true })] },
};

export const colLabel = (col) => EDITABLE[col]?.label || col;

/** Short human name for a record, e.g. "Egg record · FLK-01 · 12 Dec 2026". */
export function describe(col, r, db) {
  if (!r) return colLabel(col);
  const flock = r.flockId && db?.flocks?.find((f) => f.id === r.flockId)?.code;
  const name = r.name || r.title || r.code || r.ref || r.customerName || r.drug || r.description || r.category;
  const when = r.date || r.dueDate || r.setDate || r.month || (r.createdAt || r.at || '').slice(0, 10);
  const amount = r.amount != null ? `GH₵ ${r.amount}` : null;
  return [colLabel(col), name, flock, amount, when].filter(Boolean).join(' · ');
}

/** Fields for one record: the spec, or a best guess from its plain values. */
export function fieldsFor(col, rec, db) {
  if (EDITABLE[col]) return EDITABLE[col].fields(db);
  const skip = /^(id|createdAt|editedAt|editedBy|by|password|.*Id)$/;
  return Object.entries(rec || {})
    .filter(([k, v]) => !skip.test(k) && ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => ({ name: k, label: k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), type: typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'checkbox' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'date' : 'text' }));
}

/** Pretty value for the history view. */
export function showValue(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') return Array.isArray(v) ? `${v.length} item(s)` : '…';
  return String(v);
}

// ---------- Linked records: deleting a flock also bins its egg, feed, death records, vaccinations, tasks… ----------
const LINK_KEY = { farms: 'farmId', pens: 'penId', flocks: 'flockId', items: 'itemId', products: 'productId', customers: 'customerId', assets: 'assetId', orders: 'orderId', tasks: 'taskId', maintenance: 'maintenanceId' };
const NEVER = new Set(['walletTx', 'payruns', 'audit', 'notifications', 'smsLog', 'shopStock', 'users', 'trash', 'settings', 'vaccineTemplates']);

/** Every record that points at this one (and at those, a few levels down). */
export function linkedRecords(col, id, db) {
  const out = [];
  const seen = new Set([`${col}|${id}`]);
  const walk = (c, i, depth) => {
    const fk = LINK_KEY[c];
    if (!fk || depth > 3) return;
    for (const [k, list] of Object.entries(db)) {
      if (NEVER.has(k) || !Array.isArray(list)) continue;
      for (const r of list)
        if (r && r[fk] === i && !seen.has(`${k}|${r.id}`)) {
          seen.add(`${k}|${r.id}`);
          out.push({ col: k, id: r.id, rec: r });
          walk(k, r.id, depth + 1);
        }
    }
  };
  walk(col, id, 0);
  return out;
}

/** "120 egg records, 3 vaccinations" */
export function linkedSummary(list) {
  const n = {};
  list.forEach((x) => (n[x.col] = (n[x.col] || 0) + 1));
  return Object.entries(n).map(([c, k]) => `${k} ${colLabel(c).toLowerCase()}${k > 1 ? 's' : ''}`).join(', ');
}
