import { useEffect, useState } from 'react';
import { HiOutlineLocationMarker } from 'react-icons/hi';
import { getSupabase } from '../../utils/supabase';
import { firstName, formatTime, mapsUrl } from '../../utils/adventures';
import { reverseGeocode } from '../../utils/geocode';
import DynamicMap from './DynamicMap';

interface CurrentLocation {
  lat: number;
  lng: number;
  accuracy: number | null;
  recorded_at: string | null;
  display_name: string;
}

interface Props {
  handle: string;
  displayName: string;
}

const ago = (iso: string): string => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
};

const accuracyText = (m: number | null): string | null => {
  if (!m) return null;
  if (m >= 10000) return 'roughly, within ~10 km';
  if (m >= 1000) return 'roughly, within ~1 km';
  return null;
};

/** "Where is Paweł now?": the blogger's last shared location, if they share it. */
const WhereNow = ({ handle, displayName }: Props): JSX.Element | null => {
  const [open, setOpen] = useState(false);
  const [loc, setLoc] = useState<CurrentLocation | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'none' | 'error'>('idle');
  const name = firstName(displayName);

  useEffect(() => {
    if (!open) return;
    setState('loading');
    getSupabase().rpc('current_location', { p_handle: handle }).then(({ data, error }) => {
      if (error) { setState('error'); return; }
      const row = (data as CurrentLocation[] | null)?.[0];
      if (!row) { setState('none'); return; }
      setLoc(row);
      setState('idle');
      reverseGeocode(row.lat, row.lng).then(setPlaceName).catch(() => undefined);
    });
  }, [open, handle]);

  return (
    <>
      <button
        type='button'
        onClick={() => setOpen(true)}
        className='inline-flex items-center gap-2 px-4 py-2 text-sm rounded-full bg-none bg-[#0071C5] hover:bg-[#005ea3] text-white'
      >
        <HiOutlineLocationMarker /> Where is {name} now?
      </button>

      {open && (
        <div className='fixed inset-0 z-[2000] bg-black/60 flex items-center justify-center p-4' onClick={() => setOpen(false)}>
          <div
            className='w-full max-w-lg rounded-2xl bg-[#ecf0f3] dark:bg-gray-900 p-5 shadow-xl'
            onClick={(e) => e.stopPropagation()}
          >
            <div className='flex items-start justify-between gap-3 mb-3'>
              <h3 className='text-lg dark:text-gray-200'>Where is {name} now?</h3>
              <span className='text-2xl leading-none cursor-pointer text-gray-500 hover:text-gray-800 dark:hover:text-gray-200' onClick={() => setOpen(false)} aria-label='Close'>×</span>
            </div>
            {state === 'loading' && <p className='text-gray-500 py-8 text-center'>Looking…</p>}
            {state === 'none' && <p className='text-gray-500 py-8 text-center'>{name} isn&#39;t sharing a location right now.</p>}
            {state === 'error' && <p className='text-red-600 py-8 text-center'>Couldn&#39;t load the location. Try again in a moment.</p>}
            {state === 'idle' && loc && (
              <>
                <DynamicMap
                  points={[{ id: 'now', lat: loc.lat, lng: loc.lng, label: placeName || `${name} is here` }]}
                  className='h-64'
                />
                <div className='mt-3 text-sm text-gray-700 dark:text-gray-300 flex flex-col gap-1'>
                  {placeName && <p className='font-semibold text-base'>📍 Near {placeName}</p>}
                  {loc.recorded_at && (
                    <p className='text-gray-500 dark:text-gray-400'>
                      Updated {ago(loc.recorded_at)} ({formatTime(loc.recorded_at, loc.lat, loc.lng)} local time)
                      {accuracyText(loc.accuracy) ? ` · ${accuracyText(loc.accuracy)}` : ''}
                    </p>
                  )}
                  <a href={mapsUrl(loc.lat, loc.lng)} target='_blank' rel='noreferrer' className='text-[#0071C5] hover:underline'>
                    Open in Google Maps ↗
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default WhereNow;
