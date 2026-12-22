import exifr from 'exifr';
import { getSupabase } from './supabase';
import { MEDIA_BASE, mediaUrl } from './adventures';
import type { MediaType } from './adventures';
import { readVideoMeta } from './videoMeta';

export interface PreparedMedia {
  blob: Blob;
  thumb: Blob | null; // ~640px JPEG shown in grids (a frame for videos)
  fingerprint: string | null; // SHA-256 of the original file, to spot duplicates
  type: MediaType;
  ext: string;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  lat: number | null;
  lng: number | null;
}

const MAX_IMAGE_SIDE = 2400;
const THUMB_SIDE = 640;

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality));

/** Draw a source into a canvas no larger than maxSide. */
const drawScaled = (source: CanvasImageSource, w: number, h: number, maxSide: number): HTMLCanvasElement => {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/** A still frame from a video, for its poster/thumbnail. */
const videoFrame = (file: File): Promise<Blob | null> => new Promise((resolve) => {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  let settled = false;
  const finish = (b: Blob | null) => { if (settled) return; settled = true; URL.revokeObjectURL(url); resolve(b); };
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
  v.onseeked = () => {
    if (!v.videoWidth) { finish(null); return; }
    toJpeg(drawScaled(v, v.videoWidth, v.videoHeight, THUMB_SIDE), 0.75).then(finish, () => finish(null));
  };
  v.onerror = () => finish(null);
  setTimeout(() => finish(null), 15000);
  v.src = url;
});
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // keeps uploads quick; the media service accepts up to 60 MB

const readExif = async (file: File) => {
  try {
    const data = await exifr.parse(file, { gps: true, pick: ['DateTimeOriginal', 'CreateDate', 'latitude', 'longitude'] });
    const date: Date | undefined = data?.DateTimeOriginal || data?.CreateDate;
    return {
      takenAt: date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
      lat: typeof data?.latitude === 'number' ? data.latitude : null,
      lng: typeof data?.longitude === 'number' ? data.longitude : null,
    };
  } catch {
    return { takenAt: null, lat: null, lng: null };
  }
};

/** Resize to at most 2400px and re-encode as JPEG. Re-encoding also strips EXIF (incl. GPS) from the public file. */
const resizeImage = async (file: File): Promise<{ blob: Blob; thumb: Blob; width: number; height: number }> => {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const full = drawScaled(bitmap, bitmap.width, bitmap.height, MAX_IMAGE_SIDE);
  const small = drawScaled(bitmap, bitmap.width, bitmap.height, THUMB_SIDE);
  bitmap.close();
  const [blob, thumb] = await Promise.all([toJpeg(full, 0.85), toJpeg(small, 0.75)]);
  return { blob, thumb, width: full.width, height: full.height };
};

const videoSize = (file: File): Promise<{ width: number | null; height: number | null }> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      resolve({ width: v.videoWidth || null, height: v.videoHeight || null });
      URL.revokeObjectURL(url);
    };
    v.onerror = () => {
      resolve({ width: null, height: null });
      URL.revokeObjectURL(url);
    };
    v.src = url;
  });

/** SHA-256 of the original file (hex); null when the browser can't hash it. */
const fingerprintOf = async (file: File): Promise<string | null> => {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
};

export const prepareMedia = async (file: File): Promise<PreparedMedia> => {
  const prepared = await prepareMediaInner(file);
  return { ...prepared, fingerprint: await fingerprintOf(file) };
};

const prepareMediaInner = async (file: File): Promise<Omit<PreparedMedia, 'fingerprint'>> => {
  if (file.type.startsWith('video/')) {
    if (file.size > MAX_VIDEO_BYTES) {
      throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(0)} MB; the limit is 50 MB. Trim or compress it first.`);
    }
    const [{ width, height }, meta, thumb] = await Promise.all([videoSize(file), readVideoMeta(file), videoFrame(file)]);
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
    return {
      blob: file, thumb, type: 'video', ext, width, height,
      takenAt: meta.takenAt || (file.lastModified ? new Date(file.lastModified).toISOString() : null),
      lat: meta.lat,
      lng: meta.lng,
    };
  }
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    throw new Error(`${file.name} is not a photo or video.`);
  }
  const exif = await readExif(file);
  let resized: { blob: Blob; thumb: Blob; width: number; height: number };
  try {
    resized = await resizeImage(file);
  } catch {
    throw new Error(`${file.name} could not be read by this browser (HEIC photos work in Safari, or export as JPEG).`);
  }
  return { ...resized, type: 'image', ext: 'jpg', ...exif };
};

const authToken = async (): Promise<string> => {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('you are signed out. Sign in again and retry.');
  return token;
};

/** Delete files from the media service (ignores ones that are already gone). */
export const deleteFromStorage = async (paths: (string | null | undefined)[]): Promise<void> => {
  const list = paths.filter((p): p is string => Boolean(p));
  if (!list.length) return;
  const token = await authToken();
  await Promise.all(list.map((p) => fetch(mediaUrl(p), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined)));
};

export const MEDIA_SERVICE = MEDIA_BASE;
