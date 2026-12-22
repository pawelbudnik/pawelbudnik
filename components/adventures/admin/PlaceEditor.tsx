/* eslint-disable @next/next/no-img-element */
import { useRef } from 'react';
import { AiOutlineArrowDown, AiOutlineArrowUp, AiOutlineDelete } from 'react-icons/ai';
import { HiOutlineLocationMarker } from 'react-icons/hi';
import {
  Comment, Media, Place, formatTime, thumbUrl,
} from '../../../utils/adventures';

interface Props {
  place: Place;
  index: number;
  total: number;
  busy: boolean;
  onUpdate: (fields: Partial<Pick<Place, 'name' | 'story'>>) => void;
  onDelete: () => void;
  onMove: (delta: number) => void;
  onUpload: (files: File[]) => void;
  onUpdateMedia: (media: Media, fields: Partial<Pick<Media, 'caption'>>) => void;
  onDeleteMedia: (media: Media) => void;
  onDeleteComment: (comment: Comment) => void;
}

const iconBtn = 'p-2 rounded-lg shadow-none bg-none bg-transparent text-gray-500 hover:text-[#0071C5] hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30';

const PlaceEditor = ({
  place, index, total, busy, onUpdate, onDelete, onMove, onUpload, onUpdateMedia, onDeleteMedia, onDeleteComment,
}: Props): JSX.Element => {
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <div
      className='rounded-xl bg-white dark:bg-gray-800 shadow-lg shadow-gray-300 dark:shadow-none p-4'
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) onUpload(Array.from(e.dataTransfer.files));
      }}
    >
      <div className='flex items-start gap-2'>
        <HiOutlineLocationMarker className='text-[#0071C5] mt-2.5 shrink-0' />
        <div className='flex-1 min-w-0'>
          <input
            key={`name-${place.id}-${place.name}`}
            defaultValue={place.name}
            onBlur={(e) => e.target.value.trim() && e.target.value !== place.name && onUpdate({ name: e.target.value.trim() })}
            className='w-full font-bold text-lg bg-transparent dark:text-gray-200 border-b border-transparent focus:border-[#0071C5] outline-none py-1'
          />
          <p className='text-xs text-gray-500 dark:text-gray-400'>
            {place.arrived_at && `${formatTime(place.arrived_at, place.lat, place.lng)}${place.left_at && place.left_at !== place.arrived_at ? ` – ${formatTime(place.left_at, place.lat, place.lng)}` : ''} · `}
            from {place.source === 'timeline' ? 'Timeline' : place.source === 'photo' ? 'photo GPS' : 'manual'}
            {' · '}{place.lat.toFixed(4)}, {place.lng.toFixed(4)}
          </p>
        </div>
        <div className='flex shrink-0'>
          <button aria-label='Move up' className={iconBtn} disabled={busy || index === 0} onClick={() => onMove(-1)}><AiOutlineArrowUp /></button>
          <button aria-label='Move down' className={iconBtn} disabled={busy || index === total - 1} onClick={() => onMove(1)}><AiOutlineArrowDown /></button>
          <button
            aria-label='Delete place'
            className={`${iconBtn} hover:!text-red-600`}
            disabled={busy}
            onClick={() => window.confirm(`Remove "${place.name}" and its ${place.media.length} photo(s)/video(s)?`) && onDelete()}
          >
            <AiOutlineDelete />
          </button>
        </div>
      </div>

      <textarea
        key={`story-${place.id}`}
        defaultValue={place.story || ''}
        placeholder='A little story about this place (optional)'
        rows={2}
        onBlur={(e) => e.target.value !== (place.story || '') && onUpdate({ story: e.target.value })}
        className='w-full mt-3 p-2 rounded-lg bg-gray-50 dark:bg-gray-900 dark:text-gray-200 border border-gray-200 dark:border-gray-700 focus:border-[#0071C5] outline-none text-sm'
      />

      <div className='grid grid-cols-3 sm:grid-cols-4 gap-2 mt-3'>
        {place.media.map((m) => (
          <div key={m.id} className='relative group'>
            <div className='aspect-square rounded-lg overflow-hidden bg-gray-200 dark:bg-gray-900'>
              {m.type === 'image'
                ? <img src={thumbUrl(m) as string} alt='' loading='lazy' className='w-full h-full object-contain' />
                : thumbUrl(m)
                  ? <img src={thumbUrl(m) as string} alt='' loading='lazy' className='w-full h-full object-contain' />
                  : <div className='w-full h-full bg-gray-800 flex items-center justify-center text-white text-xs'>▶ video</div>}
            </div>
            <button
              aria-label='Delete'
              disabled={busy}
              onClick={() => window.confirm('Delete this file?') && onDeleteMedia(m)}
              className='absolute top-1 right-1 p-1.5 rounded-full shadow-none bg-none bg-black/60 text-white opacity-80 hover:opacity-100'
            >
              <AiOutlineDelete size={14} />
            </button>
            <input
              key={`cap-${m.id}`}
              defaultValue={m.caption || ''}
              placeholder='Caption'
              onBlur={(e) => e.target.value !== (m.caption || '') && onUpdateMedia(m, { caption: e.target.value })}
              className='w-full mt-1 text-xs bg-transparent dark:text-gray-300 border-b border-transparent focus:border-[#0071C5] outline-none'
            />
          </div>
        ))}
        <button
          disabled={busy}
          onClick={() => fileInput.current?.click()}
          className='aspect-square rounded-lg shadow-none bg-none bg-transparent border-2 border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-[#0071C5] hover:text-[#0071C5] text-xs normal-case flex flex-col items-center justify-center p-2'
        >
          <span className='text-2xl leading-none'>+</span>
          Photos / videos
        </button>
        <input
          ref={fileInput}
          type='file'
          accept='image/*,video/*'
          multiple
          className='hidden'
          onChange={(e) => {
            if (e.target.files?.length) onUpload(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
      </div>

      {(place.comments || []).length > 0 && (
        <div className='mt-4 border-t border-gray-100 dark:border-gray-700 pt-3'>
          <p className='text-xs uppercase tracking-widest text-gray-500 mb-2'>Visitor comments</p>
          <ul className='flex flex-col gap-2'>
            {(place.comments || []).map((c) => (
              <li key={c.id} className='flex gap-2 items-start text-sm cursor-default'>
                <div className='flex-1 min-w-0'>
                  <p className='text-xs text-gray-500 dark:text-gray-400'>
                    <b className='text-gray-700 dark:text-gray-200'>{c.name}</b>
                    {c.media_id && ' · on a photo/video'}
                    {' · '}{new Date(c.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                  </p>
                  <p className='whitespace-pre-line dark:text-gray-300'>{c.body}</p>
                </div>
                <button
                  aria-label='Delete comment'
                  disabled={busy}
                  className={`${iconBtn} hover:!text-red-600`}
                  onClick={() => window.confirm(`Delete this comment by ${c.name}?`) && onDeleteComment(c)}
                >
                  <AiOutlineDelete />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default PlaceEditor;
