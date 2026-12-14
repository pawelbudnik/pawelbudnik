import type { GetServerSideProps } from 'next';
import { DEFAULT_HANDLE } from '../../utils/adventures';
import { serveFeed } from '../../utils/adventuresServer';

/** /adventures/rss.xml: feed of the site owner's blog. */
export const getServerSideProps: GetServerSideProps = ({ res }) => serveFeed(DEFAULT_HANDLE, res);

const Rss = (): null => null;
export default Rss;
