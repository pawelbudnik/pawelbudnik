import { useState } from 'react';
import type { LocationSharing, Precision } from '../../../hooks/useLocationSharing';
import { blogPath, firstName, formatTime } from '../../../utils/adventures';
import DynamicMap from '../DynamicMap';

interface Props {
  sharing: LocationSharing;
  handle: string;
  displayName: string;
}

const INTERVALS: { label: string; minutes: number | null }[] = [
  { label: 'Off', minutes: null },
  { label: 'Every 15 minutes', minutes: 15 },
  { label: 'Every 30 minutes', minutes: 30 },
  { label: 'Every hour', minutes: 60 },
  { label: 'Every 3 hours', minutes: 180 },
  { label: 'Every 6 hours', minutes: 360 },
  { label: 'Every 12 hours', minutes: 720 },
  { label: 'Once a day', minutes: 1440 },
];

const PRECISIONS: { value: Precision; label: string }[] = [
  { value: 'exact', label: 'Exact spot' },
  { value: 'approx', label: 'Approximate (~1 km)' },
  { value: 'town', label: 'Town or area (~10 km)' },
];

export const sharedAgo = (iso: string | null): string => {
  if (!iso) return 'never';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

const selectCls = 'p-2 rounded-lg bg-white dark:bg-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-700';

/** Admin settings for "Where is … now?" on the blogger's page. */
const LocationPanel = ({ sharing, handle, displayName }: Props): JSX.Element => {
  const {
    settings, busy, error, shareNow, save,
  } = sharing;
  const [copied, setCopied] = useState(false);
  const has = settings?.lat != null && settings?.lng != null;
  const visible = settings?.visible ?? true;
  const site = typeof window !== 'undefined' ? window.location.origin : 'https://pawelbudnik.com';
  const trackerUrl = settings
    ? `${site}/api/adventures/location/?token=${settings.token}&lat=%LAT&lon=%LON&acc=%ACC&time=%TIME`
    : '';

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', text);
    }
  };

  return (
    <div className='flex flex-col gap-6 max-w-2xl dark:text-gray-300'>
      <div>
        <h2 className='dark:text-gray-200'>Where is {firstName(displayName)} now?</h2>
        <p className='text-sm text-gray-500 pt-1'>
          Your blog shows a &ldquo;Where is {firstName(displayName)} now?&rdquo; button with the last location you shared here.{' '}
          <a href={blogPath(handle)} target='_blank' rel='noreferrer' className='text-[#0071C5] hover:underline'>See your blog ↗</a>
        </p>
      </div>

      <section className='rounded-xl bg-white/60 dark:bg-gray-800/60 p-4 flex flex-col gap-3'>
        <div className='flex flex-wrap items-center gap-3'>
          <button type='button' onClick={shareNow} disabled={busy} className='px-5 py-3 bg-none bg-[#0071C5] hover:bg-[#005ea3] text-white disabled:opacity-50'>
            {busy ? 'Getting location…' : '📍 Share my location now'}
          </button>
          <span className='text-sm text-gray-500'>
            Last shared: {sharedAgo(settings?.recorded_at || null)}
            {settings?.recorded_at && has ? ` (${formatTime(settings.recorded_at, settings.lat, settings.lng)} local)` : ''}
          </span>
        </div>
        {error && <p className='text-sm text-red-600'>{error}</p>}
        {has && (
          <DynamicMap
            points={[{ id: 'me', lat: settings!.lat as number, lng: settings!.lng as number, label: 'Your last shared location' }]}
            className='h-48'
          />
        )}
        {has && (
          <label className='flex items-center gap-2 text-sm'>
            <input type='checkbox' checked={visible} onChange={(e) => save({ visible: e.target.checked })} />
            Show it on my blog {!visible && <span className='text-orange-600'>(hidden: visitors don&#39;t see the button)</span>}
          </label>
        )}
      </section>

      <section className='flex flex-col gap-3'>
        <h3 className='text-lg dark:text-gray-200'>Share automatically</h3>
        <label className='flex flex-wrap items-center gap-3 text-sm'>
          How often
          <select
            className={selectCls}
            value={settings?.auto_minutes ?? ''}
            onChange={(e) => save({ auto_minutes: e.target.value ? Number(e.target.value) : null })}
          >
            {INTERVALS.map((i) => <option key={i.label} value={i.minutes ?? ''}>{i.label}</option>)}
          </select>
        </label>
        <p className='text-xs text-gray-500'>
          This updates while this app is open, and each time you open it. Phones don&#39;t let web apps track location in the
          background. To keep it updated with the app closed, use a tracker app (below).
        </p>
      </section>

      <section className='flex flex-col gap-3'>
        <h3 className='text-lg dark:text-gray-200'>How precise</h3>
        <select
          className={`${selectCls} self-start`}
          value={settings?.precision || 'exact'}
          onChange={(e) => save({ precision: e.target.value as Precision })}
        >
          {PRECISIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <p className='text-xs text-gray-500'>Visitors only ever get the rounded position when you pick approximate or town.</p>
      </section>

      {settings && (
        <details className='rounded-xl bg-white/60 dark:bg-gray-800/60 p-4 text-sm'>
          <summary className='cursor-pointer font-semibold'>Keep it updated in the background (Android tracker app)</summary>
          <ol className='list-decimal pl-5 pt-3 flex flex-col gap-2'>
            <li>Install <strong>GPSLogger</strong> (free, from F-Droid or GitHub, by mendhak).</li>
            <li>In GPSLogger: <em>Logging details → Log to custom URL</em>, turn it on, and paste this URL:
              <div className='mt-2 flex gap-2 items-start'>
                <code className='flex-1 break-all text-xs bg-gray-200 dark:bg-gray-900 p-2 rounded'>{trackerUrl}</code>
                <span className='shrink-0 text-[#0071C5] cursor-pointer hover:underline' onClick={() => copy(trackerUrl)}>{copied ? 'Copied ✓' : 'Copy'}</span>
              </div>
            </li>
            <li>Set <em>Performance → Logging interval</em> to how often you want updates, then press Start.</li>
          </ol>
          <p className='pt-3 text-xs text-gray-500'>
            OwnTracks works too (HTTP mode, URL without the &amp;lat… part). Keep this link private: anyone with it can move your pin.{' '}
            <span
              className='text-[#0071C5] cursor-pointer hover:underline'
              onClick={() => {
                if (window.confirm('Make a new link? The old one stops working, so update your tracker app.')) {
                  save({ token: crypto.randomUUID().replace(/-/g, '') });
                }
              }}
            >
              Make a new link
            </span>
          </p>
        </details>
      )}

      {has && (
        <span
          className='text-sm text-red-600 cursor-pointer hover:underline self-start'
          onClick={() => {
            if (window.confirm('Remove your location? Visitors will no longer see where you are.')) {
              save({ lat: null, lng: null, accuracy: null, recorded_at: null, auto_minutes: null });
            }
          }}
        >
          Remove my location and stop sharing
        </span>
      )}
    </div>
  );
};

export default LocationPanel;
