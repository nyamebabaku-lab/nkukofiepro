// Licence and update notices at the top of every page of the farm/admin apps, plus the
// full-screen "Update required" when the super admin forces a new version.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Lock, Download, Loader2, RefreshCw } from 'lucide-react';
import { useControl, licenceState, updateState, installUpdate, startControl, PLANS } from '../lib/control';
import { useLive } from '../modules/live/useLive';
import { setReadOnly } from '../data/store';
import { toast } from './ui';
import { fmtDate } from '../lib/format';
import { LIVE } from '../config';
import { isNative } from '../data/native';

// The public demo shows a farm on its free trial with sample prices (nothing is charged).
const DEMO_SETTINGS = { licence_on: true, trial_days: 30, grace_days: 7, price_monthly: 150, price_yearly: 1500, price_lifetime: 4500 };
const demoBusiness = () => ({ id: 'demo', plan: 'trial', licence_until: new Date(Date.now() + 23 * 86400000).toISOString().slice(0, 10) });

export function useLicence() {
  const live = useControl((s) => s.settings);
  const liveBiz = useLive((s) => s.profile?.business);
  const settings = LIVE ? live : DEMO_SETTINGS;
  const business = LIVE ? liveBiz : demoBusiness();
  return { ...licenceState(business, settings), business, settings };
}

/** Customer app: the farm's licence has ended, so it is not taking orders (customers are not told why). */
export function useOrdersPaused() {
  useEffect(() => startControl(), []);
  const lic = useLicence();
  return LIVE && lic.state === 'locked';
}

export function OrdersPausedNotice({ className = '' }) {
  if (!useOrdersPaused()) return null;
  return <p className={`rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/20 ${className}`}>This farm is not taking orders right now. Please check again later.</p>;
}

export default function ControlBanners({ role }) {
  const lic = useLicence();
  const { settings, feed, progress, updateError } = useControl();
  useEffect(() => {
    startControl();
    const h = () => toast.error('Licence ended — read-only', role === 'owner' ? 'Renew under Licence to make changes again.' : 'Ask the farm owner to renew the licence.');
    window.addEventListener('nkukofie-readonly', h);
    return () => window.removeEventListener('nkukofie-readonly', h);
  }, [role]);
  useEffect(() => {
    setReadOnly(LIVE && lic.state === 'locked');
  }, [lic.state]);
  if (!LIVE) return null;
  const up = updateState(settings, feed);
  const until = lic.business?.licence_until;
  const owner = role === 'owner';

  const update = up.state === 'available' && (
    <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-sky-50 p-3 pl-4 text-sm text-sky-900 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-200 dark:ring-sky-500/20">
      <Download className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1"><b>New version available.</b> {up.notes || 'Tap Update to install it.'}{updateError ? <span className="block text-xs text-red-600">{updateError}</span> : null}</p>
      <UpdateButton code={up.code} progress={progress} />
    </div>
  );

  let licence = null;
  if (lic.state !== 'ok' && lic.business) {
    const tone = lic.state === 'due' ? 'bg-gold-100 text-gold-900 ring-gold-300 dark:bg-gold-500/15 dark:text-gold-200' : 'bg-red-50 text-red-900 ring-red-200 dark:bg-red-500/10 dark:text-red-200 dark:ring-red-500/20';
    const what = lic.trial ? 'Free trial' : `${PLANS[lic.business.plan]?.label || ''} licence`;
    const text =
      lic.state === 'due' ? `${what} ends ${lic.days === 0 ? 'today' : `in ${lic.days} day${lic.days === 1 ? '' : 's'}`} (${fmtDate(until)}).`
        : lic.state === 'grace' ? `${what} ended on ${fmtDate(until)}. The app keeps working for ${lic.left} more day${lic.left === 1 ? '' : 's'}, then it becomes read-only.`
          : `${what} ended on ${fmtDate(until)}. The farm is read-only: you can view records but not add or change anything.`;
    licence = (
      <div className={`no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl p-3 pl-4 text-sm ring-1 ${tone}`}>
        {lic.state === 'locked' ? <Lock className="h-5 w-5 shrink-0" /> : <KeyRound className="h-5 w-5 shrink-0" />}
        <p className="min-w-0 flex-1"><b>{text}</b> {owner ? '' : 'Ask the farm owner to renew.'}</p>
        {owner && <Link to="/app/licence" className="rounded-xl bg-brand-700 px-3 py-1.5 text-xs font-bold text-white">Renew now</Link>}
      </div>
    );
  }
  return (
    <>
      {licence}
      {update}
    </>
  );
}

function UpdateButton({ code, progress, big }) {
  const run = () => installUpdate(code).catch((e) => toast.error('Update not installed', e.message));
  const cls = big ? 'mt-6 inline-flex items-center gap-2 rounded-2xl bg-brand-700 px-6 py-3 font-bold text-white' : 'inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-3 py-1.5 text-xs font-bold text-white';
  return (
    <button type="button" onClick={run} disabled={progress != null} className={cls}>
      {progress != null ? <><Loader2 className="h-4 w-4 animate-spin" /> {progress >= 0 ? `${progress}%` : 'Downloading…'}</> : <><RefreshCw className="h-4 w-4" /> Install now</>}
    </button>
  );
}

/** “New version ready” sheet in every Android app, signed in or not. “Later” hides it until the app is next opened. */
export function UpdatePrompt() {
  const { settings, feed, progress, updateError, later } = useControl();
  useEffect(() => startControl(), []);
  const up = updateState(settings, feed);
  if (!isNative() || up.state !== 'available' || later === up.code) return null;
  return (
    <div role="dialog" aria-label="New version ready" className="no-print fixed inset-x-3 bottom-3 z-[95] mx-auto max-w-md animate-scale-in rounded-3xl bg-white p-5 pb-safe shadow-2xl ring-1 ring-black/10 dark:bg-navy-900 dark:ring-white/10">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-700 text-white"><Download className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-slate-900 dark:text-white">New version ready</p>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{up.notes || 'Install it to get the latest improvements.'} Your records are kept.</p>
          {updateError && <p className="mt-1 text-xs font-semibold text-red-600">{updateError}</p>}
        </div>
      </div>
      <div className="mb-1 mt-4 flex items-center justify-end gap-2">
        <button type="button" onClick={() => useControl.setState({ later: up.code })} className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-500">Later</button>
        <UpdateButton code={up.code} progress={progress} />
      </div>
    </div>
  );
}

/** Blocks the whole app when the super admin requires a newer version. */
export function UpdateRequired() {
  const { settings, feed, progress, updateError } = useControl();
  useEffect(() => startControl(), []);
  const up = updateState(settings, feed);
  if (up.state !== 'required') return null;
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-cream-50 px-8 pt-safe pb-safe text-center dark:bg-navy-950">
      <Download className="h-14 w-14 text-brand-700 dark:text-gold-400" />
      <h1 className="mt-4 font-display text-2xl font-semibold">Update required</h1>
      <p className="mt-2 max-w-sm text-slate-600 dark:text-slate-300">{up.notes || 'This version of Nkukɔ Fie Pro is no longer supported. Install the new version to continue — your records are kept.'}</p>
      {updateError && <p className="mt-3 max-w-sm text-sm text-red-600">{updateError}</p>}
      <UpdateButton code={up.code} progress={progress} big />
    </div>
  );
}
