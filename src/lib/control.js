// What the platform super admin controls on every phone (live apps):
//   - licences: trial / monthly / yearly / lifetime; after the grace days a farm becomes read-only
//   - app updates: when a newer build is published, phones are told and the update downloads and opens
//     Android's installer by itself; below the minimum version the app cannot be used until updated
// Settings are read from platform_settings now, every 30 minutes and whenever the app comes back to the front.
import { create } from 'zustand';
import { registerPlugin } from '@capacitor/core';
import { supabase } from '../data/supabase';
import { isNative } from '../data/native';
import { MODE, LIVE } from '../config';

export const VERSION = Number(import.meta.env.VITE_VERSION_CODE) || 0;
// 'play' builds (Google Play .aab) never download APKs: Play's own update is used instead (store policy).
export const STORE = import.meta.env.VITE_STORE || 'direct';
const PKG = { main: 'com.nkukofie.app', farm: 'com.nkukofie.farm', admin: 'com.nkukofie.admin' }[MODE];
export const PLAY_URL = `https://play.google.com/store/apps/details?id=${PKG}`;
const APK = { main: 'NkukoFiePro.apk', farm: 'NkukoFiePro-Farm.apk', admin: 'NkukoFiePro-Admin.apk' }[MODE];
export const apkUrl = (code) => `https://github.com/nyamebabaku-lab/nkukofiepro/releases/download/android-v2.0.${code}/${APK}`;
const Updater = registerPlugin('AppUpdater');

export const PLANS = {
  trial: { label: 'Free trial' },
  monthly: { label: 'Monthly', per: 'month' },
  yearly: { label: 'Yearly', per: 'year' },
  lifetime: { label: 'Lifetime', per: 'once' },
};

export const useControl = create(() => ({ settings: null, progress: null, updateError: null }));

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
export function updateState(s) {
  if (!VERSION || !s) return { state: 'none' };
  if (s.app_min_code && VERSION < s.app_min_code) return { state: 'required', code: s.app_version_code, notes: s.app_notes };
  if (s.app_version_code > VERSION) return { state: 'available', code: s.app_version_code, notes: s.app_notes };
  return { state: 'none' };
}

export async function loadControl() {
  if (!LIVE || !supabase) return null;
  const { data } = await supabase.from('platform_settings').select('licence_on, grace_days, trial_days, price_monthly, price_yearly, price_lifetime, app_version_code, app_min_code, app_notes').eq('id', 1).maybeSingle();
  if (!data) return null;
  useControl.setState({ settings: data });
  autoUpdate(data);
  return data;
}

/** A new version was published: tell the person once, then download it and open the installer. */
async function autoUpdate(s) {
  const u = updateState(s);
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
  installUpdate(u.code).catch(() => {});
}

/** Downloads the new APK and opens Android's installer (the person taps Update once). */
export async function installUpdate(code) {
  if (!isNative()) {
    window.location.reload();
    return;
  }
  if (STORE === 'play') {
    window.open(PLAY_URL, '_blank');
    return;
  }
  const { allowed } = await Updater.canInstall();
  if (!allowed) {
    await Updater.openInstallSettings();
    throw new Error('Allow “Install unknown apps” for Nkukɔ Fie Pro, come back, then tap Update again.');
  }
  useControl.setState({ progress: 0, updateError: null });
  const sub = await Updater.addListener('progress', (p) => useControl.setState({ progress: p.percent }));
  try {
    await Updater.install({ url: apkUrl(code) });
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
  timer = setInterval(run, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && run());
}
