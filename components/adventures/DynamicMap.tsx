import dynamic from 'next/dynamic';

// Leaflet touches `window`, so the map is only rendered in the browser.
const DynamicMap = dynamic(() => import('./AdventureMap'), {
  ssr: false,
  loading: () => <div className='h-64 w-full rounded-xl bg-gray-200 dark:bg-gray-800 animate-pulse' />,
});

export default DynamicMap;
export type { MapPoint } from './AdventureMap';
