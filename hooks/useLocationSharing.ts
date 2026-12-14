import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '../utils/supabase';

export type Precision = 'exact' | 'approx' | 'town';

export interface LocationSettings {
  user_id: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  recorded_at: string | null;
  visible: boolean;
  precision: Precision;
  auto_minutes: number | null;
  token: string;
}

const currentPosition = () => new Promise<GeolocationPosition>((resolve, reject) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    reject(new Error('This browser cannot share location.'));
    return;
  }
  navigator.geolocation.getCurrentPosition(resolve, (err) => {
    reject(new Error(err.code === err.PERMISSION_DENIED
      ? 'Location permission is blocked. Allow location for this site in your browser settings.'
      : 'Could not get your location. Try again outdoors or with GPS on.'));
  }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 60000 });
});

/**
 * The signed-in blogger's location sharing: "share now", settings, and automatic
 * sharing every N minutes while the admin app is open.
 */
const useLocationSharing = (userId: string | null) => {
  const [settings, setSettings] = useState<LocationSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastAttempt = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data } = await getSupabase().from('locations').select('*').eq('user_id', userId).maybeSingle();
    setSettings((data as LocationSettings) || null);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const save = useCallback(async (fields: Partial<LocationSettings>) => {
    if (!userId) return;
    setError(null);
    const { data, error: err } = await getSupabase().from('locations')
      .upsert({ user_id: userId, ...fields, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      .select('*').single();
    if (err) { setError(err.message); return; }
    setSettings(data as LocationSettings);
  }, [userId]);

  const shareNow = useCallback(async () => {
    lastAttempt.current = Date.now();
    setBusy(true);
    setError(null);
    try {
      const pos = await currentPosition();
      await save({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Math.round(pos.coords.accuracy),
        recorded_at: new Date(pos.timestamp || Date.now()).toISOString(),
        visible: true,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [save]);

  // Automatic sharing while the app is open (and each time it is reopened)
  const autoMinutes = settings?.visible ? settings.auto_minutes : null;
  const recordedAt = settings?.recorded_at || null;
  useEffect(() => {
    if (!autoMinutes) return undefined;
    const intervalMs = autoMinutes * 60000;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const last = recordedAt ? new Date(recordedAt).getTime() : 0;
      const due = Date.now() - last >= intervalMs - 30000;
      const notRetryingTooSoon = Date.now() - lastAttempt.current > Math.min(intervalMs, 5 * 60000);
      if (due && notRetryingTooSoon) shareNow();
    };
    check();
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [autoMinutes, recordedAt, shareNow]);

  return { settings, busy, error, shareNow, save, reload: load };
};

export type LocationSharing = ReturnType<typeof useLocationSharing>;
export default useLocationSharing;
