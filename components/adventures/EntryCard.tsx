import Link from 'next/link';
import { HiOutlineLocationMarker } from 'react-icons/hi';
import { Entry, formatDate, formatTime, mapsUrl } from '../../utils/adventures';
import DynamicMap from './DynamicMap';
import MediaGallery from './MediaGallery';

interface Props {
  entry: Entry;
}

const EntryCard = ({ entry }: Props): JSX.Element => {
  const points = entry.places.map((p) => ({
    id: p.id, lat: p.lat, lng: p.lng, label: p.name, group: entry.date,
  }));

  return (
    <article id={entry.date} className='scroll-mt-24 relative md:pl-10'>
      {/* timeline dot */}
      <span className='hidden md:block absolute left-[-7px] top-2 w-3.5 h-3.5 rounded-full bg-[#0071C5] ring-4 ring-[#ecf0f3] dark:ring-gray-900' />

      <Link href={`/adventures/${entry.date}`} className='uppercase text-sm tracking-widest text-[#0071C5] hover:underline'>
        {formatDate(entry.date)}
      </Link>
      {entry.title && <h2 className='py-2 dark:text-gray-200'>{entry.title}</h2>}
      {entry.story && <p className='py-2 whitespace-pre-line text-gray-700 dark:text-gray-300 leading-relaxed'>{entry.story}</p>}

      {points.length > 0 && (
        <div className='my-4'>
          <DynamicMap points={points} className='h-56 md:h-64' />
        </div>
      )}

      <div className='flex flex-col gap-8 mt-6'>
        {entry.places.map((place) => (
          <section key={place.id}>
            {/* Tapping the name or the description opens the place in Google Maps */}
            <a
              href={mapsUrl(place.lat, place.lng, place.google_place_id)}
              target='_blank'
              rel='noreferrer'
              title='Open in Google Maps'
              className='group block'
            >
              <div className='flex items-baseline gap-2 flex-wrap'>
                <HiOutlineLocationMarker className='text-[#0071C5] self-center shrink-0' />
                <h3 className='text-lg dark:text-gray-200 group-hover:text-[#0071C5] group-hover:underline'>{place.name}</h3>
                {place.arrived_at && (
                  <span className='text-sm text-gray-500 dark:text-gray-400'>
                    {formatTime(place.arrived_at, place.lat, place.lng)}
                    {place.left_at && place.left_at !== place.arrived_at ? ` – ${formatTime(place.left_at, place.lat, place.lng)}` : ''}
                  </span>
                )}
                <span className='text-xs text-[#0071C5] opacity-70 group-hover:opacity-100'>Map ↗</span>
              </div>
              {place.story && (
                <p className='pt-2 pb-3 whitespace-pre-line text-gray-700 dark:text-gray-300 leading-relaxed'>{place.story}</p>
              )}
            </a>
            {place.media.length > 0 && (
              <div className='pt-2'>
                <MediaGallery media={place.media} lat={place.lat} lng={place.lng} />
              </div>
            )}
          </section>
        ))}
      </div>
    </article>
  );
};

export default EntryCard;
