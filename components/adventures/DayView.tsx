import { useContext } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import DarkModeContext from '../../hooks/DarkModeContext';
import EntryCard from './EntryCard';
import ReplyNotifications from './ReplyNotifications';
import { blogPath, dayPath, formatDate, rssPath } from '../../utils/adventures';
import type { DayProps } from '../../utils/adventuresServer';

/** One day of someone's blog. */
const DayView = ({ blogger, entry }: DayProps): JSX.Element => {
  const { darkMode } = useContext(DarkModeContext);
  const title = entry.title || formatDate(entry.date);

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className='min-h-screen bg-[#ecf0f3] dark:bg-gray-900'>
        <Head>
          <title>{`${title} | Adventures | ${blogger.display_name}`}</title>
          <meta name='description' content={entry.story?.slice(0, 160) || `${blogger.display_name}'s adventures on ${formatDate(entry.date)}`} />
          <link rel='icon' href='/favicon.ico' />
          <link rel='alternate' type='application/rss+xml' title={`Adventures | ${blogger.display_name}`} href={rssPath(blogger.handle)} />
        </Head>
        <ReplyNotifications />
        <div className='max-w-[960px] mx-auto px-4 pt-10 md:pt-14 pb-16'>
          <Link href={blogPath(blogger.handle)} className='text-sm text-[#0071C5] hover:underline'>
            &larr; All of {blogger.display_name}&#39;s adventures
          </Link>
          <div className='mt-6'>
            <EntryCard entry={entry} dayHref={dayPath(blogger.handle, entry.date)} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default DayView;
