import type { ServerResponse } from 'http';
import {
  Blogger, Entry, blogPath, dayPath, formatDate, formatTime, mediaUrl, rssPath, thumbUrl,
} from './adventures';

export const SITE = 'https://pawelbudnik.com';
const MAX_ITEMS = 50;
const MAX_PHOTOS_PER_PLACE = 6;

const xml = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const paragraphs = (s: string) => s.split(/\n{2,}/).map((p) => `<p>${html(p).replace(/\n/g, '<br/>')}</p>`).join('');
const cdata = (s: string) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

/** Full HTML of one day, so feed readers can show it without opening the site. */
const dayHtml = (e: Entry, dayUrl: string): string => {
  const parts: string[] = [];
  if (e.story) parts.push(paragraphs(e.story));
  e.places.forEach((p) => {
    const time = p.arrived_at
      ? ` <small>${formatTime(p.arrived_at, p.lat, p.lng)}${p.left_at && p.left_at !== p.arrived_at ? `–${formatTime(p.left_at, p.lat, p.lng)}` : ''}</small>`
      : '';
    parts.push(`<h3>📍 ${html(p.name)}${time}</h3>`);
    if (p.story) parts.push(paragraphs(p.story));
    const images = p.media.filter((m) => m.type === 'image').slice(0, MAX_PHOTOS_PER_PLACE);
    // Feed readers re-download feeds often: send thumbnails, linked to the full photo
    images.forEach((m) => parts.push(`<p><a href="${mediaUrl(m.path)}"><img src="${thumbUrl(m)}" alt="${html(m.caption || p.name)}" style="max-width:100%"/></a>${m.caption ? `<br/><em>${html(m.caption)}</em>` : ''}</p>`));
    const more = p.media.length - images.length;
    if (more > 0) {
      parts.push(`<p><a href="${dayUrl}">+ ${more} more ${more === 1 ? 'photo/video' : 'photos/videos'} on the site</a></p>`);
    }
  });
  return parts.join('\n');
};

export const buildFeed = (blogger: Blogger, entries: Entry[]): string => {
  const items = entries.slice(0, MAX_ITEMS).map((e) => {
    const url = `${SITE}${dayPath(blogger.handle, e.date)}/`;
    const title = e.title ? `${e.title} (${formatDate(e.date)})` : formatDate(e.date);
    const firstImage = e.places.flatMap((p) => p.media).find((m) => m.type === 'image');
    // Published at noon New Zealand time on the day (stable, so readers don't show items as new again)
    const pubDate = new Date(`${e.date}T12:00:00+13:00`).toUTCString();
    return `    <item>
      <title>${xml(title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${cdata(dayHtml(e, url))}</description>${firstImage ? `
      <enclosure url="${xml(thumbUrl(firstImage) || mediaUrl(firstImage.path))}" type="image/jpeg" length="0"/>` : ''}
    </item>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(`Adventures | ${blogger.display_name}`)}</title>
    <link>${SITE}${blogPath(blogger.handle)}/</link>
    <description>A daily travel journal: places, photos, videos and stories.</description>
    <language>en</language>
    <atom:link href="${SITE}${rssPath(blogger.handle)}" rel="self" type="application/rss+xml"/>
${items.join('\n')}
  </channel>
</rss>
`;
};

export const writeFeed = (res: ServerResponse, blogger: Blogger, entries: Entry[]): void => {
  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
  res.write(buildFeed(blogger, entries));
  res.end();
};
