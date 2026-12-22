/**
 * Uploads to the media service that survive bad connections:
 * - stalled transfers are aborted and retried (no endless spinning)
 * - files over 8 MB go up in 5 MiB parts; parts already sent are never resent
 * - errors say whether retrying makes sense
 */
import { getSupabase } from './supabase';
import { mediaUrl } from './adventures';

export class UploadError extends Error {
  retryable: boolean;

  status: number;

  constructor(message: string, retryable: boolean, status = 0) {
    super(message);
    this.retryable = retryable;
    this.status = status;
  }
}

/** Network trouble, timeouts, server hiccups and expired sign-ins are worth retrying. */
export const isRetryable = (e: unknown): boolean => {
  if (e instanceof UploadError) return e.retryable;
  const msg = String((e as Error)?.message || e);
  return /fetch|network|load failed|timeout|timed out|offline|connection|ECONN|503|502|504/i.test(msg);
};

const PART_SIZE = 5 * 1024 * 1024; // R2 minimum; all parts but the last must be equal
const MULTIPART_FROM = 8 * 1024 * 1024;
const STALL_MS = 45000; // no bytes moving for this long → give up this attempt

const token = async (): Promise<string> => {
  const { data } = await getSupabase().auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new UploadError('Signed out. Sign in again and the upload continues.', true, 401);
  return t;
};

const send = (
  method: string,
  url: string,
  body: Blob | string | null,
  headers: Record<string, string>,
  onProgress?: (loaded: number) => void,
) => new Promise<string>((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  let stallTimer = 0;
  const armStall = () => {
    window.clearTimeout(stallTimer);
    stallTimer = window.setTimeout(() => xhr.abort(), STALL_MS);
  };
  xhr.open(method, url);
  Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
  xhr.upload.onprogress = (e) => { armStall(); onProgress?.(e.loaded); };
  xhr.onprogress = armStall;
  xhr.onload = () => {
    window.clearTimeout(stallTimer);
    const s = xhr.status;
    if (s >= 200 && s < 300) { resolve(xhr.responseText); return; }
    const detail = xhr.responseText && xhr.responseText.length < 200 ? xhr.responseText : `HTTP ${s}`;
    if (s === 401) reject(new UploadError('Signed out. Sign in again and the upload continues.', true, s));
    else if (s === 409) reject(new UploadError('Already exists', false, s));
    else if (s === 410) reject(new UploadError(detail, true, s));
    else if (s === 408 || s === 429 || s >= 500) reject(new UploadError(`Server busy (${detail})`, true, s));
    else reject(new UploadError(detail, false, s));
  };
  xhr.onerror = () => { window.clearTimeout(stallTimer); reject(new UploadError('No connection', true)); };
  xhr.onabort = () => reject(new UploadError('Connection stalled', true));
  armStall();
  xhr.send(body);
});

export interface MultipartState {
  uploadId: string;
  parts: { partNumber: number; etag: string }[];
}

/**
 * Put one file at `key`. Big files use resumable parts: `state` (if given) is the
 * progress from an earlier attempt, and `saveState` is called after every part
 * so the caller can persist it. "Already exists" counts as success (an earlier
 * attempt got through but its answer was lost).
 */
export const putFile = async (
  key: string,
  blob: Blob,
  contentType: string,
  onProgress: (fraction: number) => void,
  state: MultipartState | null,
  saveState: (s: MultipartState | null) => Promise<void>,
): Promise<void> => {
  const url = mediaUrl(key);
  try {
    if (blob.size < MULTIPART_FROM) {
      await send('PUT', url, blob, { Authorization: `Bearer ${await token()}`, 'Content-Type': contentType }, (l) => onProgress(l / blob.size));
      return;
    }

    let current = state;
    if (!current) {
      const res = await send('POST', `${url}?uploads`, null, { Authorization: `Bearer ${await token()}`, 'Content-Type': contentType });
      current = { uploadId: JSON.parse(res).uploadId, parts: [] };
      await saveState(current);
    }
    const count = Math.ceil(blob.size / PART_SIZE);
    const doneBytes = () => current!.parts.reduce((n, p) => n + Math.min(PART_SIZE, blob.size - (p.partNumber - 1) * PART_SIZE), 0);
    for (let n = 1; n <= count; n += 1) {
      if (current.parts.some((p) => p.partNumber === n)) continue;
      const chunk = blob.slice((n - 1) * PART_SIZE, Math.min(n * PART_SIZE, blob.size));
      const base = doneBytes();
      try {
        const res = await send(
          'PUT',
          `${url}?uploadId=${encodeURIComponent(current.uploadId)}&partNumber=${n}`,
          chunk,
          { Authorization: `Bearer ${await token()}` },
          (l) => onProgress((base + l) / blob.size),
        );
        const part = JSON.parse(res);
        current = { ...current, parts: [...current.parts, { partNumber: part.partNumber, etag: part.etag }] };
        await saveState(current);
      } catch (e) {
        if (e instanceof UploadError && e.status === 410) await saveState(null); // session lost: start over next time
        throw e;
      }
    }
    await send(
      'POST',
      `${url}?uploadId=${encodeURIComponent(current.uploadId)}`,
      JSON.stringify({ parts: [...current.parts].sort((a, b) => a.partNumber - b.partNumber) }),
      { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    );
    await saveState(null);
  } catch (e) {
    if (e instanceof UploadError && e.status === 409) return;
    throw e;
  }
};
