import { useContext, useMemo, useState } from 'react';
import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import DarkModeContext from '../../hooks/DarkModeContext';
import EntryCard from '../../components/adventures/EntryCard';
import DynamicMap, { MapPoint } from '../../components/adventures/DynamicMap';
import { Entry, fetchPublishedEntries, formatDate } from '../../utils/adventures';
import { isSupabaseConfigured } from '../../utils/supabase';

interface Props {
  entries: Entry[];
  error: string | null;
}

export const getServerSideProps: GetServerSideProps<Props> = async ({ res }) => {
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
  if (!isSupabaseConfigured()) {
    return { props: { entries: [], error: 'Supabase is not configured yet.' } };
  }
  try {
    return { props: { entries: await fetchPublishedEntries(), error: null } };
  } catch (e) {
    return { props: { entries: [], error: (e as Error).message } };
  }
};

const Adventures = ({ entries, error }: Props): JSX.Element => {
  const { darkMode } = useContext(DarkModeContext);
  const [newestFirst, setNewestFirst] = useState(true);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => (newestFirst ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date))),
    [entries, newestFirst],
  );

  // Oldest → newest so the route line follows the journey
  const allPoints: MapPoint[] = useMemo(
    () => [...entries]
      .sort((a, b) => a.date.localeCompare(b.date))
      .flatMap((e) => e.places.map((p) => ({
        id: p.id, lat: p.lat, lng: p.lng, label: `${p.name} · ${formatDate(e.date)}`, group: 'journey', meta: e.date,
      }))),
    [entries],
  );

  const placeCount = allPoints.length;

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className='min-h-screen bg-[#ecf0f3] dark:bg-gray-900'>
        <Head>
          <title>Adventures | Paweł Budnik</title>
          <meta name='description' content='A daily travel journal: places, photos, videos and stories from my adventures.' />
          <link rel='icon' href='/favicon.ico' />
          <link rel='alternate' type='application/rss+xml' title='Adventures | Paweł Budnik' href='/adventures/rss.xml' />
        </Head>

        <div className='max-w-[960px] mx-auto px-4 pt-10 md:pt-14 pb-16'>
          <p className='uppercase text-xl tracking-widest text-[#0071C5]'>Adventures</p>
          <h2 className='py-4 dark:text-gray-200'>Where I&#39;ve been lately</h2>
          {entries.length > 0 && (
            <p className='text-gray-600 dark:text-gray-400'>
              {entries.length} {entries.length === 1 ? 'day' : 'days'} · {placeCount} {placeCount === 1 ? 'place' : 'places'}
              {' · '}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href='/adventures/rss.xml' className='text-[#0071C5] hover:underline' title='Follow with an RSS reader'>RSS</a>
            </p>
          )}

          {allPoints.length > 0 && (
            <div className='my-8'>
              <DynamicMap
                points={allPoints}
                className='h-[340px] md:h-[420px]'
                onPointClick={(p) => {
                  const date = p.meta || '';
                  document.getElementById(date)?.scrollIntoView({ behavior: 'smooth' });
                }}
              />
            </div>
          )}

          {entries.length > 1 && (
            <div className='flex justify-end gap-2 text-sm mb-6'>
              <span className='text-gray-500 dark:text-gray-400 self-center'>Order:</span>
              {[true, false].map((v) => (
                <span
                  key={String(v)}
                  onClick={() => setNewestFirst(v)}
                  className={`cursor-pointer px-3 py-1 rounded-full ${newestFirst === v
                    ? 'bg-[#0071C5] text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-700'}`}
                >
                  {v ? 'Newest first' : 'Oldest first'}
                </span>
              ))}
            </div>
          )}

          {error && entries.length === 0 && (
            <p className='py-10 text-gray-500 dark:text-gray-400'>No adventures to show yet.</p>
          )}
          {!error && entries.length === 0 && (
            <p className='py-10 text-gray-500 dark:text-gray-400'>No adventures posted yet. Check back soon!</p>
          )}

          <div className='md:border-l-2 md:border-[#0071C5]/30 flex flex-col gap-16 md:ml-1'>
            {sorted.map((entry) => <EntryCard key={entry.id} entry={entry} />)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Adventures;
