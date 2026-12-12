import type { UploadProgress } from '../../../utils/dayUpload';

interface Props {
  progress: UploadProgress | null;
}

const phaseLabel: Record<UploadProgress['phase'], string> = {
  reading: 'Reading',
  uploading: 'Uploading',
  saving: 'Saving',
  done: 'Done',
};

/** Fixed bar at the bottom of the screen while photos/videos upload. */
const UploadStatusBar = ({ progress }: Props): JSX.Element | null => {
  if (!progress || progress.phase === 'done') return null;
  const pct = Math.round(progress.overall * 100);
  const filePct = Math.round(progress.fraction * 100);

  return (
    <div className='fixed bottom-0 left-0 right-0 z-[150] bg-white dark:bg-gray-800 shadow-[0_-4px_20px_rgba(0,0,0,0.15)] px-4 pt-3 pb-4'>
      <div className='max-w-[960px] mx-auto'>
        <div className='flex justify-between items-baseline gap-3 text-sm dark:text-gray-200'>
          <span className='font-semibold'>
            {phaseLabel[progress.phase]} {progress.index + 1} of {progress.total}
          </span>
          <span className='font-semibold text-[#0071C5]'>{pct}%</span>
        </div>
        <div className='h-2.5 mt-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden'>
          <div className='h-full bg-[#0071C5] transition-[width] duration-200' style={{ width: `${pct}%` }} />
        </div>
        <p className='text-xs text-gray-500 dark:text-gray-400 mt-1.5 truncate'>
          {progress.fileName}
          {progress.phase === 'uploading' && ` · ${filePct}%`}
          {' · keep this screen open'}
        </p>
      </div>
    </div>
  );
};

export default UploadStatusBar;
