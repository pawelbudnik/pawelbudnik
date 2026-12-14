import type { GetServerSideProps } from 'next';
import { serveFeed } from '../../../utils/adventuresServer';

/** /adventures/<handle>/rss.xml: feed of someone's blog. */
export const getServerSideProps: GetServerSideProps = ({ params, res }) => serveFeed(String(params?.slug || ''), res);

const Rss = (): null => null;
export default Rss;
