/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useState } from 'react';
import { AiOutlineClose, AiOutlineLeft, AiOutlineRight } from 'react-icons/ai';
import { BsPlayFill } from 'react-icons/bs';
import {
  Comment, Media, formatTime, mediaUrl, thumbUrl,
} from '../../utils/adventures';
import Comments from './Comments';

interface Props {
  lat?: number;
  lng?: number;
  media: Media[];
  placeId?: string;
  comments?: Comment[]; // all comments of the place; the ones with media_id belong to a photo/video
}

const MediaGallery = ({ media, lat, lng, placeId, comments = [] }: Props): JSX.Element | null => {
  const [open, setOpen] = useState<number | null>(null);

  const close = useCallback(() => setOpen(null), []);
  const step = useCallback(
    (delta: number) => setOpen((i) => (i === null ? i : (i + delta + media.length) % media.length)),
    [media.length],
  );

  // Opened from a "replied to your comment" notification on a photo/video
  useEffect(() => {
    const target = window.location.hash.match(/^#c-([0-9a-f-]{36})$/)?.[1];
    const c = target && comments.find((x) => x.id === target);
    const index = c && c.media_id ? media.findIndex((x) => x.id === c.media_id) : -1;
    if (index >= 0) setOpen(index);
  }, [comments, media]);

  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return;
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
            {/* Grids load small thumbnails; the full photo/video only loads when opened */}
            {thumbUrl(m) ? (
              <img
                src={thumbUrl(m) as string}
                alt={m.caption || ''}
                loading='lazy'
                className={`w-full h-full object-cover hover:scale-105 ease-in duration-300 ${single ? 'max-h-[480px]' : ''}`}
              />
            ) : (
              <div className={`w-full bg-gray-800 ${single ? 'aspect-video' : 'h-full'}`} />
            )}
            {m.type === 'video' && (
              <div className='absolute inset-0 flex items-center justify-center bg-black/20 pointer-events-none'>
                <BsPlayFill className='text-white text-5xl drop-shadow-lg' />
              </div>
            )}
            {comments.some((c) => c.media_id === m.id && !c.parent_id) && (
              <span className='absolute bottom-1.5 right-1.5 text-xs bg-black/60 text-white rounded-full px-2 py-0.5'>
                💬 {comments.filter((c) => c.media_id === m.id && !c.parent_id).length}
              </span>
            )}
          </div>
        ))}
      </div>

      {current && (
        <div className='fixed inset-0 z-[200] bg-black/90 flex justify-center overflow-y-auto' onClick={close}>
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
          <figure className='max-w-[92vw] my-auto py-16 flex flex-col items-center' onClick={(e) => e.stopPropagation()}>
            {current.type === 'image' ? (
              <img src={mediaUrl(current.path)} alt={current.caption || ''} className='max-w-[92vw] max-h-[75vh] object-contain' />
            ) : (
              <video
                key={current.id}
                src={mediaUrl(current.path)}
                poster={thumbUrl(current) || undefined}
                controls
                autoPlay
                playsInline
                preload='metadata'
                className='max-w-[92vw] max-h-[75vh]'
              />
            )}
            {(current.caption || current.taken_at) && (
              <figcaption className='text-gray-200 text-sm mt-3 text-center'>
                {current.taken_at && <span className='text-gray-400'>{formatTime(current.taken_at, lat, lng)}</span>}
                {current.taken_at && current.caption && ' · '}
                {current.caption}
              </figcaption>
            )}
            {placeId && (
              <div className='w-full max-w-md mt-4 self-center'>
                <Comments
                  key={current.id}
                  placeId={placeId}
                  mediaId={current.id}
                  comments={comments.filter((c) => c.media_id === current.id)}
                  dark
                />
              </div>
            )}
          </figure>
        </div>
      )}
    </>
  );
};

export default MediaGallery;
