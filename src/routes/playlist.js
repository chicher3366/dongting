const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const store = require('../services/storeService');
const geminiService = require('../services/geminiService');
const exportService = require('../services/exportService');
const musicLinkService = require('../services/musicLinkService');

const router = express.Router();

if (!fs.existsSync(config.uploadDir)) {
  fs.mkdirSync(config.uploadDir, { recursive: true });
}

const imageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `shot_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  },
});

const uploadImage = multer({
  storage: imageStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('仅支持上传图片格式（JPG/PNG/WebP）'));
  },
});

const uploadTextFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

function getUserOpenId(req) {
  return (
    req.headers['x-openid'] ||
    req.headers['authorization']?.replace(/^Bearer\s+/i, '') ||
    req.query.openid ||
    'dev_openid_guest'
  );
}

function parsePlaylistFile(filename, rawText) {
  const ext = path.extname(filename || '').toLowerCase();
  if (ext === '.json') {
    try {
      const parsed = JSON.parse(rawText);
      const list = Array.isArray(parsed) ? parsed : parsed.tracks || [];
      return list
        .map((t) => (typeof t === 'string' ? t : `${t.title || t.name || ''} - ${t.artist || ''}`))
        .filter(Boolean);
    } catch (_e) {
      // fallback to plain lines
    }
  }
  if (ext === '.m3u8' || ext === '.m3u') {
    return rawText
      .split(/\r?\n/)
      .filter((l) => l.startsWith('#EXTINF:'))
      .map((l) => l.replace(/^#EXTINF:[^,]*,/, '').trim())
      .filter(Boolean);
  }
  if (ext === '.csv') {
    const lines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    const start = /title|歌名|song/i.test(lines[0] || '') ? 1 : 0;
    return lines
      .slice(start)
      .map((line) => {
        const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        return cols[1] ? `${cols[0]} - ${cols[1]}` : cols[0];
      })
      .filter(Boolean);
  }
  return rawText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function loadImagesFromIds(imageIds = [], imagesBase64 = []) {
  const images = [];
  if (Array.isArray(imageIds)) {
    for (const rawId of imageIds.slice(0, 4)) {
      const safeName = path.basename(String(rawId || ''));
      if (!safeName) continue;
      const fullPath = path.join(config.uploadDir, safeName);
      if (fs.existsSync(fullPath)) {
        const ext = path.extname(safeName).toLowerCase();
        const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        images.push({ base64: fs.readFileSync(fullPath).toString('base64'), mimeType });
      }
    }
  }
  if (Array.isArray(imagesBase64)) {
    for (const item of imagesBase64.slice(0, 4 - images.length)) {
      if (item && item.base64) {
        images.push({
          base64: String(item.base64).replace(/^data:image\/[a-zA-Z+]+;base64,/, ''),
          mimeType: item.mimeType || 'image/jpeg',
        });
      }
    }
  }
  return images;
}

/**
 * 上传歌单文件（.txt / .csv / .m3u8 / .json）并解析出曲目文本
 */
router.post('/upload-file', uploadTextFile.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, error: '请选择要上传的歌单文件' });
    }
    const raw = req.file.buffer.toString('utf8');
    const tracks = parsePlaylistFile(req.file.originalname, raw);
    return res.json({
      ok: true,
      filename: req.file.originalname,
      trackCount: tracks.length,
      playlistText: tracks.join('\n'),
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '歌单文件解析失败' });
  }
});

/**
 * 上传音乐软件截屏
 */
router.post('/upload-screenshot', uploadImage.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, error: '请选择要上传的截屏图片' });
    }
    return res.json({
      ok: true,
      imageId: req.file.filename,
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '截屏上传失败' });
  }
});

router.get('/meta', (_req, res) => {
  res.json({
    ok: true,
    brand: { name: '懂听', slogan: '我懂！你听...' },
    pricing: {
      generateFree: true,
      exportPriceFen: config.payment.exportPriceFen,
      exportPriceYuan: (config.payment.exportPriceFen / 100).toFixed(2),
    },
    platforms: exportService.getPlatformList(),
    aiConfigured: Boolean(config.gemini.apiKey),
    aiProvider: config.ai.provider,
    visionProvider: config.vision.provider,
    visionModel: config.vision.model,
    minimaxConfigured: Boolean(config.minimax.apiKey),
    minimaxVoice: config.minimax.voiceId,
  });
});

/**
 * 「我懂」核心接口：一键调用 Gemini 深度分析音乐类型、频率、情绪、风格并形成专业数据报告（免费）
 */
router.post('/analyze', async (req, res) => {
  try {
    const openid = getUserOpenId(req);
    const { prompt = '', playlistText = '', preferences = {}, imageIds = [], imagesBase64 = [] } = req.body || {};

    const hasTags =
      (preferences.styles && preferences.styles.length > 0) ||
      (preferences.genres && preferences.genres.length > 0) ||
      (preferences.types && preferences.types.length > 0) ||
      (preferences.regions && preferences.regions.length > 0) ||
      (preferences.moods && preferences.moods.length > 0);

    if (
      !String(prompt).trim() &&
      !String(playlistText).trim() &&
      !hasTags &&
      (!Array.isArray(imageIds) || imageIds.length === 0) &&
      (!Array.isArray(imagesBase64) || imagesBase64.length === 0)
    ) {
      return res.status(400).json({
        ok: false,
        error: '请至少上传歌单文件/截屏、输入文本或选择一种音乐风格特征',
      });
    }

    const images = loadImagesFromIds(imageIds, imagesBase64);
    const analysisData = await geminiService.analyzeMusicProfile({
      prompt,
      playlistText,
      preferences,
      images,
    });

    const saved = store.saveAnalysis(openid, {
      inputPreferences: preferences,
      inputPrompt: String(prompt).slice(0, 200),
      inputPlaylistText: String(playlistText).slice(0, 600),
      ...analysisData,
    });

    return res.json({
      ok: true,
      freeReply: true,
      analysis: saved,
    });
  } catch (err) {
    console.error('[playlist/analyze] error:', err);
    return res.status(500).json({ ok: false, error: err.message || '音乐分析失败' });
  }
});

/**
 * 单首歌曲全维度深度赏析接口
 */
router.post('/analyze-song', async (req, res) => {
  try {
    const { songQuery = '', title = '', artist = '', extraContext = '' } = req.body || {};
    const combined = String(songQuery || `${title}${artist ? ` - ${artist}` : ''}`).trim();
    if (!combined) {
      return res.status(400).json({ ok: false, error: '请输入要分析的歌曲名称（建议附带歌手名）' });
    }

    const songAnalysis = await geminiService.analyzeSingleSong({
      songQuery: combined,
      title: String(title || '').trim(),
      artist: String(artist || '').trim(),
      extraContext: String(extraContext || '').trim(),
    });

    return res.json({
      ok: true,
      freeReply: true,
      songAnalysis,
    });
  } catch (err) {
    console.error('[playlist/analyze-song] error:', err);
    return res.status(500).json({ ok: false, error: err.message || '单曲深度分析失败' });
  }
});

/**
 * 免导出直达音乐 App 播放：解析单曲真实 ID / 直链（网易云、QQ音乐、Apple Music、试听流）
 */
router.post('/resolve-track', async (req, res) => {
  try {
    const { title = '', artist = '' } = req.body || {};
    if (!String(title).trim() && !String(artist).trim()) {
      return res.status(400).json({ ok: false, error: '缺少歌名或歌手信息' });
    }
    const links = await musicLinkService.resolveTrackLinks(title, artist);
    return res.json({ ok: true, links });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '解析歌曲直链失败' });
  }
});

/**
 * 免导出直达音乐 App 播放：批量解析整份歌单的真实直链（QQ音乐支持整份歌单直接连播）
 */
router.post('/resolve-playlist-links', async (req, res) => {
  try {
    const { tracks = [] } = req.body || {};
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return res.status(400).json({ ok: false, error: '缺少歌曲列表' });
    }
    const result = await musicLinkService.resolvePlaylistLinks(tracks);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '批量解析歌单直链失败' });
  }
});

// 甜美闺蜜温暖语音朗读缓存（默认 MiniMax Chinese (Mandarin)_Warm_HeartedGirl + speech-02-turbo；未配置密钥时自动降级浏览器女声）
const narrateCache = new Map();
const radioIntroCache = new Map();

async function synthesizeMiniMaxSpeech(text, { speed, pitch, voiceId = '' } = {}) {
  const apiKey = (config.minimax.apiKey || '').trim();
  const groupId = (config.minimax.groupId || '').trim();
  if (!apiKey) {
    return { mode: 'browser_tts', voiceId: '' };
  }

  const targetVoice = (voiceId || config.minimax.voiceId || 'Chinese (Mandarin)_Warm_Bestie').trim();
  const model = (config.minimax.model || 'speech-02-turbo').trim();
  const safeSpeed = Math.min(1.15, Math.max(0.80, Number(speed ?? config.minimax.speed ?? 0.92)));
  const safePitch = Math.min(2, Math.max(-3, Math.round(Number(pitch ?? config.minimax.pitch ?? -1))));
  const cacheKey = `${model}:${targetVoice}:${safeSpeed}:${safePitch}:${text}`;
  if (narrateCache.has(cacheKey)) {
    return { mode: 'minimax', cached: true, voiceId: targetVoice, audioBase64: narrateCache.get(cacheKey) };
  }

  const payload = JSON.stringify({
    model,
    text,
    stream: false,
    voice_setting: { voice_id: targetVoice, speed: safeSpeed, vol: 1.0, pitch: safePitch },
    audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 },
  });

  // 自动兼容新版 sk-api/sk-cp 密钥（无需 GroupId）、旧版 JWT 密钥（带 GroupId）以及国内/海外域名
  const endpoints = [
    'https://api.minimaxi.com/v1/t2a_v2',
    ...(groupId ? [`https://api.minimaxi.com/v1/t2a_v2?GroupId=${encodeURIComponent(groupId)}`] : []),
    'https://api.minimax.io/v1/t2a_v2',
    ...(groupId ? [`https://api.minimax.io/v1/t2a_v2?GroupId=${encodeURIComponent(groupId)}`] : []),
  ];

  let lastErr = '';
  for (const url of endpoints) {
    try {
      const mmRes = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: payload,
      });
      const mmData = await mmRes.json().catch(() => ({}));
      const hexAudio = mmData?.data?.audio;
      if (mmRes.ok && hexAudio) {
        const audioBase64 = Buffer.from(hexAudio, 'hex').toString('base64');
        narrateCache.set(cacheKey, audioBase64);
        if (narrateCache.size > 180) {
          const oldest = narrateCache.keys().next().value;
          narrateCache.delete(oldest);
        }
        return { mode: 'minimax', cached: false, voiceId: targetVoice, audioBase64 };
      }
      lastErr = mmData?.base_resp?.status_msg || `HTTP ${mmRes.status}`;
      console.warn(`[minimax] attempt failed (${url}):`, lastErr);
    } catch (e) {
      lastErr = e.message || String(e);
      console.warn(`[minimax] network error (${url}):`, lastErr);
    }
  }

  console.warn('[minimax] TTS failed, fallback to browser_tts:', lastErr);
  return { mode: 'browser_tts', voiceId: targetVoice, error: lastErr };
}

router.post('/song-narrate', async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim().slice(0, 600);
    if (!text) return res.status(400).json({ ok: false, error: '缺少朗读文本' });
    const speed = req.body?.speed !== undefined ? Number(req.body.speed) : undefined;
    const pitch = req.body?.pitch !== undefined ? Number(req.body.pitch) : undefined;
    const voiceId = String(req.body?.voiceId || '').trim();
    const out = await synthesizeMiniMaxSpeech(text, { speed, pitch, voiceId });
    return res.json({ ok: true, ...out });
  } catch (_err) {
    return res.json({ ok: true, mode: 'browser_tts' });
  }
});

/**
 * 「你听」专属甜美闺蜜电台：为单首歌曲生成深度创作背景、幕后故事与亮点导语
 */
router.post('/radio-intro', async (req, res) => {
  try {
    const { track = {}, analysis = null, index = 0, total = 10 } = req.body || {};
    const title = String(track?.title || '').trim();
    const artist = String(track?.artist || '').trim();
    if (!title) return res.status(400).json({ ok: false, error: '缺少歌曲信息' });

    const key = `${title.toLowerCase()}::${artist.toLowerCase()}::${index === 0 ? 'first' : 'next'}`;
    if (radioIntroCache.has(key)) {
      return res.json({ ok: true, cached: true, ...radioIntroCache.get(key) });
    }
    const result = await geminiService.generateRadioIntro({ track, analysis, index, total });
    if (!result.isDemo) {
      radioIntroCache.set(key, result);
      if (radioIntroCache.size > 200) {
        const oldest = radioIntroCache.keys().next().value;
        radioIntroCache.delete(oldest);
      }
    }
    return res.json({ ok: true, cached: false, ...result });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '电台导语生成失败' });
  }
});

/**
 * 随时打断问主播：基于当前播放歌曲、听众音乐基因与历史对话，实时调用 DeepSeek 回复
 */
router.post('/radio-chat', async (req, res) => {
  try {
    const { message = '', track = {}, analysis = null, history = [] } = req.body || {};
    if (!String(message).trim()) return res.status(400).json({ ok: false, error: '请输入想问主播的问题' });
    const result = await geminiService.chatWithRadioHost({ message, track, analysis, history });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '主播对话失败' });
  }
});

/**
 * 获取当前用户最近一次「我懂」分析结果
 */
router.get('/latest-analysis', (req, res) => {
  const openid = getUserOpenId(req);
  const latest = store.getLatestAnalysisByUser(openid);
  return res.json({ ok: true, analysis: latest });
});

/**
 * 「你听」核心接口：依据「我懂」分析数据优化选择高质量歌曲并生成歌单（在线浏览免费）
 */
router.post('/curate', async (req, res) => {
  try {
    const openid = getUserOpenId(req);
    const { analysisId, analysis: inlineAnalysis = null, count = 15 } = req.body || {};

    let analysis = analysisId
      ? store.getAnalysis(analysisId)
      : store.getLatestAnalysisByUser(openid);

    // 兼容 Vercel Serverless 多实例无状态运行：若本地 /tmp 未命中，则直接使用前端传回的声学分析结果
    if (!analysis && inlineAnalysis && typeof inlineAnalysis === 'object') {
      analysis = inlineAnalysis;
    }

    if (!analysis) {
      return res.status(400).json({ ok: false, error: '请先在「我懂」页面完成一次音乐基因分析' });
    }

    const curated = await geminiService.curatePlaylistFromAnalysis(analysis, { count });
    const saved = store.savePlaylist(openid, {
      analysisId: analysis.id,
      analysisSnapshot: {
        mainStyle: analysis.mainStyle,
        bpmRange: analysis.bpmRange,
        frequencyFocus: analysis.frequency?.focus || '',
        texture: analysis.texture,
      },
      ...curated,
    });

    return res.json({
      ok: true,
      freeReply: true,
      exportPriceFen: config.payment.exportPriceFen,
      exportPriceYuan: (config.payment.exportPriceFen / 100).toFixed(2),
      platforms: exportService.getPlatformList(),
      playlist: saved,
    });
  } catch (err) {
    console.error('[playlist/curate] error:', err);
    return res.status(500).json({ ok: false, error: err.message || '高品质歌单生成失败' });
  }
});

/**
 * 免费导出歌单（个人主体模式：支持分享转发后免费导出，无需支付）
 */
router.post('/free-export', (req, res) => {
  try {
    const openid = getUserOpenId(req);
    const { playlistId, platform = 'netease', via = 'share' } = req.body || {};
    if (!playlistId) return res.status(400).json({ ok: false, error: '缺少 playlistId' });
    if (!exportService.PLATFORM_META[platform]) {
      return res.status(400).json({ ok: false, error: `不支持的平台: ${platform}` });
    }
    const playlist = store.getPlaylist(playlistId);
    if (!playlist) return res.status(404).json({ ok: false, error: '歌单不存在' });

    const meta = exportService.PLATFORM_META[platform];
    const exportPackage = exportService.generateExportPackage(playlist, platform);
    const order = store.createOrder({
      openid,
      playlistId,
      playlistTitle: playlist.playlistTitle,
      platform,
      platformName: meta.name,
      amountFen: 0,
      status: 'PAID',
      channel: via === 'share' ? 'share_free' : 'direct_free',
      paidAt: new Date().toISOString(),
      exportPackage,
    });

    const downloadUrls = {};
    for (const key of Object.keys(exportPackage.formats || {})) {
      downloadUrls[key] = `${config.baseUrl}/api/playlist/export-file/${order.orderNo}/${key}`;
    }

    return res.json({
      ok: true,
      orderNo: order.orderNo,
      isFree: true,
      exportPackage: { ...exportPackage, downloadUrls },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '导出生成失败' });
  }
});

/**
 * 兼容保留：一步式生成接口
 */
router.post('/generate', async (req, res) => {
  try {
    const openid = getUserOpenId(req);
    const { prompt = '', playlistText = '', preferences = {}, imageIds = [], imagesBase64 = [] } = req.body || {};
    const images = loadImagesFromIds(imageIds, imagesBase64);
    const result = await geminiService.analyzeAndGeneratePlaylist({ prompt, playlistText, preferences, images });
    const saved = store.savePlaylist(openid, result);
    return res.json({
      ok: true,
      freeReply: true,
      exportPriceFen: config.payment.exportPriceFen,
      exportPriceYuan: (config.payment.exportPriceFen / 100).toFixed(2),
      platforms: exportService.getPlatformList(),
      playlist: saved,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '生成失败' });
  }
});

router.get('/history', (req, res) => {
  const openid = getUserOpenId(req);
  const playlists = store.listPlaylistsByUser(openid);
  const orders = store.listOrdersByUser(openid).filter((o) => o.status === 'PAID');

  return res.json({
    ok: true,
    playlists: playlists.map((p) => ({
      id: p.id,
      playlistTitle: p.playlistTitle,
      playlistSubtitle: p.playlistSubtitle,
      trackCount: (p.tracks || []).length,
      createdAt: p.createdAt,
      unlockedPlatforms: orders
        .filter((o) => o.playlistId === p.id)
        .map((o) => ({ platform: o.platform, orderNo: o.orderNo, paidAt: o.paidAt })),
    })),
    paidOrders: orders.map((o) => ({
      orderNo: o.orderNo,
      playlistId: o.playlistId,
      playlistTitle: o.playlistTitle,
      platform: o.platform,
      platformName: o.platformName,
      amountYuan: (o.amountFen / 100).toFixed(2),
      paidAt: o.paidAt,
    })),
  });
});

router.get('/export-file/:orderNo/:format', (req, res) => {
  const { orderNo, format } = req.params;
  const order = store.getOrder(orderNo);
  if (!order) return res.status(404).json({ ok: false, error: '订单不存在' });
  if (order.status !== 'PAID') {
    return res.status(402).json({ ok: false, error: '该歌单导入包尚未完成支付（¥0.10）' });
  }

  const playlist = store.getPlaylist(order.playlistId);
  if (!playlist) return res.status(404).json({ ok: false, error: '关联歌单不存在' });

  const pkg = order.exportPackage || exportService.generateExportPackage(playlist, order.platform);
  const fmt = pkg.formats[format];
  if (!fmt) return res.status(400).json({ ok: false, error: `不支持的导出格式: ${format}` });

  const fileName = `dongting-${order.platform}-${order.orderNo}.${fmt.ext}`;
  res.setHeader('Content-Type', fmt.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.send(fmt.content);
});

router.get('/:id', (req, res) => {
  const openid = getUserOpenId(req);
  const playlist = store.getPlaylist(req.params.id);
  if (!playlist) return res.status(404).json({ ok: false, error: '歌单不存在' });

  const orders = store
    .listOrdersByUser(openid)
    .filter((o) => o.playlistId === playlist.id && o.status === 'PAID');

  return res.json({
    ok: true,
    playlist,
    exportPriceFen: config.payment.exportPriceFen,
    exportPriceYuan: (config.payment.exportPriceFen / 100).toFixed(2),
    platforms: exportService.getPlatformList(),
    unlockedPlatforms: orders.map((o) => ({ platform: o.platform, orderNo: o.orderNo, paidAt: o.paidAt })),
  });
});

module.exports = router;
