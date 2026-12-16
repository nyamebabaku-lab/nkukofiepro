// Single client-side data store. All reads/writes go through these actions,
// In the live apps, src/data/sync.js mirrors every change to Supabase; the demo stays in localStorage.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { buildSeed, buildEmpty } from './seed';
import { LIVE, storeKey } from '../config';
import { uid, nowISO } from '../lib/format';
import { describe, linkedRecords } from '../lib/editable';

export const DB_KEY = storeKey('nkukofie-db');
export const DB_VERSION = 1;

const PREFIX = {
  farms: 'frm', pens: 'pen', flocks: 'flk', feedLogs: 'fd', eggLogs: 'egg', weightLogs: 'wt', mortality: 'mt', envLogs: 'env',
  flockMoves: 'fmv', vaccinations: 'vac', treatments: 'trt', hatchBatches: 'htc', items: 'itm', stockMoves: 'smv', suppliers: 'sup',
  products: 'prd', productMoves: 'pmv', customers: 'cus', orders: 'ord', payments: 'pay', walletTx: 'wtx', expenses: 'exp',
  users: 'usr', tasks: 'tsk', taskRuns: 'trn', attendance: 'att', advances: 'adv', payruns: 'prn', assets: 'ast', maintenance: 'mnt',
  notifications: 'ntf', smsLog: 'sms', audit: 'aud', vaccineTemplates: 'vtp', vetCases: 'vet',
};

// localStorage that reports a full device instead of failing silently.
let warned = 0;
const safeStorage = {
  getItem: (k) => localStorage.getItem(k),
  removeItem: (k) => localStorage.removeItem(k),
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      if (Date.now() - warned > 30000) {
        warned = Date.now();
        window.dispatchEvent(new CustomEvent('nkukofie-storage-full', { detail: e.name }));
      }
    }
  },
};

const sessionUser = () => useSession.getState().userId;

// Licence ended (live apps): the farm can still look at everything but not change anything.
let readOnly = false;
export const setReadOnly = (v) => (readOnly = !!v);
const locked = () => {
  if (readOnly) window.dispatchEvent(new CustomEvent('nkukofie-readonly'));
  return readOnly;
};

export const useDB = create(
  persist(
    (set) => ({
      ...(LIVE ? buildEmpty() : buildSeed()),

      add: (col, obj) => {
        const rec = { id: uid(PREFIX[col] || 'id'), createdAt: nowISO(), ...obj };
        if (locked()) return rec; // not saved; returned so callers don't break
        set((s) => ({ [col]: [...s[col], rec] }));
        return rec;
      },
      addMany: (col, list) => {
        const recs = list.map((o) => ({ id: uid(PREFIX[col] || 'id'), createdAt: nowISO(), ...o }));
        if (locked()) return recs;
        set((s) => ({ [col]: [...s[col], ...recs] }));
        return recs;
      },
      update: (col, id, patch) =>
        !locked() &&
        set((s) => ({ [col]: s[col].map((r) => (r.id === id ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r)) })),
      /** Delete = move to the Recycle bin (restorable for 30 days) with its linked records, and note it in the history. */
      remove: (col, id) =>
        !locked() &&
        set((s) => {
          const rec = (s[col] || []).find((r) => r.id === id);
          if (!rec) return {};
          const at = nowISO();
          const by = sessionUser() || null;
          const group = `${col}|${id}`;
          const all = [{ col, id, rec }, ...linkedRecords(col, id, s)];
          const entries = all.map((x, i) => ({ key: `${x.col}|${x.id}`, col: x.col, id: x.id, rec: x.rec, at, by, group, root: i === 0 }));
          const keys = new Set(entries.map((e) => e.key));
          const out = { trash: [...entries, ...(s.trash || []).filter((t) => !keys.has(t.key))] };
          for (const c of new Set(all.map((x) => x.col))) {
            const ids = new Set(all.filter((x) => x.col === c).map((x) => x.id));
            out[c] = s[c].filter((r) => !ids.has(r.id));
          }
          const more = all.length > 1 ? ` (+${all.length - 1} linked record${all.length > 2 ? 's' : ''})` : '';
          out.audit = [{ id: uid('aud'), at, userId: by, action: 'Deleted', detail: describe(col, rec, s) + more, col, recId: id, before: rec }, ...s.audit].slice(0, 500);
          return out;
        }),
      /** Puts a deleted record (and the records deleted with it) back where they were. */
      restore: (key) =>
        !locked() &&
        set((s) => {
          const t = (s.trash || []).find((x) => x.key === key);
          if (!t) return {};
          const group = t.group || t.key;
          const back = s.trash.filter((x) => (x.group || x.key) === group);
          const out = { trash: s.trash.filter((x) => (x.group || x.key) !== group) };
          for (const c of new Set(back.map((x) => x.col))) {
            const recs = back.filter((x) => x.col === c);
            const ids = new Set(recs.map((x) => x.id));
            out[c] = [...(s[c] || []).filter((r) => !ids.has(r.id)), ...recs.map((x) => x.rec)];
          }
          const root = back.find((x) => x.root) || t;
          out.audit = [{ id: uid('aud'), at: nowISO(), userId: sessionUser() || null, action: 'Restored', detail: describe(root.col, root.rec, s) + (back.length > 1 ? ` (+${back.length - 1} linked)` : ''), col: root.col, recId: root.id }, ...s.audit].slice(0, 500);
          return out;
        }),
      /** Removes from the Recycle bin for good. */
      purge: (keys) =>
        set((s) => {
          const groups = new Set((s.trash || []).filter((x) => keys.includes(x.key)).map((x) => x.group || x.key));
          return { trash: (s.trash || []).filter((x) => !groups.has(x.group || x.key)) };
        }),
      /** An edit made by a person (not the app's own bookkeeping): saved with the old values in the history. */
      editRecord: (col, id, patch) =>
        !locked() &&
        set((s) => {
          const rec = (s[col] || []).find((r) => r.id === id);
          if (!rec) return {};
          const next = { ...rec, ...patch, editedAt: nowISO(), editedBy: sessionUser() || null };
          const changed = Object.keys(patch).filter((k) => JSON.stringify(rec[k]) !== JSON.stringify(patch[k]));
          if (!changed.length) return {};
          const before = Object.fromEntries(changed.map((k) => [k, rec[k] ?? null]));
          const after = Object.fromEntries(changed.map((k) => [k, patch[k] ?? null]));
          return {
            [col]: s[col].map((r) => (r.id === id ? next : r)),
            audit: [{ id: uid('aud'), at: next.editedAt, userId: next.editedBy, action: 'Edited', detail: describe(col, next, s), col, recId: id, before, after }, ...s.audit].slice(0, 500),
          };
        }),
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      /** Appends to the audit trail (newest first, capped so storage stays small). */
      log: (action, detail, extra = {}) =>
        set((s) => ({ audit: [{ id: uid('aud'), at: nowISO(), userId: sessionUser() || null, action, detail, ...extra }, ...s.audit].slice(0, 500) })),
      /** In-app notification. Target with toRoles: ['owner','manager'], toUserId, or toCustomerId. */
      notify: (n) => set((s) => ({ notifications: [{ id: uid('ntf'), at: nowISO(), read: false, ...n }, ...s.notifications].slice(0, 300) })),
      markRead: (ids) => set((s) => ({ notifications: s.notifications.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)) })),
      /** SMS: sent for real through mNotify in the live apps (src/lib/sms.js); simulated in the demo. */
      sms: (to, text) => {
        const id = uid('sms');
        set((s) => ({ smsLog: [{ id, at: nowISO(), to, text, status: LIVE ? 'sending' : 'sent' }, ...s.smsLog].slice(0, 300) }));
        if (LIVE && to)
          import('../lib/sms')
            .then((m) => m.sendSms(to, text))
            .then((r) => set((s) => ({ smsLog: s.smsLog.map((m) => (m.id === id ? { ...m, status: r.ok ? 'sent' : 'failed', error: r.error || undefined } : m)) })));
      },

      resetDemo: () => set({ ...(LIVE ? buildEmpty() : buildSeed()) }),
      importData: (data) => set({ ...(LIVE ? buildEmpty() : buildSeed()), ...data }),
      /** Live apps: replace everything with what was loaded for the signed-in business. */
      loadBusiness: (data) => set({ ...buildEmpty(), ...data }),
    }),
    {
      name: DB_KEY,
      version: DB_VERSION,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== 'function')),
    },
  ),
);

/** Who is signed in, chosen farm, and UI preferences (kept apart from farm data). */
export const useSession = create(
  persist(
    (set) => ({
      userId: null, // staff user id
      customerId: null, // customer portal login
      // Live apps: the signed-in account (from Supabase profiles).
      profile: null,
      viewBusinessId: null, // super admin looking at a business read-only
      farmId: 'all',
      dark: false,
      sidebarCollapsed: false,
      login: (userId) => set({ userId, customerId: null }),
      loginCustomer: (customerId) => set({ customerId, userId: null }),
      logout: () => set({ userId: null, customerId: null, farmId: 'all', profile: null, viewBusinessId: null }),
      setProfile: (profile) => set({ profile }),
      setFarm: (farmId) => set({ farmId }),
      toggleDark: () => set((s) => ({ dark: !s.dark })),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    { name: storeKey('nkukofie-session') },
  ),
);

/** Customer cart for the portal. */
export const useCart = create(
  persist(
    (set) => ({
      farmId: null,
      lines: [], // { productId, qty }
      setFarm: (farmId) => set({ farmId }),
      add: (productId, qty = 1) =>
        set((s) => {
          const ex = s.lines.find((l) => l.productId === productId);
          return { lines: ex ? s.lines.map((l) => (l.productId === productId ? { ...l, qty: l.qty + qty } : l)) : [...s.lines, { productId, qty }] };
        }),
      setQty: (productId, qty) => set((s) => ({ lines: qty <= 0 ? s.lines.filter((l) => l.productId !== productId) : s.lines.map((l) => (l.productId === productId ? { ...l, qty } : l)) })),
      clear: () => set({ lines: [] }),
    }),
    { name: storeKey('nkukofie-cart') },
  ),
);
