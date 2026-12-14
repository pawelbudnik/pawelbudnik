import exifr from 'exifr';
import { getSupabase, MEDIA_BUCKET } from './supabase';
import type { MediaType } from './adventures';
import { readVideoMeta } from './videoMeta';

export interface PreparedMedia {
  blob: Blob;
  type: MediaType;
  ext: string;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  lat: number | null;
  lng: number | null;
}

const MAX_IMAGE_SIDE = 2400;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // Supabase free-tier per-file limit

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
const resizeImage = async (file: File): Promise<{ blob: Blob; width: number; height: number }> => {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', 0.85));
  return { blob, width, height };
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

export const prepareMedia = async (file: File): Promise<PreparedMedia> => {
  if (file.type.startsWith('video/')) {
    if (file.size > MAX_VIDEO_BYTES) {
      throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(0)} MB; the limit is 50 MB. Trim or compress it first.`);
    }
    const [{ width, height }, meta] = await Promise.all([videoSize(file), readVideoMeta(file)]);
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
    return {
      blob: file, type: 'video', ext, width, height,
      takenAt: meta.takenAt || (file.lastModified ? new Date(file.lastModified).toISOString() : null),
      lat: meta.lat,
      lng: meta.lng,
    };
  }
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    throw new Error(`${file.name} is not a photo or video.`);
  }
  const exif = await readExif(file);
  let resized: { blob: Blob; width: number; height: number };
  try {
    resized = await resizeImage(file);
  } catch {
    throw new Error(`${file.name} could not be read by this browser (HEIC photos work in Safari, or export as JPEG).`);
  }
  return { ...resized, type: 'image', ext: 'jpg', ...exif };
};

/** PUT a blob into storage with upload progress (supabase-js has no progress callback). */
const xhrUpload = (url: string, blob: Blob, headers: Record<string, string>, onProgress?: (loaded: number, total: number) => void) =>
  new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : blob.size);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { resolve(); return; }
      let msg = `upload failed (HTTP ${xhr.status})`;
      try { msg = JSON.parse(xhr.responseText).message || msg; } catch { /* keep default */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('upload failed: network error. Check your connection and try again.'));
    xhr.send(blob);
  });

export const uploadToStorage = async (
  prepared: PreparedMedia,
  date: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<string> => {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const contentType = prepared.blob.type || (prepared.type === 'video' ? 'video/mp4' : 'image/jpeg');
  const sb = getSupabase();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token || !data.session) throw new Error('you are signed out. Sign in again and retry.');
  // Each blogger uploads into a folder named after their user id (enforced by storage policies)
  const path = `${data.session.user.id}/${date}/${id}.${prepared.ext}`;
  await xhrUpload(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${MEDIA_BUCKET}/${path}`,
    prepared.blob,
    {
      Authorization: `Bearer ${token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
      'Content-Type': contentType,
      'cache-control': 'max-age=31536000',
      'x-upsert': 'false',
    },
    onProgress,
  );
  return path;
};
