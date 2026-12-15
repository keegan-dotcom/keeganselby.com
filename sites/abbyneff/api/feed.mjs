// Live social feed for abbyneff.co.
// Pulls Abby's public TikTok creator embed and her YouTube RSS feed, normalises them,
// and lets Vercel's CDN cache the result for an hour (served stale for up to a day
// if a source is down). The pages fall back to their baked-in content if anything fails.

const TIKTOK_USER = 'abby.neff';
const YT_CHANNEL = 'UCfUdmNcWvSXqW2qkp3uETWQ';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const get = async (url, ms = 8000) => {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.text();
};

const okImg = u => (typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.tiktokcdn(-[a-z]+)?\.com\//i.test(u) ? u : null);
const num = v => (Number.isFinite(+v) ? +v : null);
const unxml = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

async function tiktok() {
  const html = await get(`https://www.tiktok.com/embed/@${TIKTOK_USER}`);
  const m = html.match(/<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('tiktok: no embed state');
  const data = JSON.parse(m[1])?.source?.data?.[`/embed/@${TIKTOK_USER}`];
  if (!data?.videoList) throw new Error('tiktok: no video list');
  const u = data.userInfo || {};
  return {
    followers: num(u.followerCount),
    likes: num(u.heartCount),
    videos: data.videoList.slice(0, 20).map(v => ({
      id: String(v.id),
      desc: String(v.desc || '').slice(0, 300),
      plays: num(v.playCount),
      cover: okImg(v.originCoverUrl) || okImg(v.coverUrl),
    })).filter(v => /^\d+$/.test(v.id)),
  };
}

async function youtube() {
  const xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${YT_CHANNEL}`);
  const videos = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const pick = re => (e.match(re) || [])[1];
    const id = pick(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    const link = pick(/<link rel="alternate" href="([^"]+)"/) || '';
    return {
      id,
      title: unxml(pick(/<title>([^<]*)<\/title>/)),
      published: pick(/<published>([^<]+)<\/published>/),
      views: num(pick(/<media:statistics views="(\d+)"/)),
      short: link.includes('/shorts/'),
    };
  }).filter(v => /^[\w-]{11}$/.test(v.id || ''));
  if (!videos.length) throw new Error('youtube: empty feed');
  return { videos: videos.slice(0, 15) };
}

export default async function handler(req, res) {
  const [t, y] = await Promise.allSettled([tiktok(), youtube()]);
  const body = {
    updated: new Date().toISOString(),
    tiktok: t.status === 'fulfilled' ? t.value : null,
    youtube: y.status === 'fulfilled' ? y.value : null,
  };
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  res.status(body.tiktok || body.youtube ? 200 : 502).send(JSON.stringify(body));
}
