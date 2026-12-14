/** Data loading for the public blog pages (runs in getServerSideProps). */
import type { GetServerSidePropsResult } from 'next';
import type { ServerResponse } from 'http';
import { Blogger, Entry, fetchBlogger, fetchEntryByDate, fetchPublishedEntries } from './adventures';
import { getSupabase, isSupabaseConfigured } from './supabase';
import { writeFeed } from './rss';

export const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);

export interface BlogProps {
  blogger: Blogger;
  entries: Entry[];
  error: string | null;
  sharesLocation: boolean;
}

export interface DayProps {
  blogger: Blogger;
  entry: Entry;
}

const cache = (res: ServerResponse) =>
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=300');

const sharesLocation = async (handle: string): Promise<boolean> => {
  const { data } = await getSupabase().rpc('current_location', { p_handle: handle });
  return Array.isArray(data) && data.length > 0;
};

export const loadBlog = async (handle: string, res: ServerResponse): Promise<GetServerSidePropsResult<BlogProps>> => {
  if (!isSupabaseConfigured()) return { notFound: true };
  const blogger = await fetchBlogger(handle).catch(() => null);
  if (!blogger) return { notFound: true };
  cache(res);
  try {
    const [entries, shares] = await Promise.all([
      fetchPublishedEntries(blogger.user_id),
      sharesLocation(handle).catch(() => false),
    ]);
    return { props: { blogger, entries, error: null, sharesLocation: shares } };
  } catch (e) {
    return { props: { blogger, entries: [], error: (e as Error).message, sharesLocation: false } };
  }
};

export const loadDay = async (handle: string, date: string, res: ServerResponse): Promise<GetServerSidePropsResult<DayProps>> => {
  if (!isDate(date) || !isSupabaseConfigured()) return { notFound: true };
  const blogger = await fetchBlogger(handle).catch(() => null);
  if (!blogger) return { notFound: true };
  const entry = await fetchEntryByDate(blogger.user_id, date).catch(() => null);
  if (!entry || !entry.published) return { notFound: true };
  cache(res);
  return { props: { blogger, entry } };
};

export const serveFeed = async (handle: string, res: ServerResponse): Promise<GetServerSidePropsResult<Record<string, never>>> => {
  const blogger = isSupabaseConfigured() ? await fetchBlogger(handle).catch(() => null) : null;
  if (!blogger) return { notFound: true };
  const entries = await fetchPublishedEntries(blogger.user_id).catch(() => []);
  writeFeed(res, blogger, entries);
  return { props: {} };
};
