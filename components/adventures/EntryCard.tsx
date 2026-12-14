import Link from 'next/link';
import { HiOutlineLocationMarker } from 'react-icons/hi';
import { Entry, formatDate, formatTime, mapsUrl } from '../../utils/adventures';
import DynamicMap from './DynamicMap';
import MediaGallery from './MediaGallery';
import Comments from './Comments';

interface Props {
  entry: Entry;
  dayHref: string;
  isNew?: boolean; // something was added since the visitor's last visit
}

const EntryCard = ({ entry, dayHref, isNew = false }: Props): JSX.Element => {
  const points = entry.places.map((p) => ({
    id: p.id, lat: p.lat, lng: p.lng, label: p.name, group: entry.date,
  }));

  return (
    <article id={entry.date} className='scroll-mt-24 relative md:pl-10'>
      {/* timeline dot */}
      <span className={`hidden md:block absolute left-[-7px] top-2 w-3.5 h-3.5 rounded-full ring-4 ring-[#ecf0f3] dark:ring-gray-900 ${isNew ? 'bg-orange-500' : 'bg-[#0071C5]'}`} />

      <div className='flex items-center gap-2'>
        <Link href={dayHref} className='uppercase text-sm tracking-widest text-[#0071C5] hover:underline'>
          {formatDate(entry.date)}
        </Link>
        {isNew && (
          <span className='inline-flex items-center gap-1 text-xs font-semibold text-orange-600 dark:text-orange-400' title='Added since your last visit'>
            <span className='w-2 h-2 rounded-full bg-orange-500 animate-pulse' />
            New
          </span>
        )}
      </div>
      {entry.title && <h2 className='py-2 dark:text-gray-200'>{entry.title}</h2>}
      {entry.story && <p className='py-2 whitespace-pre-line text-gray-700 dark:text-gray-300 leading-relaxed'>{entry.story}</p>}

      {points.length > 0 && (
        <div className='my-4'>
          <DynamicMap points={points} className='h-56 md:h-64' />
        </div>
      )}

      <div className='flex flex-col mt-6'>
        {entry.places.map((place, i) => {
          // Places with nothing but a name are listed compactly, close to each other
          const bare = !place.story && place.media.length === 0;
          const prev = entry.places[i - 1];
          const prevBare = prev && !prev.story && prev.media.length === 0;
          const spacing = i === 0 ? '' : bare && prevBare ? 'mt-1.5' : 'mt-8';
          const placeComments = (place.comments || []).filter((c) => !c.media_id);

          return (
            <section key={place.id} className={spacing}>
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
                  <h3 className={`${bare ? 'text-base font-semibold' : 'text-lg'} dark:text-gray-200 group-hover:text-[#0071C5] group-hover:underline`}>
                    {place.name}
                  </h3>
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
                  <MediaGallery media={place.media} lat={place.lat} lng={place.lng} placeId={place.id} comments={place.comments || []} />
                </div>
              )}
              {/* Bare places only show the comment link when someone has commented, to keep the list tight */}
              {(!bare || placeComments.length > 0) && (
                <div className={bare ? 'pl-6 mt-0.5' : 'mt-3'}>
                  <Comments placeId={place.id} comments={placeComments} />
                </div>
              )}
            </section>
          );
        })}
      </div>
    </article>
  );
};

export default EntryCard;
