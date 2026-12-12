/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useState } from 'react';
import { AiOutlineClose, AiOutlineLeft, AiOutlineRight } from 'react-icons/ai';
import { BsPlayFill } from 'react-icons/bs';
import { Media, formatTime, mediaUrl } from '../../utils/adventures';

interface Props {
  lat?: number;
  lng?: number;
  media: Media[];
}

const MediaGallery = ({ media, lat, lng }: Props): JSX.Element | null => {
  const [open, setOpen] = useState<number | null>(null);

  const close = useCallback(() => setOpen(null), []);
  const step = useCallback(
    (delta: number) => setOpen((i) => (i === null ? i : (i + delta + media.length) % media.length)),
    [media.length],
  );

  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, close, step]);

  if (!media.length) return null;

  const single = media.length === 1;
  const current = open !== null ? media[open] : null;

  return (
    <>
      <div className={`grid gap-2 ${single ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {media.map((m, i) => (
          <div
            key={m.id}
            onClick={() => setOpen(i)}
            className={`relative cursor-pointer overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800 ${single ? 'max-h-[480px]' : 'aspect-square'}`}
          >
            {m.type === 'image' ? (
              <img
                src={mediaUrl(m.path)}
                alt={m.caption || ''}
                loading='lazy'
                className='w-full h-full object-cover hover:scale-105 ease-in duration-300'
              />
            ) : (
              <>
                <video src={`${mediaUrl(m.path)}#t=0.1`} preload='metadata' muted playsInline className='w-full h-full object-cover' />
                <div className='absolute inset-0 flex items-center justify-center bg-black/20'>
                  <BsPlayFill className='text-white text-5xl drop-shadow-lg' />
                </div>
              </>
            )}
          </div>
        ))}
      </div>

      {current && (
        <div className='fixed inset-0 z-[200] bg-black/90 flex items-center justify-center' onClick={close}>
          <button
            aria-label='Close'
            className='absolute top-4 right-4 p-3 rounded-full shadow-none bg-white/10 hover:bg-white/20 bg-none'
            onClick={close}
          >
            <AiOutlineClose size={22} />
          </button>
          {media.length > 1 && (
            <>
              <button
                aria-label='Previous'
                className='absolute left-2 md:left-6 p-3 rounded-full shadow-none bg-white/10 hover:bg-white/20 bg-none'
                onClick={(e) => { e.stopPropagation(); step(-1); }}
              >
                <AiOutlineLeft size={22} />
              </button>
              <button
                aria-label='Next'
                className='absolute right-2 md:right-6 p-3 rounded-full shadow-none bg-white/10 hover:bg-white/20 bg-none'
                onClick={(e) => { e.stopPropagation(); step(1); }}
              >
                <AiOutlineRight size={22} />
              </button>
            </>
          )}
          <figure className='max-w-[92vw] max-h-[88vh] flex flex-col items-center' onClick={(e) => e.stopPropagation()}>
            {current.type === 'image' ? (
              <img src={mediaUrl(current.path)} alt={current.caption || ''} className='max-w-[92vw] max-h-[82vh] object-contain' />
            ) : (
              <video key={current.id} src={mediaUrl(current.path)} controls autoPlay playsInline className='max-w-[92vw] max-h-[82vh]' />
            )}
            {(current.caption || current.taken_at) && (
              <figcaption className='text-gray-200 text-sm mt-3 text-center'>
                {current.taken_at && <span className='text-gray-400'>{formatTime(current.taken_at, lat, lng)}</span>}
                {current.taken_at && current.caption && ' · '}
                {current.caption}
              </figcaption>
            )}
          </figure>
        </div>
      )}
    </>
  );
};

export default MediaGallery;
