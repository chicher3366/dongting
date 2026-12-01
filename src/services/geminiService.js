const { GoogleGenAI, Type } = require('@google/genai');
const config = require('../config');

const ANALYZE_SYSTEM_INSTRUCTION = `你是「懂听（DongTing）」的首席声学分析师与音乐策展专家（品牌语：我懂！你听...）。
你的任务是针对用户上传的歌单文件文本、音乐软件截屏图片、或自主选择的音乐风格/声音类型/地区/情绪，做一次专业、精准、克制而有深度的音乐信息数据分析：
1. 若上传了截屏，请准确识别图片中的曲目与歌手写入 recognizedSeeds。
2. 深度分析用户的音乐类型、三频段频率偏好（低频 20-250Hz、中频 250-4kHz、高频 4k-20kHz 权重与解读）、核心 BPM 律动区间、调性/和声色彩、声音质感与情绪维度数据。
3. 语言简洁干净，富有专业乐评质感，不要冗长废话。
4. 必须严格输出合法 JSON，不要附带任何 Markdown 代码块以外的解释文字。`;

const CURATE_SYSTEM_INSTRUCTION = `你是「懂听（DongTing）」的「你听」高品质选曲引擎。
请严格根据「我懂」阶段生成的专业音乐分析数据（风格、三频段特征、BPM 区间、调性色彩、情绪光谱与参考曲目），优化挑选高质量、编曲精良、耐听度高、非俗套口水歌的真实发行作品。
要求：
1. 每首歌的 title（官方发行歌名）和 artist（官方歌手/乐队名）必须真实准确，不含多余括号注释，保障导入网易云音乐、Apple Music、QQ音乐的高匹配成功率。
2. 每首歌标注估算的 bpm、freq（如「中频温厚」「高频空灵」）、matchScore（90-99）以及简练走心的推荐理由。
3. 必须严格输出合法 JSON，不要附带额外解释文字。`;

const ANALYSIS_JSON_TEMPLATE = `{
  "personaTitle": "听觉画像标题（10-16字）",
  "summary": "80-120字专业音乐审美分析摘要",
  "mainStyle": "核心主导风格",
  "bpmRange": "如 84 – 108 BPM",
  "keyColor": "如 都会小调 · 爵士七和弦",
  "texture": "如 模拟暖色 · 空间混响",
  "frequency": {
    "low": 70,
    "mid": 88,
    "high": 76,
    "focus": "如 中频人声主导",
    "note": "40-80字专业频率解读"
  },
  "emotions": [
    { "label": "情绪温度", "value": 86 },
    { "label": "松弛留白", "value": 88 },
    { "label": "律动能量", "value": 64 },
    { "label": "审美探索", "value": 85 }
  ],
  "styleTags": ["标签1", "标签2", "标签3", "标签4"],
  "recognizedSeeds": [
    { "title": "歌名", "artist": "歌手", "source": "截屏识别或歌单线索" }
  ]
}`;

const CURATE_JSON_TEMPLATE = `{
  "playlistTitle": "极简高级的专属中文歌单名",
  "playlistSubtitle": "一句呼应声学画像的副标题",
  "tracks": [
    {
      "title": "准确官方歌名",
      "artist": "准确官方歌手名",
      "album": "专辑名",
      "year": "2016",
      "region": "华语",
      "genre": "Dream Pop",
      "bpm": 94,
      "freq": "中低频温润",
      "durationSec": 260,
      "matchScore": 96,
      "reason": "25-45字推荐理由"
    }
  ]
}`;

const ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    personaTitle: { type: Type.STRING },
    summary: { type: Type.STRING },
    mainStyle: { type: Type.STRING },
    bpmRange: { type: Type.STRING },
    keyColor: { type: Type.STRING },
    texture: { type: Type.STRING },
    frequency: {
      type: Type.OBJECT,
      properties: {
        low: { type: Type.INTEGER },
        mid: { type: Type.INTEGER },
        high: { type: Type.INTEGER },
        focus: { type: Type.STRING },
        note: { type: Type.STRING },
      },
      required: ['low', 'mid', 'high', 'focus', 'note'],
    },
    emotions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { label: { type: Type.STRING }, value: { type: Type.INTEGER } },
        required: ['label', 'value'],
      },
    },
    styleTags: { type: Type.ARRAY, items: { type: Type.STRING } },
    recognizedSeeds: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { title: { type: Type.STRING }, artist: { type: Type.STRING }, source: { type: Type.STRING } },
        required: ['title', 'artist', 'source'],
      },
    },
  },
  required: ['personaTitle', 'summary', 'mainStyle', 'bpmRange', 'keyColor', 'texture', 'frequency', 'emotions', 'styleTags', 'recognizedSeeds'],
};

const CURATE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    playlistTitle: { type: Type.STRING },
    playlistSubtitle: { type: Type.STRING },
    tracks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          artist: { type: Type.STRING },
          album: { type: Type.STRING },
          year: { type: Type.STRING },
          region: { type: Type.STRING },
          genre: { type: Type.STRING },
          bpm: { type: Type.INTEGER },
          freq: { type: Type.STRING },
          durationSec: { type: Type.INTEGER },
          matchScore: { type: Type.INTEGER },
          reason: { type: Type.STRING },
        },
        required: ['title', 'artist', 'album', 'year', 'region', 'genre', 'bpm', 'freq', 'durationSec', 'matchScore', 'reason'],
      },
    },
  },
  required: ['playlistTitle', 'playlistSubtitle', 'tracks'],
};

const CURATED_FALLBACK_TRACKS = [
  { title: 'My Jinji', artist: '落日飞车', album: 'Jinji Kikko', year: '2016', region: '华语', genre: 'Dream Pop', bpm: 94, freq: '中低频温润', durationSec: 396, matchScore: 98, tags: ['独立摇滚', '合成器氛围', '深夜微醺', '公路兜风'], reason: '模拟合成器与萨克斯铺陈出宽阔暖调声场，精准命中中低频松弛偏好。' },
  { title: 'Midnight Pretenders', artist: '亜蘭知子', album: '浮遊空間', year: '1983', region: '日本', genre: 'City Pop', bpm: 106, freq: '中高频通透', durationSec: 350, matchScore: 97, tags: ['复古黑胶感', '深夜微醺', '公路兜风'], reason: '丝滑电钢琴与都会贝斯线交错，呈现出极高完成度的夜间都市频谱。' },
  { title: 'Plastic Love', artist: '竹内まりや', album: 'VARIETY', year: '1984', region: '日本', genre: 'City Pop', bpm: 102, freq: '三频均衡', durationSec: 293, matchScore: 97, tags: ['人声主导', '复古黑胶感', '公路兜风'], reason: '山下达郎编曲加持，人声中频饱满明亮、贝斯弹性极佳。' },
  { title: '4:00 A.M.', artist: '大貫妙子', album: 'MIGNONNE', year: '1978', region: '日本', genre: 'City Pop', bpm: 96, freq: '中频细腻', durationSec: 336, matchScore: 96, tags: ['爵士 Jazz', '复古黑胶感', '深夜微醺'], reason: '坂本龙一精妙和声铺底，在克制律动里留出极佳空气感。' },
  { title: '红豆', artist: '方大同', album: 'Timeless 可啦思刻', year: '2009', region: '华语', genre: 'R&B / Soul', bpm: 84, freq: '中频温厚', durationSec: 236, matchScore: 96, tags: ['人声主导', '原声木吉他', '雨天治愈', '慵懒午后'], reason: '温润的 Neo-Soul 转音与爵士吉他和弦，带来极为舒缓的情绪温度。' },
  { title: 'Pink + White', artist: 'Frank Ocean', album: 'Blonde', year: '2016', region: '欧美', genre: 'R&B / Soul', bpm: 106, freq: '中高频温暖', durationSec: 184, matchScore: 95, tags: ['人声主导', '慵懒午后', '公路兜风'], reason: '摇摆 6/8 拍律动与温柔弦乐，像夏日黄昏胶片一样温暖明亮。' },
  { title: '水星记', artist: '郭顶', album: '飞行器的执行周期', year: '2016', region: '华语', genre: '华语流行', bpm: 88, freq: '中低频扎实', durationSec: 325, matchScore: 95, tags: ['人声主导', '深夜微醺', '雨天治愈'], reason: '声场克制而有纵深感，副歌情绪自然推进，耐听度极高。' },
  { title: '暧昧', artist: '王菲', album: 'Di-Dar', year: '1995', region: '粤语', genre: 'Dream Pop', bpm: 82, freq: '高频空灵', durationSec: 280, matchScore: 95, tags: ['人声主导', '深夜微醺', '雨天治愈'], reason: '清冽通透的高频人声包裹港风弦乐，营造极具高级感的夜间氛围。' },
  { title: '左右手', artist: '张国荣', album: '陪你倒数', year: '1999', region: '粤语', genre: '华语流行', bpm: 78, freq: '中低频醇厚', durationSec: 258, matchScore: 94, tags: ['人声主导', '雨天治愈', '深夜微醺'], reason: '极具质感的磁性中低音与典雅编曲，是港乐黄金年代的审美标杆。' },
  { title: 'Show Me How', artist: 'Men I Trust', album: 'Oncle Jazz', year: '2019', region: '欧美', genre: 'Dream Pop', bpm: 88, freq: '低频蓬松', durationSec: 215, matchScore: 94, tags: ['合成器氛围', '专注工作', '慵懒午后'], reason: '极简贝斯律动与轻盈耳语人声，非常适合专注或放空时刻。' },
  { title: 'Autumn Leaves', artist: 'Bill Evans Trio', album: 'Portrait in Jazz', year: '1959', region: '欧美', genre: '爵士 Jazz', bpm: 112, freq: '原声通透', durationSec: 360, matchScore: 94, tags: ['器乐纯音', '复古黑胶感', '专注工作', '雨天治愈'], reason: '钢琴、低音提琴与爵士鼓的平等对话，纯净自然、毫无听觉疲劳。' },
  { title: 'Get You', artist: 'Daniel Caesar', album: 'Freudian', year: '2017', region: '欧美', genre: 'R&B / Soul', bpm: 74, freq: '低频绵软', durationSec: 278, matchScore: 94, tags: ['人声主导', '深夜微醺', '慵懒午后'], reason: '低沉弹性贝斯配合丝绒和声，打造零压迫感的沉浸式低频享受。' },
  { title: '真夜中のドア / Stay With Me', artist: '松原みき', album: 'POCKET PARK', year: '1979', region: '日本', genre: 'City Pop', bpm: 112, freq: '高频明亮', durationSec: 312, matchScore: 93, tags: ['人声主导', '公路兜风', '深夜微醺'], reason: '明快都会 Funk 节奏与极具感染力的人声副歌，提升整体流动感。' },
  { title: '夏夜晚风', artist: '伍佰 & China Blue', album: '爱情的尽头', year: '1996', region: '华语', genre: '独立摇滚', bpm: 92, freq: '中频醇厚', durationSec: 274, matchScore: 93, tags: ['乐队现场感', '深夜微醺', '公路兜风'], reason: '温暖饱满的吉他音色与真挚嗓音，如夏夜微风般松弛自然。' },
  { title: '杀死那个石家庄人', artist: '万能青年旅店', album: '万能青年旅店', year: '2010', region: '华语', genre: '独立摇滚', bpm: 116, freq: '动态宽广', durationSec: 344, matchScore: 93, tags: ['乐队现场感', '后摇 Post-Rock'], reason: '从清澈木吉他到小号与失真吉他爆发，声学动态与叙事深度俱佳。' },
  { title: 'Through the Night', artist: 'IU', album: 'Palette', year: '2017', region: '韩国', genre: '民谣 Folk', bpm: 72, freq: '中频清澈', durationSec: 253, matchScore: 92, tags: ['原声木吉他', '人声主导', '雨天治愈', '深夜微醺'], reason: '干净的指弹吉他伴奏与贴耳气声，呈现极度纯净的晚安氛围。' },
  { title: 'Hoppípolla', artist: 'Sigur Rós', album: 'Takk...', year: '2005', region: '北欧', genre: '后摇 Post-Rock', bpm: 96, freq: '声场辽阔', durationSec: 268, matchScore: 92, tags: ['器乐纯音', '雨天治愈', '专注工作'], reason: '纯净钢琴与弦乐渐强铺开北欧旷野感，极具疗愈与光亮。' },
  { title: 'Aruarian Dance', artist: 'Nujabes', album: 'Samurai Champloo', year: '2004', region: '日本', genre: 'Lo-Fi', bpm: 88, freq: '中低频温暖', durationSec: 250, matchScore: 92, tags: ['器乐纯音', '原声木吉他', '专注工作', '慵懒午后'], reason: '温暖循环的尼龙吉他采样与稳健节拍，专注工作时的黄金声景。' },
  { title: 'Apocalypse', artist: 'Cigarettes After Sex', album: 'Cigarettes After Sex', year: '2017', region: '欧美', genre: 'Dream Pop', bpm: 94, freq: '宽广混响', durationSec: 290, matchScore: 92, tags: ['合成器氛围', '深夜微醺', '雨天治愈'], reason: '克制的单色混响声场，为整份歌单铺出静谧悠长的尾声。' },
  { title: '富士山下', artist: '陈奕迅', album: "What's Going On...?", year: '2006', region: '粤语', genre: '华语流行', bpm: 76, freq: '中频饱满', durationSec: 259, matchScore: 92, tags: ['人声主导', '雨天治愈', '深夜微醺'], reason: '钢琴与弦乐层层递进，情感节制而深沉，经得起反复聆听。' },
];

function extractJsonObject(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  return JSON.parse(slice);
}

/**
 * 统一调用 OpenAI 兼容接口（通义千问 Qwen/Qwen-VL、智谱 GLM/GLM-4V、DeepSeek、豆包、腾讯混元等）
 */
async function callOpenAICompatible({
  provider,
  baseUrl,
  apiKey,
  model,
  systemPrompt,
  userText,
  images = [],
  temperature = 0.7,
}) {
  const hasImages = Array.isArray(images) && images.length > 0;

  let userContent;
  if (hasImages) {
    userContent = [
      ...images.slice(0, 4).map((img) => ({
        type: 'image_url',
        image_url: {
          url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`,
        },
      })),
      { type: 'text', text: userText },
    ];
  } else {
    userContent = userText;
  }

  const body = {
    model,
    temperature,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
  };

  // 部分纯文本模型支持 response_format: json_object（视觉模型通过提示词约束 JSON 更稳定）
  if (!hasImages && ['qwen', 'deepseek', 'custom'].includes(provider)) {
    body.response_format = { type: 'json_object' };
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (!res.ok) {
    const errMsg = data?.error?.message || data?.message || JSON.stringify(data);
    throw new Error(`[${provider}] 接口调用失败: ${errMsg}`);
  }

  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error(`[${provider}] 返回内容为空`);
  }

  return {
    provider,
    model,
    parsed: extractJsonObject(text),
  };
}

/**
 * 独立视觉识歌步骤（如：智谱 glm-4v-flash 专职识别音乐软件截屏中的所有歌名、歌手、专辑）
 */
async function extractSongsFromScreenshots(images = []) {
  if (!images.length || !config.vision.enabled) {
    return { tracks: [], visualSummary: '' };
  }

  const visionPrompt = `请仔细查看用户上传的音乐软件截屏（如网易云音乐、Apple Music、QQ音乐、Spotify 歌单列表或播放界面），准确提取图中出现的所有歌曲信息。
要求：
1. 尽可能完整识别每一首歌的歌名（title）和歌手（artist），保留原语言（中/英/日/韩）。
2. 用一句话概括截屏的整体氛围或歌单标题（visualSummary）。
3. 严格返回合法 JSON，不要输出任何额外解释文字：
{
  "visualSummary": "截屏歌单或播放画面的简短概括",
  "tracks": [
    { "title": "歌名", "artist": "歌手", "source": "截屏识别" }
  ]
}`;

  if (config.vision.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: config.vision.apiKey });
    const parts = [
      ...images.slice(0, 4).map((img) => ({
        inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.base64 },
      })),
      { text: visionPrompt },
    ];
    const response = await ai.models.generateContent({
      model: config.vision.model,
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json', temperature: 0.2 },
    });
    const parsed = extractJsonObject(response.text);
    return {
      tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
      visualSummary: parsed.visualSummary || '',
    };
  }

  const out = await callOpenAICompatible({
    provider: config.vision.provider,
    baseUrl: config.vision.baseUrl,
    apiKey: config.vision.apiKey,
    model: config.vision.model,
    systemPrompt: '你是精准的音乐截屏 OCR 与曲目识别专家，只返回严格合法的 JSON。',
    userText: visionPrompt,
    images,
    temperature: 0.2,
  });

  return {
    tracks: Array.isArray(out.parsed?.tracks) ? out.parsed.tracks : [],
    visualSummary: out.parsed?.visualSummary || '',
  };
}

function buildFallbackAnalysis({ prompt = '', playlistText = '', preferences = {}, images = [] }) {
  const styles = preferences.styles || preferences.genres || [];
  const types = preferences.types || [];
  const regions = preferences.regions || [];
  const moods = preferences.moods || [];

  const seeds = [];
  if (playlistText && playlistText.trim()) {
    playlistText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6)
      .forEach((line) => {
        const [t, a] = line.split(/\s*[-–—/·]\s*/);
        seeds.push({ title: t || line, artist: a || '参考曲目', source: '歌单线索' });
      });
  }
  if (images.length > 0 && seeds.length === 0) {
    seeds.push(
      { title: 'Plastic Love', artist: '竹内まりや', source: '截屏识别（演示）' },
      { title: 'My Jinji', artist: '落日飞车', source: '截屏识别（演示）' }
    );
  }

  const mainStyle = styles[0] || (regions.includes('粤语') ? '港风流行' : regions.includes('日本') ? 'City Pop' : 'City Pop · Neo-Soul');
  const mainRegion = regions[0] || '华语 · 日系';
  const mainMood = moods[0] || '深夜微醺';
  const isEnergetic = styles.includes('独立摇滚') || styles.includes('电子 Synth') || moods.includes('公路兜风');
  const isAcoustic = types.includes('原声木吉他') || styles.includes('民谣 Folk') || styles.includes('爵士 Jazz');

  const low = isEnergetic ? 84 : styles.includes('R&B / Soul') ? 78 : 66;
  const mid = isAcoustic || types.includes('人声主导') ? 91 : 84;
  const high = styles.includes('City Pop') || styles.includes('Dream Pop') ? 81 : 70;

  return {
    isDemo: true,
    provider: 'demo',
    model: 'demo-acoustic-analyzer',
    personaTitle: isEnergetic ? '律动与空间感并重的都市听众' : isAcoustic ? '钟情原声质感与中频温度的聆听者' : '讲究声场留白与松弛律动的收藏家',
    summary: `你的听觉审美聚焦于「${mainStyle}」与「${mainRegion}」语境${prompt ? `（${prompt.slice(0, 24)}）` : ''}，偏爱清晰有纵深感的配器层次、克制自然的人声中频，以及带有「${mainMood}」气息的旋律流动。`,
    mainStyle,
    bpmRange: isEnergetic ? '104 – 126 BPM' : isAcoustic ? '74 – 96 BPM' : '84 – 108 BPM',
    keyColor: isAcoustic ? '暖调大调 · 原声和弦' : '都会小调 · 爵士七和弦',
    texture: types[0] || (isAcoustic ? '原声通透 · 人声贴耳' : '模拟暖色 · 空间混响'),
    frequency: {
      low,
      mid,
      high,
      focus: mid >= low && mid >= high ? '中频人声主导' : low >= high ? '低频律动主导' : '高频空气感主导',
      note: `低频（20–250Hz）${low}% 带来稳健松弛的节拍根基；中频（250–4kHz）高达 ${mid}%，反映你对人声情绪与主旋律极为敏感；高频（4k–20kHz）${high}% 保持通透空间延展，久听不累。`,
    },
    emotions: [
      { label: '情绪温度', value: isAcoustic ? 92 : 85 },
      { label: '松弛留白', value: isEnergetic ? 68 : 89 },
      { label: '律动能量', value: isEnergetic ? 84 : 62 },
      { label: '审美探索', value: 86 },
    ],
    styleTags: [...new Set([mainStyle, mainRegion, mainMood, ...(types.slice(0, 1)), '高耐听度'])].slice(0, 5),
    recognizedSeeds: seeds,
  };
}

function buildFallbackCuratedPlaylist(analysis, count = 15) {
  const safeCount = Math.min(Math.max(Number(count || 15), 8), 20);
  const prefs = analysis.inputPreferences || {};
  const styles = prefs.styles || prefs.genres || [];
  const types = prefs.types || [];
  const regions = prefs.regions || [];
  const moods = prefs.moods || [];

  const ranked = CURATED_FALLBACK_TRACKS.map((t) => {
    let score = t.matchScore;
    if (styles.includes(t.genre)) score += 16;
    if (regions.includes(t.region)) score += 14;
    (t.tags || []).forEach((tg) => {
      if (styles.includes(tg) || types.includes(tg) || moods.includes(tg)) score += 8;
    });
    return {
      title: t.title,
      artist: t.artist,
      album: t.album,
      year: t.year,
      region: t.region,
      genre: t.genre,
      bpm: t.bpm,
      freq: t.freq,
      durationSec: t.durationSec,
      matchScore: Math.min(99, Math.max(90, Math.round(88 + (score - 90) * 0.25))),
      reason: t.reason,
      _rank: score,
    };
  }).sort((a, b) => b._rank - a._rank);

  return {
    isDemo: true,
    provider: 'demo',
    model: 'demo-curate-fallback',
    playlistTitle: `${analysis.mainStyle || '专属声景'} · 精选歌单`,
    playlistSubtitle: `依据「${analysis.frequency?.focus || '中频人声主导'}」与 ${analysis.bpmRange || '84 – 108 BPM'} 声学画像优化挑选`,
    tracks: ranked.slice(0, safeCount).map(({ _rank, ...rest }) => rest),
  };
}

/**
 * 阶段一「我懂」：智能混合路由声学分析
 * - 无图片输入：直接走主模型（如 DeepSeek）
 * - 上传截屏且配置了独立视觉模型（如智谱 glm-4v-flash）：
 *   先由视觉模型精准识别截屏歌曲 -> 再交给主模型 DeepSeek 做深度声学画像分析！
 *   （若仅配置了视觉模型或主模型本身支持视觉，则直接由视觉模型一步完成分析）
 */
async function analyzeMusicProfile({ prompt = '', playlistText = '', preferences = {}, images = [] }) {
  const hasImages = Array.isArray(images) && images.length > 0;

  if (!config.ai.apiKey && !config.vision.apiKey) {
    return buildFallbackAnalysis({ prompt, playlistText, preferences, images });
  }

  // 场景 1：上传了截屏，且主模型与视觉模型分离（例如 DeepSeek + 智谱 glm-4v-flash）
  let extractedSeeds = [];
  let visualSummary = '';
  let usedVisionProvider = null;

  if (hasImages && config.vision.enabled && config.ai.apiKey && config.vision.provider !== config.ai.provider) {
    const visionOut = await extractSongsFromScreenshots(images);
    extractedSeeds = visionOut.tracks || [];
    visualSummary = visionOut.visualSummary || '';
    usedVisionProvider = `${config.vision.provider}:${config.vision.model}`;
  }

  const extractedLines = extractedSeeds
    .map((s) => `${s.title || ''}${s.artist ? ` - ${s.artist}` : ''}`.trim())
    .filter(Boolean)
    .join('\n');

  const clueText = [
    '请对以下用户的音乐线索进行专业声学与审美深度分析：',
    visualSummary ? `【截屏画面概括】${visualSummary}` : '',
    extractedLines ? `【从用户截屏中识别出的歌曲】\n${extractedLines}` : '',
    hasImages && !usedVisionProvider
      ? config.vision.enabled
        ? `已上传 ${images.length} 张音乐软件截屏，请识别截屏歌曲写入 recognizedSeeds。`
        : `用户上传了 ${images.length} 张截屏（当前未配置视觉模型，请重点依据其余文本与标签分析）。`
      : '',
    playlistText ? `【上传歌单 / 文本曲目】\n${playlistText}` : '',
    preferences.styles?.length || preferences.genres?.length
      ? `【音乐风格】${(preferences.styles || preferences.genres).join('、')}`
      : '',
    preferences.types?.length ? `【声音类型】${preferences.types.join('、')}` : '',
    preferences.regions?.length ? `【地区语种】${preferences.regions.join('、')}` : '',
    preferences.moods?.length ? `【情绪氛围】${preferences.moods.join('、')}` : '',
    prompt ? `【补充描述】${prompt}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  // 场景 2：主模型为 Gemini
  if (config.ai.apiKey && config.ai.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: config.ai.apiKey });
    const parts = [];
    if (hasImages && !usedVisionProvider) {
      for (const img of images.slice(0, 4)) {
        if (img && img.base64) {
          parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.base64 } });
        }
      }
    }
    parts.push({ text: clueText });

    const response = await ai.models.generateContent({
      model: config.ai.model,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: ANALYZE_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: ANALYSIS_SCHEMA,
        temperature: 0.65,
      },
    });
    const parsed = JSON.parse(response.text);
    if (extractedSeeds.length && (!parsed.recognizedSeeds || !parsed.recognizedSeeds.length)) {
      parsed.recognizedSeeds = extractedSeeds;
    }
    return { isDemo: false, provider: 'gemini', model: config.ai.model, visionRoute: usedVisionProvider, ...parsed };
  }

  // 场景 3：单视觉模型直出（如主模型本身就是 qwen / zhipu 且带图，或只填了 VISION_API_KEY）
  const shouldDirectVision = hasImages && !usedVisionProvider && config.vision.enabled;
  const targetProvider = shouldDirectVision ? config.vision.provider : config.ai.provider;
  const targetBaseUrl = shouldDirectVision ? config.vision.baseUrl : config.ai.baseUrl;
  const targetApiKey = shouldDirectVision ? config.vision.apiKey : config.ai.apiKey;
  const targetModel = shouldDirectVision ? config.vision.model : config.ai.model;

  const out = await callOpenAICompatible({
    provider: targetProvider,
    baseUrl: targetBaseUrl,
    apiKey: targetApiKey,
    model: targetModel,
    systemPrompt: ANALYZE_SYSTEM_INSTRUCTION,
    userText: `${clueText}\n\n请严格按照以下 JSON 结构输出（不要输出多余说明文字）：\n${ANALYSIS_JSON_TEMPLATE}`,
    images: shouldDirectVision ? images : [],
    temperature: 0.65,
  });

  const result = out.parsed || {};
  if (extractedSeeds.length && (!result.recognizedSeeds || !result.recognizedSeeds.length)) {
    result.recognizedSeeds = extractedSeeds;
  }

  return {
    isDemo: false,
    provider: out.provider,
    model: out.model,
    visionRoute: usedVisionProvider || (shouldDirectVision ? `${targetProvider}:${targetModel}` : null),
    ...result,
  };
}

/**
 * 阶段二「你听」：多模型统一高品质选曲引擎
 */
async function curatePlaylistFromAnalysis(analysis, { count = 15 } = {}) {
  const safeCount = Math.min(Math.max(Number(count || 15), 8), 30);

  if (!config.ai.apiKey && !config.vision.apiKey) {
    return buildFallbackCuratedPlaylist(analysis, safeCount);
  }

  const analysisSummaryJson = JSON.stringify(
    {
      personaTitle: analysis.personaTitle,
      summary: analysis.summary,
      mainStyle: analysis.mainStyle,
      bpmRange: analysis.bpmRange,
      keyColor: analysis.keyColor,
      texture: analysis.texture,
      frequency: analysis.frequency,
      emotions: analysis.emotions,
      styleTags: analysis.styleTags,
      recognizedSeeds: analysis.recognizedSeeds,
      inputPreferences: analysis.inputPreferences,
    },
    null,
    2
  );

  const userText = `请严格根据以下「我懂」音乐分析数据，优化选择 ${safeCount} 首高质量、高口碑、可直接导入网易云/Apple Music/QQ音乐的真实歌曲并组成歌单：\n${analysisSummaryJson}`;

  if (config.ai.apiKey && config.ai.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: config.ai.apiKey });
    const response = await ai.models.generateContent({
      model: config.ai.model,
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      config: {
        systemInstruction: CURATE_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: CURATE_SCHEMA,
        temperature: 0.75,
      },
    });
    return { isDemo: false, provider: 'gemini', model: config.ai.model, ...JSON.parse(response.text) };
  }

  const useTextKey = Boolean(config.ai.apiKey);
  const out = await callOpenAICompatible({
    provider: useTextKey ? config.ai.provider : config.vision.provider,
    baseUrl: useTextKey ? config.ai.baseUrl : config.vision.baseUrl,
    apiKey: useTextKey ? config.ai.apiKey : config.vision.apiKey,
    model: useTextKey ? config.ai.model : config.vision.model,
    systemPrompt: CURATE_SYSTEM_INSTRUCTION,
    userText: `${userText}\n\n请严格按照以下 JSON 结构输出恰好 ${safeCount} 首歌（不要输出多余说明文字）：\n${CURATE_JSON_TEMPLATE}`,
    temperature: 0.75,
  });

  return {
    isDemo: false,
    provider: out.provider,
    model: out.model,
    ...out.parsed,
  };
}

async function analyzeAndGeneratePlaylist(args) {
  const analysis = await analyzeMusicProfile(args);
  const curated = await curatePlaylistFromAnalysis(
    { ...analysis, inputPreferences: args.preferences || {} },
    { count: args.preferences?.count || 15 }
  );
  return {
    ...curated,
    recognizedSeeds: analysis.recognizedSeeds,
    analysis,
    tasteProfile: {
      personaTitle: analysis.personaTitle,
      summary: analysis.summary,
      keywords: analysis.styleTags,
    },
  };
}

module.exports = {
  analyzeMusicProfile,
  curatePlaylistFromAnalysis,
  analyzeAndGeneratePlaylist,
};
