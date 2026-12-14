import type { NextApiRequest, NextApiResponse } from 'next';
import { getSupabase, isSupabaseConfigured } from '../../../utils/supabase';

/**
 * Location updates from a phone tracker app, so "Where is … now?" stays current
 * in the background (a web page can't track location while closed).
 *
 * GPSLogger (Android), Custom URL, GET:
 *   https://pawelbudnik.com/api/adventures/location/?token=TOKEN&lat=%LAT&lon=%LON&acc=%ACC&time=%TIME
 * OwnTracks (Android/iOS), HTTP mode, URL:
 *   https://pawelbudnik.com/api/adventures/location/?token=TOKEN
 *   (it POSTs JSON: {"_type":"location","lat":..,"lon":..,"acc":..,"tst":..})
 */
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
};

const parseTime = (v: unknown): string | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = num(v);
  // Unix seconds (OwnTracks tst) or an ISO string (GPSLogger %TIME)
  const d = n !== null && /^\d+(\.\d+)?$/.test(String(v)) ? new Date(n * 1000) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const handler = async (req: NextApiRequest, res: NextApiResponse): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isSupabaseConfigured()) { res.status(500).json({ error: 'not configured' }); return; }

  const q = req.query;
  const body = (typeof req.body === 'object' && req.body) || {};
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const token = String(q.token || body.token || bearer || '');

  // OwnTracks also sends non-location messages (e.g. status); acknowledge them with an empty list
  if (body._type && body._type !== 'location') { res.status(200).json([]); return; }

  const lat = num(q.lat ?? body.lat);
  const lng = num(q.lon ?? q.lng ?? body.lon ?? body.lng);
  const acc = num(q.acc ?? q.accuracy ?? body.acc ?? body.accuracy);
  const at = parseTime(q.time ?? q.timestamp ?? body.tst ?? body.time);

  if (!token || lat === null || lng === null) {
    res.status(400).json({ error: 'token, lat and lon are required' });
    return;
  }

  const { data, error } = await getSupabase().rpc('push_location', {
    p_token: token, p_lat: lat, p_lng: lng, p_accuracy: acc, p_at: at,
  });
  if (error) { res.status(500).json({ error: 'could not save' }); return; }
  if (!data) { res.status(403).json({ error: 'unknown token' }); return; }
  // OwnTracks expects a JSON array in reply
  res.status(200).json(body._type ? [] : { ok: true });
};

export default handler;
