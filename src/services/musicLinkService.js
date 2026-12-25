/**
 * 懂听（DongTing）音乐 App 直达播放解析服务
 * 实时解析网易云音乐 songId、QQ音乐 songmid（支持整单连播）、Apple Music 曲目直链与 30s 试听流
 */

const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 小时内存缓存
const trackCache = new Map();

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveNetease(query) {
  const encoded = encodeURIComponent(query);
  const fallback = {
    matched: false,
    id: null,
    schemeUrl: `orpheus://search?keyword=${encoded}`,
    webUrl: `https://music.163.com/#/search/m/?s=${encoded}&type=1`,
  };
  const data = await fetchJsonWithTimeout(
    `https://music.163.com/api/search/get/web?s=${encoded}&type=1&limit=1`,
    { Referer: 'https://music.163.com/' }
  );
  const song = data?.result?.songs?.[0];
  if (!song || !song.id) return fallback;
  return {
    matched: true,
    id: String(song.id),
    schemeUrl: `orpheus://song/${song.id}`,
    webUrl: `https://music.163.com/#/song?id=${song.id}`,
  };
}

async function resolveQQMusic(query) {
  const encoded = encodeURIComponent(query);
  const fallbackWeb = `https://y.qq.com/n/ryqq/search?w=${encoded}&t=song`;
  const fallback = {
    matched: false,
    songmid: null,
    schemeUrl: `qqmusic://qq.com/ui/openUrl?p=${encodeURIComponent(JSON.stringify({ url: fallbackWeb }))}`,
    webUrl: fallbackWeb,
  };
  const data = await fetchJsonWithTimeout(
    `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=${encoded}&format=json&n=1`,
    { Referer: 'https://y.qq.com/' }
  );
  const song = data?.data?.song?.list?.[0];
  if (!song || !song.songmid) return fallback;

  const playPayload = JSON.stringify({
    song: [{ type: '0', songmid: song.songmid }],
    action: 'play',
  });
  return {
    matched: true,
    songmid: song.songmid,
    songid: song.songid ? String(song.songid) : null,
    schemeUrl: `qqmusic://qq.com/media/playSonglist?p=${encodeURIComponent(playPayload)}`,
    webUrl: `https://y.qq.com/n/ryqq/songDetail/${song.songmid}`,
  };
}

async function resolveAppleMusic(query) {
  const encoded = encodeURIComponent(query);
  const webFallback = `https://music.apple.com/cn/search?term=${encoded}`;
  const fallback = {
    matched: false,
    trackId: null,
    schemeUrl: `music://music.apple.com/cn/search?term=${encoded}`,
    appUrl: webFallback,
    artworkUrl: '',
    previewUrl: '',
  };

  let data = await fetchJsonWithTimeout(
    `https://itunes.apple.com/search?term=${encoded}&entity=song&limit=1&country=cn`
  );
  let item = data?.results?.[0];
  if (!item) {
    data = await fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encoded}&entity=song&limit=1`
    );
    item = data?.results?.[0];
  }
  if (!item) return fallback;

  const webUrl = item.trackViewUrl || webFallback;
  const schemeUrl = webUrl.replace(/^https?:\/\//i, 'music://');
  const artworkUrl = item.artworkUrl100
    ? item.artworkUrl100.replace(/100x100bb\.(jpg|png)/i, '600x600bb.$1')
    : '';

  return {
    matched: true,
    trackId: item.trackId ? String(item.trackId) : null,
    schemeUrl,
    appUrl: webUrl,
    artworkUrl,
    previewUrl: item.previewUrl || '',
  };
}

async function resolveTrackLinks(title = '', artist = '') {
  const query = `${String(title || '').trim()} ${String(artist || '').trim()}`.trim();
  if (!query) return null;

  const cacheKey = query.toLowerCase();
  const cached = trackCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.value;
  }

  const encoded = encodeURIComponent(query);
  const [netease, qqmusic, apple] = await Promise.all([
    resolveNetease(query),
    resolveQQMusic(query),
    resolveAppleMusic(query),
  ]);

  const value = {
    query,
    netease,
    qqmusic,
    apple,
    spotify: {
      matched: false,
      appUrl: `https://open.spotify.com/search/${encoded}`,
    },
    artworkUrl: apple.artworkUrl || '',
    previewUrl: apple.previewUrl || '',
  };

  trackCache.set(cacheKey, { ts: Date.now(), value });
  if (trackCache.size > 500) {
    const oldestKey = trackCache.keys().next().value;
    trackCache.delete(oldestKey);
  }
  return value;
}

async function resolvePlaylistLinks(tracks = []) {
  const list = Array.isArray(tracks) ? tracks.slice(0, 30) : [];
  const resolvedList = await Promise.all(
    list.map((t) => resolveTrackLinks(t.title || '', t.artist || ''))
  );

  // 为 QQ 音乐构建整份歌单直接连播协议（无需导入歌单，直接拉起 QQ 音乐连续播放）
  const qqSongs = resolvedList
    .map((item) => item?.qqmusic?.songmid)
    .filter(Boolean)
    .map((songmid) => ({ type: '0', songmid }));

  let qqPlaylistScheme = '';
  if (qqSongs.length > 0) {
    qqPlaylistScheme = `qqmusic://qq.com/media/playSonglist?p=${encodeURIComponent(
      JSON.stringify({ song: qqSongs, action: 'play' })
    )}`;
  }

  return {
    tracks: resolvedList,
    qqPlaylistScheme,
    qqMatchedCount: qqSongs.length,
    neteaseMatchedCount: resolvedList.filter((x) => x?.netease?.matched).length,
    appleMatchedCount: resolvedList.filter((x) => x?.apple?.matched).length,
  };
}

module.exports = {
  resolveTrackLinks,
  resolvePlaylistLinks,
};
