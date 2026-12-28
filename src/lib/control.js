// What the platform super admin controls on every phone (live apps):
//   - licences: trial / monthly / yearly / lifetime; after the grace days a farm becomes read-only
//   - app updates: every new build reaches phones by itself (the build writes latest.json, see FEED).
//     Phones are told, the update downloads and Android's installer opens; below the minimum version
//     set by the super admin the app cannot be used until updated
// Checked when the app opens, every 5 minutes while it is open and whenever it comes back to the front.
// While the app is closed, AppUpdaterPlugin.java checks about every 30 minutes and shows a phone notification.
import { create } from 'zustand';
import { registerPlugin } from '@capacitor/core';
import { supabase } from '../data/supabase';
import { isNative } from '../data/native';
import { MODE, LIVE, RELEASES } from '../config';

export const VERSION = Number(import.meta.env.VITE_VERSION_CODE) || 0;
// 'play' builds (Google Play .aab) never download APKs: Play's own update is used instead (store policy).
export const STORE = import.meta.env.VITE_STORE || 'direct';
const PKG = { main: 'com.nkukofie.app', farm: 'com.nkukofie.farm', admin: 'com.nkukofie.admin' }[MODE];
export const PLAY_URL = `https://play.google.com/store/apps/details?id=${PKG}`;
const APK = { main: 'NkukoFiePro.apk', farm: 'NkukoFiePro-Farm.apk', admin: 'NkukoFiePro-Admin.apk' }[MODE];
// Always the newest release, so a link never dies when older releases are deleted.
export const apkUrl = `${RELEASES}${APK}`;
/** Written by .github/workflows/android.yml once the new APKs can be downloaded: { code, notes }. */
export const FEED = 'https://raw.githubusercontent.com/nyamebabaku-lab/nkukofiepro/updates/latest.json';
const Updater = registerPlugin('AppUpdater');

export const PLANS = {
  trial: { label: 'Free trial' },
  monthly: { label: 'Monthly', per: 'month' },
  yearly: { label: 'Yearly', per: 'year' },
  lifetime: { label: 'Lifetime', per: 'once' },
};

export const useControl = create(() => ({ settings: null, feed: null, progress: null, updateError: null, later: 0 }));

/** Licence state of a farm. ok | due (≤7 days) | grace (ended, still working) | locked (read-only). */
export function licenceState(b, s, today = new Date().toISOString().slice(0, 10)) {
  if (!b || !s?.licence_on) return { state: 'ok', off: true };
  if (b.plan === 'lifetime') return { state: 'ok', lifetime: true };
  if (!b.licence_until) return { state: 'ok' };
  const days = Math.round((new Date(`${b.licence_until}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000);
  const trial = b.plan === 'trial';
  if (days > 7) return { state: 'ok', days, trial };
  if (days >= 0) return { state: 'due', days, trial };
  const grace = s.grace_days ?? 7;
  if (-days <= grace) return { state: 'grace', days, left: grace + days, trial };
  return { state: 'locked', days, trial };
}

export const priceOf = (b, s, plan) => Number(b?.custom_prices?.[plan] ?? s?.[`price_${plan}`] ?? 0);

/** Update status of this phone. */
export function updateState(s, feed) {
  if (!VERSION) return { state: 'none' };
  const sent = s?.app_version_code || 0;
  const built = STORE === 'play' ? 0 : feed?.code || 0; // Google Play delivers its own updates
  const code = Math.max(sent, built);
  const notes = (sent === code && s?.app_notes) || feed?.notes || '';
  if (s?.app_min_code && VERSION < s.app_min_code) return { state: 'required', code, notes };
  return code > VERSION ? { state: 'available', code, notes } : { state: 'none' };
}

export async function loadControl() {
  if (!LIVE || !supabase) return null;
  if (VERSION && STORE !== 'play') await loadFeed();
  const { data } = await supabase.from('platform_settings').select('licence_on, grace_days, trial_days, price_monthly, price_yearly, price_lifetime, app_version_code, app_min_code, app_notes').eq('id', 1).maybeSingle();
  if (data) useControl.setState({ settings: data });
  autoUpdate();
  return data;
}

async function loadFeed() {
  try {
    const r = await fetch(`${FEED}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
    const f = r.ok ? await r.json() : null;
    if (Number(f?.code) > 0) useControl.setState({ feed: { code: Number(f.code), notes: String(f.notes || '') } });
  } catch {
    /* offline: try again next time */
  }
}

/** Asked once, after signing in: update and reminder notices need Android's permission. */
export async function askNotify() {
  if (MODE === 'farm') return; // the farm app already asks, for task reminders (lib/reminders.js)
  if (!isNative()) return;
  try {
    const LN = (await import('@capacitor/local-notifications')).LocalNotifications;
    if ((await LN.checkPermissions()).display === 'prompt') await LN.requestPermissions();
  } catch {
    /* not available */
  }
}

/** A new version was published: tell the person once, then download it and open the installer. */
async function autoUpdate() {
  const { settings, feed } = useControl.getState();
  const u = updateState(settings, feed);
  if (u.state === 'none' || !isNative()) return;
  const key = `nkukofie-update-${u.code}`;
  let seen = null;
  try {
    seen = localStorage.getItem(key);
    localStorage.setItem(key, '1');
  } catch {
    /* private storage */
  }
  if (seen || STORE === 'play') return;
  try {
    const LN = (await import('@capacitor/local-notifications')).LocalNotifications;
    if ((await LN.checkPermissions()).display === 'granted')
      await LN.schedule({ notifications: [{ id: 7, title: 'Nkukɔ Fie Pro update', body: u.notes || 'A new version is ready. It is downloading now.', schedule: { at: new Date(Date.now() + 1000) }, smallIcon: 'ic_stat_notify', iconColor: '#1f3d2b' }] });
  } catch {
    /* notifications not allowed */
  }
  // Android's “install unknown apps” permission is only asked for when the person taps Install.
  if ((await Updater.canInstall().catch(() => ({}))).allowed) installUpdate(u.code).catch(() => {});
}

/** Downloads the new APK and opens Android's installer (the person taps Update once). */
export async function installUpdate(code) {
  if (!isNative()) {
    window.location.reload();
    return;
  }
  if (useControl.getState().progress != null) return; // already downloading
  if (STORE === 'play') {
    window.open(PLAY_URL, '_blank');
    return;
  }
  const { allowed } = await Updater.canInstall();
  if (!allowed) {
    await Updater.openInstallSettings();
    throw new Error('Allow “Install unknown apps” for Nkukɔ Fie Pro, come back, then tap Install again.');
  }
  useControl.setState({ progress: 0, updateError: null });
  const sub = await Updater.addListener('progress', (p) => useControl.setState({ progress: p.percent }));
  try {
    await Updater.install({ url: apkUrl, code });
  } catch (e) {
    useControl.setState({ updateError: e.message || 'Download failed' });
    throw e;
  } finally {
    sub.remove?.();
    useControl.setState({ progress: null });
  }
}

let timer = null;
export function startControl() {
  if (!LIVE || timer) return;
  const run = () => loadControl().catch(() => {});
  run();
  timer = setInterval(run, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && run());
}
