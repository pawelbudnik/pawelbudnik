import { useContext } from 'react';
import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import Link from 'next/link';
import DarkModeContext from '../../hooks/DarkModeContext';
import EntryCard from '../../components/adventures/EntryCard';
import { Entry, fetchEntryByDate, formatDate } from '../../utils/adventures';
import { isSupabaseConfigured } from '../../utils/supabase';

interface Props {
  entry: Entry;
}

export const getServerSideProps: GetServerSideProps<Props> = async ({ params, res }) => {
  const date = String(params?.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isSupabaseConfigured()) return { notFound: true };
  const entry = await fetchEntryByDate(date).catch(() => null);
  if (!entry || !entry.published) return { notFound: true };
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');
  return { props: { entry } };
};

const AdventureDay = ({ entry }: Props): JSX.Element => {
  const { darkMode } = useContext(DarkModeContext);
  const title = entry.title || formatDate(entry.date);

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className='min-h-screen bg-[#ecf0f3] dark:bg-gray-900'>
        <Head>
          <title>{`${title} | Adventures`}</title>
          <meta name='description' content={entry.story?.slice(0, 160) || `Adventures on ${formatDate(entry.date)}`} />
          <link rel='icon' href='/favicon.ico' />
          <link rel='alternate' type='application/rss+xml' title='Adventures | Paweł Budnik' href='/adventures/rss.xml' />
        </Head>
        <div className='max-w-[960px] mx-auto px-4 pt-10 md:pt-14 pb-16'>
          <Link href='/adventures' className='text-sm text-[#0071C5] hover:underline'>&larr; All adventures</Link>
          <div className='mt-6'>
            <EntryCard entry={entry} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdventureDay;
