/**
 * Reads recording time and GPS location from MP4 / MOV files (iPhone and Android videos)
 * without loading the whole file: only the "moov" metadata box is read.
 *
 * Sources, best first:
 *  - QuickTime metadata keys: com.apple.quicktime.creationdate / com.apple.quicktime.location.ISO6709 (iPhone)
 *  - udta/©xyz location string (Android, older iPhones)
 *  - mvhd creation time (UTC; all cameras)
 */

export interface VideoMeta {
  takenAt: string | null;
  lat: number | null;
  lng: number | null;
}

const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAC_EPOCH_OFFSET = 2082844800; // seconds between 1904-01-01 and 1970-01-01
const CONTAINERS = new Set(['moov', 'trak', 'udta', 'meta', 'mdia', 'minf', 'ilst']);

const fourcc = (v: DataView, o: number) =>
  String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

const readBytes = async (file: Blob, start: number, end: number): Promise<DataView> =>
  new DataView(await file.slice(start, end).arrayBuffer());

/** Parses ISO 6709 strings like "+46.6863+007.8632+512.000/". */
export const parseISO6709 = (s: string): [number, number] | null => {
  const m = s.match(/([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return [lat, lng];
};

/** "2026-12-07T14:03:22+1300" → ISO string. */
const parseAppleDate = (s: string): string | null => {
  const fixed = s.trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const d = new Date(fixed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const decodeText = (v: DataView, start: number, end: number) =>
  new TextDecoder('utf-8').decode(new Uint8Array(v.buffer, v.byteOffset + start, Math.max(0, end - start)));

/** Find the top-level moov box by hopping over box headers. */
const findMoov = async (file: Blob): Promise<DataView | null> => {
  let offset = 0;
  while (offset + 8 <= file.size) {
    const head = await readBytes(file, offset, offset + 16);
    let size = head.getUint32(0);
    const type = fourcc(head, 4);
    let headerSize = 8;
    if (size === 1 && head.byteLength >= 16) {
      size = Number(head.getBigUint64(8));
      headerSize = 16;
    } else if (size === 0) {
      size = file.size - offset;
    }
    if (size < headerSize) return null;
    if (type === 'moov') {
      if (size > MAX_MOOV_BYTES) return null;
      return readBytes(file, offset, offset + size);
    }
    offset += size;
  }
  return null;
};

export const parseMoov = (v: DataView): VideoMeta => {
  let mvhdTime: string | null = null;
  let appleDate: string | null = null;
  let appleLoc: [number, number] | null = null;
  let xyzLoc: [number, number] | null = null;
  let keys: string[] = [];

  const walk = (start: number, end: number, parent: string) => {
    let o = start;
    while (o + 8 <= end) {
      let size = v.getUint32(o);
      const type = fourcc(v, o + 4);
      let header = 8;
      if (size === 1) {
        size = Number(v.getBigUint64(o + 8));
        header = 16;
      } else if (size === 0) {
        size = end - o;
      }
      if (size < header || o + size > end) return;
      const body = o + header;
      const boxEnd = o + size;

      if (type === 'mvhd') {
        const version = v.getUint8(body);
        const secs = version === 1 ? Number(v.getBigUint64(body + 4)) : v.getUint32(body + 4);
        if (secs > MAC_EPOCH_OFFSET) mvhdTime = new Date((secs - MAC_EPOCH_OFFSET) * 1000).toISOString();
      } else if (type === '©xyz') {
        // 2-byte length, 2-byte language, then the ISO 6709 string
        const len = v.getUint16(body);
        xyzLoc = parseISO6709(decodeText(v, body + 4, Math.min(boxEnd, body + 4 + len)));
      } else if (type === 'keys') {
        const count = v.getUint32(body + 4);
        let k = body + 8;
        keys = [];
        for (let i = 0; i < count && k + 8 <= boxEnd; i += 1) {
          const ks = v.getUint32(k);
          if (ks < 8) break;
          keys.push(decodeText(v, k + 8, k + ks));
          k += ks;
        }
      } else if (parent === 'ilst') {
        // Item box type is the 1-based index into "keys"; it holds a "data" box
        const index = v.getUint32(o + 4);
        const key = keys[index - 1];
        if (key && fourcc(v, body + 4) === 'data') {
          const text = decodeText(v, body + 16, body + v.getUint32(body));
          if (key === 'com.apple.quicktime.location.ISO6709') appleLoc = parseISO6709(text);
          if (key === 'com.apple.quicktime.creationdate') appleDate = parseAppleDate(text);
        }
      } else if (CONTAINERS.has(type)) {
        // MP4-style "meta" is a full box (4 extra bytes); QuickTime-style starts straight with children
        let childStart = body;
        if (type === 'meta' && body + 8 <= boxEnd && fourcc(v, body + 4) !== 'hdlr') childStart += 4;
        walk(childStart, boxEnd, type);
      }
      o = boxEnd;
    }
  };

  walk(8, v.byteLength, 'moov');
  const loc: [number, number] | null = appleLoc || xyzLoc;
  return {
    takenAt: appleDate || mvhdTime,
    lat: loc ? loc[0] : null,
    lng: loc ? loc[1] : null,
  };
};

export const readVideoMeta = async (file: Blob): Promise<VideoMeta> => {
  try {
    const moov = await findMoov(file);
    return moov ? parseMoov(moov) : { takenAt: null, lat: null, lng: null };
  } catch {
    return { takenAt: null, lat: null, lng: null };
  }
};
