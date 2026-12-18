/**
 * A visitor's identity in this browser, without an account: a random key sent
 * with their comments, so they can be told when the blogger replies.
 */
const KEY = 'adventures.visitorKey';
const SEEN = 'adventures.seenReplies';

const randomKey = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

/** The visitor key, created on first use (i.e. when they first comment). */
export const getVisitorKey = (create = false): string | null => {
  try {
    let key = localStorage.getItem(KEY);
    if (!key && create) {
      key = randomKey();
      localStorage.setItem(KEY, key);
    }
    return key;
  } catch {
    return null;
  }
};

export const seenReplies = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN) || '[]'));
  } catch {
    return new Set();
  }
};

export const markRepliesSeen = (ids: string[]): void => {
  try {
    const all = seenReplies();
    ids.forEach((id) => all.add(id));
    localStorage.setItem(SEEN, JSON.stringify(Array.from(all).slice(-500)));
  } catch {
    // private mode: nothing to remember
  }
};
