/* eslint-disable @next/next/no-img-element */
import { TouchEvent, useCallback, useEffect, useRef, useState } from 'react';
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
  const touchStart = useRef<{ x: number; y: number } | null>(null);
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

  // Swipe left/right on a photo to move between items (not on video controls or the comment form)
  const onTouchStart = (e: TouchEvent) => {
    const t = e.target as HTMLElement;
    touchStart.current = media.length > 1 && !t.closest('video, input, textarea, button')
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
      : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  };

  if (!media.length) return null;

  const single = media.length === 1;
  const current = open !== null ? media[open] : null;

  return (
    <>
      <div className={`grid gap-2 ${single ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {media.map((m, i) => (
          <div key={m.id} className='min-w-0 cursor-pointer' onClick={() => setOpen(i)}>
          <div
            className={`relative overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800 ${single ? 'max-h-[480px]' : 'aspect-square'}`}
          >
            {/* Grids load small thumbnails; the full photo/video only loads when opened */}
            {thumbUrl(m) ? (
              <img
                src={thumbUrl(m) as string}
                alt={m.caption || ''}
                loading='lazy'
                className={`w-full h-full object-contain hover:scale-105 ease-in duration-300 ${single ? 'max-h-[480px]' : ''}`}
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
          {/* One line here; the whole caption shows when the photo/video is opened */}
          {m.caption && (
            <p className='mt-1 text-xs text-gray-600 dark:text-gray-400 truncate' title={m.caption}>{m.caption}</p>
          )}
          </div>
        ))}
      </div>

      {current && (
        <div
          className='fixed inset-0 z-[200] bg-black/90 flex justify-center overflow-y-auto'
          onClick={close}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          {/* Top bar: position on the left, close on the right; arrows sit at mid-height on the sides */}
          {media.length > 1 && (
            <span className='fixed top-5 left-4 z-10 text-sm text-gray-300 bg-black/50 rounded-full px-3 py-1 pointer-events-none'>
              {(open ?? 0) + 1} / {media.length}
            </span>
          )}
          <button
            aria-label='Close'
            className='fixed top-3 right-3 z-10 p-3 rounded-full shadow-none bg-none bg-black/50 hover:bg-black/70 md:bg-white/10 md:hover:bg-white/20 text-white'
            onClick={close}
          >
            <AiOutlineClose size={22} />
          </button>
          {media.length > 1 && (
            <>
              <button
                aria-label='Previous'
                className='fixed top-1/2 -translate-y-1/2 z-10 p-2.5 md:p-3 rounded-full shadow-none bg-none bg-black/50 hover:bg-black/70 md:bg-white/10 md:hover:bg-white/20 text-white left-1.5 md:left-6'
                onClick={(e) => { e.stopPropagation(); step(-1); }}
              >
                <AiOutlineLeft size={22} />
              </button>
              <button
                aria-label='Next'
                className='fixed top-1/2 -translate-y-1/2 z-10 p-2.5 md:p-3 rounded-full shadow-none bg-none bg-black/50 hover:bg-black/70 md:bg-white/10 md:hover:bg-white/20 text-white right-1.5 md:right-6'
                onClick={(e) => { e.stopPropagation(); step(1); }}
              >
                <AiOutlineRight size={22} />
              </button>
            </>
          )}
          <figure className='max-w-[92vw] md:max-w-[84vw] my-auto pt-20 pb-16 flex flex-col items-center' onClick={(e) => e.stopPropagation()}>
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
              <figcaption className='text-gray-200 text-sm mt-3 text-center max-w-xl whitespace-pre-line break-words'>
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
