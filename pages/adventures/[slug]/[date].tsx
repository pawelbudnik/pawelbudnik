import type { GetServerSideProps } from 'next';
import DayView from '../../../components/adventures/DayView';
import { DEFAULT_HANDLE } from '../../../utils/adventures';
import { DayProps, loadDay } from '../../../utils/adventuresServer';

/** /adventures/<handle>/<date>: one day of someone's blog. */
export const getServerSideProps: GetServerSideProps<DayProps> = async ({ params, res }) => {
  const handle = String(params?.slug || '');
  const date = String(params?.date || '');
  if (handle === DEFAULT_HANDLE) return { redirect: { destination: `/adventures/${date}/`, permanent: false } };
  return loadDay(handle, date, res);
};

export default DayView;
