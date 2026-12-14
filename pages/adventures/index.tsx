import type { GetServerSideProps } from 'next';
import BlogHome from '../../components/adventures/BlogHome';
import { DEFAULT_HANDLE } from '../../utils/adventures';
import { BlogProps, loadBlog } from '../../utils/adventuresServer';

/** /adventures: the site owner's blog. */
export const getServerSideProps: GetServerSideProps<BlogProps> = ({ res }) => loadBlog(DEFAULT_HANDLE, res);

export default BlogHome;
