/**
 * Spot photos/videos that were already uploaded (or are already waiting in the
 * upload queue, or picked twice). Files uploaded since 22 Dec 2026 carry a
 * fingerprint of the original; older ones are matched by capture time, type
 * and size, which come out identical for the same original.
 */
import type { PreparedMedia } from './media';
import { getSupabase } from './supabase';
import { myUserId } from './adventures';
import { queuedFingerprints } from './uploadQueue';

export type DuplicateReason = 'uploaded' | 'queued' | 'picked twice';

interface Known {
  fingerprint: string | null;
  taken_at: string | null;
  type: string;
  width: number | null;
  height: number | null;
}

const sameMoment = (a: string | null, b: string | null) => Boolean(a && b && new Date(a).getTime() === new Date(b).getTime());

export const findDuplicates = async (files: (PreparedMedia | null)[]): Promise<(DuplicateReason | null)[]> => {
  const [known, queued] = await Promise.all([
    (async () => {
      const { data } = await getSupabase().from('media')
        .select('fingerprint, taken_at, type, width, height, places!inner(entries!inner(user_id))')
        .eq('places.entries.user_id', await myUserId());
      return (data as unknown as Known[]) || [];
    })().catch(() => [] as Known[]),
    queuedFingerprints(),
  ]);
  const fingerprints = new Set(known.map((k) => k.fingerprint).filter(Boolean));
  const seen = new Set<string>();

  return files.map((p) => {
    if (!p) return null;
    if (p.fingerprint) {
      if (fingerprints.has(p.fingerprint)) return 'uploaded';
      if (queued.has(p.fingerprint)) return 'queued';
      if (seen.has(p.fingerprint)) return 'picked twice';
      seen.add(p.fingerprint);
    }
    const looksSame = known.some((k) => !k.fingerprint && k.type === p.type && sameMoment(k.taken_at, p.takenAt)
      && k.width === p.width && k.height === p.height);
    return looksSame ? 'uploaded' : null;
  });
};

export const duplicateLabel = (r: DuplicateReason): string => (
  r === 'uploaded' ? 'Already uploaded' : r === 'queued' ? 'Already waiting to upload' : 'Picked twice'
);
