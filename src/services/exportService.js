const PLATFORM_META = {
  netease: {
    id: 'netease',
    name: '网易云音乐',
    shortName: '网易云',
    badge: '文字一键匹配',
    defaultFormat: 'txt',
    supportedFormats: ['txt', 'csv', 'm3u8'],
    steps: [
      '点击下方「一键复制导入文本」，复制整份标准格式歌单。',
      '打开【网易云音乐 App】→ 底部「我的」→ 点击自建歌单右侧「+」号。',
      '选择「导入外部歌单」→ 选择「粘贴文字导入」或「截图/文字导入」。',
      '粘贴刚刚复制的内容并点击「开始匹配」，确认后即可一键生成网易云歌单！',
    ],
  },
  apple: {
    id: 'apple',
    name: 'Apple Music',
    shortName: '苹果音乐',
    badge: '支持快捷指令 / CSV / M3U8',
    defaultFormat: 'csv',
    supportedFormats: ['csv', 'txt', 'm3u8'],
    steps: [
      '方式一（iPhone 推荐）：点击复制「标准文本」或下载 CSV，在 iPhone 打开 Playlisty / SongShift / TuneMyMusic，选择「从文本或 CSV 导入到 Apple Music」。',
      '方式二（网页免装 App）：访问 tunemymusic.com 或 soundiiz.com，来源选「上传文件 (CSV / M3U8)」或「自由文本」，目标选「Apple Music」即可自动匹配入库。',
      '方式三（Mac 音乐 App）：下载 M3U8 歌单文件，在 Mac 音乐 App 菜单栏选择「文件 → 资料库 → 导入播放列表」。',
    ],
  },
  qqmusic: {
    id: 'qqmusic',
    name: 'QQ音乐',
    shortName: 'QQ音乐',
    badge: '文字一键导入',
    defaultFormat: 'txt',
    supportedFormats: ['txt', 'csv', 'm3u8'],
    steps: [
      '点击下方「一键复制导入文本」，复制整份标准格式歌单。',
      '打开【QQ音乐 App】→ 底部「我的」→「自建歌单」右上角「…」→「导入外部歌单」。',
      '选择「通过文字导入」，粘贴已复制的歌曲列表。',
      '点击「开始匹配并导入」，一键保存为你的 QQ音乐 专属歌单！',
    ],
  },
  universal: {
    id: 'universal',
    name: '通用 / Spotify / 酷狗等',
    shortName: '全平台通用',
    badge: 'TXT · CSV · M3U8 · JSON',
    defaultFormat: 'csv',
    supportedFormats: ['csv', 'txt', 'm3u8', 'json'],
    steps: [
      '酷狗 / 酷我 / 汽水音乐：切换到「TXT 文本」一键复制，在对应 App「导入外部歌单 → 文字导入」中粘贴即可。',
      'Spotify / YouTube Music / Tidal：切换到「CSV 表格」下载或复制，使用 TuneMyMusic / Soundiiz 导入到目标平台。',
      '本地 Hi-Fi 播放器（Foobar2000 / Roon / Plex / VLC）：下载「M3U8」标准播放列表文件即可直接读取。',
    ],
  },
};

function sanitizeCell(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildTxt(tracks) {
  return tracks.map((t) => `${String(t.title || '').trim()} - ${String(t.artist || '').trim()}`).join('\n');
}

function buildCsv(tracks) {
  const header = ['Title', 'Artist', 'Album', 'Year', 'Genre', 'Region'];
  const rows = tracks.map((t) =>
    [t.title, t.artist, t.album, t.year, t.genre, t.region].map(sanitizeCell).join(',')
  );
  // 加 UTF-8 BOM 确保 Excel / Numbers / 跨平台工具正确识别中文
  return `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
}

function buildM3u8(playlist) {
  const lines = [
    '#EXTM3U',
    `#PLAYLIST:${playlist.playlistTitle || '懂听专属歌单'}`,
    `#EXT-X-CURATOR:懂听 DongTing (我懂！你听...)`,
  ];
  for (const t of playlist.tracks || []) {
    const duration = Number.isFinite(Number(t.durationSec)) ? Number(t.durationSec) : -1;
    const artist = String(t.artist || '').trim();
    const title = String(t.title || '').trim();
    lines.push(`#EXTINF:${duration},${artist} - ${title}`);
    lines.push(`${artist} - ${title}.mp3`);
  }
  return lines.join('\n');
}

function buildJson(playlist, platform) {
  return JSON.stringify(
    {
      brand: '懂听 (DongTing)',
      slogan: '我懂！你听...',
      platform,
      exportedAt: new Date().toISOString(),
      playlistTitle: playlist.playlistTitle,
      playlistSubtitle: playlist.playlistSubtitle,
      tasteProfile: playlist.tasteProfile,
      tracks: (playlist.tracks || []).map((t, index) => ({
        index: index + 1,
        title: t.title,
        artist: t.artist,
        album: t.album,
        year: t.year,
        region: t.region,
        genre: t.genre,
        durationSec: t.durationSec,
      })),
    },
    null,
    2
  );
}

function getPlatformList() {
  return Object.values(PLATFORM_META).map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    badge: p.badge,
    defaultFormat: p.defaultFormat,
    supportedFormats: p.supportedFormats,
  }));
}

function generateExportPackage(playlist, platformId) {
  const platform = PLATFORM_META[platformId] || PLATFORM_META.netease;
  const tracks = playlist.tracks || [];

  const formats = {
    txt: {
      key: 'txt',
      label: 'TXT 导入文本',
      mimeType: 'text/plain; charset=utf-8',
      ext: 'txt',
      content: buildTxt(tracks),
    },
    csv: {
      key: 'csv',
      label: 'CSV 标准表格',
      mimeType: 'text/csv; charset=utf-8',
      ext: 'csv',
      content: buildCsv(tracks),
    },
    m3u8: {
      key: 'm3u8',
      label: 'M3U8 播放列表',
      mimeType: 'audio/x-mpegurl; charset=utf-8',
      ext: 'm3u8',
      content: buildM3u8(playlist),
    },
    json: {
      key: 'json',
      label: 'JSON 数据包',
      mimeType: 'application/json; charset=utf-8',
      ext: 'json',
      content: buildJson(playlist, platform.id),
    },
  };

  const selectedFormats = {};
  for (const key of platform.supportedFormats) {
    selectedFormats[key] = formats[key];
  }

  return {
    platform: {
      id: platform.id,
      name: platform.name,
      shortName: platform.shortName,
      badge: platform.badge,
      defaultFormat: platform.defaultFormat,
      steps: platform.steps,
    },
    playlistId: playlist.id,
    playlistTitle: playlist.playlistTitle,
    trackCount: tracks.length,
    generatedAt: new Date().toISOString(),
    formats: selectedFormats,
  };
}

module.exports = {
  PLATFORM_META,
  getPlatformList,
  generateExportPackage,
};
