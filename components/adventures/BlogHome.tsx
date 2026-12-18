import { useContext, useMemo, useState } from 'react';
import Head from 'next/head';
import DarkModeContext from '../../hooks/DarkModeContext';
import useNewSinceLastVisit from '../../hooks/useNewSinceLastVisit';
import EntryCard from './EntryCard';
import ReplyNotifications from './ReplyNotifications';
import WhereNow from './WhereNow';
import DynamicMap, { MapPoint } from './DynamicMap';
import {
  DEFAULT_HANDLE, dayPath, formatDate, lastActivity, rssPath,
} from '../../utils/adventures';
import type { BlogProps } from '../../utils/adventuresServer';

/** Someone's blog: overview map and all their published days. */
const BlogHome = ({ blogger, entries, error, sharesLocation }: BlogProps): JSX.Element => {
  const { darkMode } = useContext(DarkModeContext);
  const [newestFirst, setNewestFirst] = useState(true);
  const newSince = useNewSinceLastVisit(blogger.handle);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => (newestFirst ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date))),
    [entries, newestFirst],
  );

  // Days with something added since this visitor's last visit
  const newDates = useMemo(() => {
    if (newSince === null) return new Set<string>();
    return new Set(entries.filter((e) => lastActivity(e) > newSince).map((e) => e.date));
  }, [entries, newSince]);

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
  const feedTitle = `Adventures | ${blogger.display_name}`;
  const jumpTo = (date: string) => document.getElementById(date)?.scrollIntoView({ behavior: 'smooth' });

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className='min-h-screen bg-[#ecf0f3] dark:bg-gray-900'>
        <Head>
          <title>{feedTitle}</title>
          <meta name='description' content={`${blogger.display_name}'s daily travel journal: places, photos, videos and stories.`} />
          <link rel='icon' href='/favicon.ico' />
          <link rel='alternate' type='application/rss+xml' title={feedTitle} href={rssPath(blogger.handle)} />
        </Head>
        <ReplyNotifications />

        <div className='max-w-[960px] mx-auto px-4 pt-10 md:pt-14 pb-16'>
          <p className='uppercase text-xl tracking-widest text-[#0071C5]'>Adventures</p>
          <h2 className='py-4 dark:text-gray-200'>
            {blogger.handle === DEFAULT_HANDLE ? 'Where I’ve been lately' : `${blogger.display_name}’s adventures`}
          </h2>
          <div className='flex flex-wrap items-center gap-x-4 gap-y-3'>
            {entries.length > 0 && (
              <p className='text-gray-600 dark:text-gray-400'>
                {entries.length} {entries.length === 1 ? 'day' : 'days'} · {placeCount} {placeCount === 1 ? 'place' : 'places'}
                {' · '}
                <a href={rssPath(blogger.handle)} className='text-[#0071C5] hover:underline' title='Follow with an RSS reader'>RSS</a>
              </p>
            )}
            {sharesLocation && <WhereNow handle={blogger.handle} displayName={blogger.display_name} />}
          </div>

          {newDates.size > 0 && (
            <div className='mt-5 rounded-xl bg-orange-500/10 px-4 py-3 text-sm text-gray-700 dark:text-gray-300 flex flex-wrap items-center gap-x-2 gap-y-1'>
              <span className='inline-flex items-center gap-1.5 font-semibold text-orange-600 dark:text-orange-400'>
                <span className='w-2 h-2 rounded-full bg-orange-500' />
                New since your last visit:
              </span>
              {Array.from(newDates).sort().reverse().map((d, i) => (
                <span key={d}>
                  <span className='cursor-pointer text-[#0071C5] hover:underline' onClick={() => jumpTo(d)}>
                    {formatDate(d).replace(/ \d{4}$/, '')}
                  </span>
                  {i < newDates.size - 1 ? ',' : ''}
                </span>
              ))}
            </div>
          )}

          {allPoints.length > 0 && (
            <div className='my-8'>
              <DynamicMap
                points={allPoints}
                className='h-[340px] md:h-[420px]'
                onPointClick={(p) => jumpTo(p.meta || '')}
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
            {sorted.map((entry) => (
              <EntryCard
                key={entry.id}
                entry={entry}
                dayHref={dayPath(blogger.handle, entry.date)}
                isNew={newDates.has(entry.date)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlogHome;
