import type { GetServerSideProps } from 'next';
import BlogHome from '../../components/adventures/BlogHome';
import DayView from '../../components/adventures/DayView';
import { DEFAULT_HANDLE } from '../../utils/adventures';
import {
  BlogProps, DayProps, isDate, loadBlog, loadDay,
} from '../../utils/adventuresServer';

type Props = { kind: 'blog'; blog: BlogProps } | { kind: 'day'; day: DayProps };

/**
 * /adventures/<date>: a day of the site owner's blog (the original links).
 * /adventures/<handle>: someone else's blog.
 */
export const getServerSideProps: GetServerSideProps<Props> = async ({ params, res }) => {
  const slug = String(params?.slug || '');
  if (isDate(slug)) {
    const r = await loadDay(DEFAULT_HANDLE, slug, res);
    return 'props' in r ? { props: { kind: 'day', day: await r.props } } : r;
  }
  if (slug === DEFAULT_HANDLE) return { redirect: { destination: '/adventures/', permanent: false } };
  const r = await loadBlog(slug, res);
  return 'props' in r ? { props: { kind: 'blog', blog: await r.props } } : r;
};

const SlugPage = (props: Props): JSX.Element => (
  props.kind === 'day' ? <DayView {...props.day} /> : <BlogHome {...props.blog} />
);

export default SlugPage;
