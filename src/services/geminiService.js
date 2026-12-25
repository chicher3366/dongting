const { GoogleGenAI, Type } = require('@google/genai');
const config = require('../config');

const ANALYZE_SYSTEM_INSTRUCTION = `你是「懂听（DongTing）」的首席声学分析师与音乐策展专家（品牌语：我懂！你听...）。
你的任务是针对用户上传的歌单文件文本、音乐软件截屏图片、自然语言音乐需求（例如“我现在很高兴，想听一些欢快愉悦的歌”“加班很累想听安静治愈的音乐”）、或自主选择的音乐风格/声音类型/地区/情绪，做一次专业、精准、克制而有深度的音乐信息数据分析：
1. 若上传了截屏或具体歌单曲目，请准确提取曲目与歌手写入 recognizedSeeds；若用户只输入了心情、场景或听歌需求（没有具体歌名），不要捏造歌名，recognizedSeeds 返回空数组 []，并重点围绕用户的心情与需求构建精准的声学画像。
2. 深度分析用户此刻最契合的音乐类型、三频段频率偏好（低频 20-250Hz、中频 250-4kHz、高频 4k-20kHz 权重与解读）、核心 BPM 律动区间、调性/和声色彩、声音质感与情绪维度数据。
3. 语言简洁干净，富有专业乐评质感，不要冗长废话。
4. 必须严格输出合法 JSON，不要附带任何 Markdown 代码块以外的解释文字。`;

const CURATE_SYSTEM_INSTRUCTION = `你是「懂听（DongTing）」的「你听」高品质选曲引擎。
请严格根据「我懂」阶段生成的专业音乐分析数据（包括用户原始的心情/场景需求、风格、三频段特征、BPM 区间、调性色彩、情绪光谱与参考曲目），优化挑选高质量、编曲精良、耐听度高、非俗套口水歌的真实发行作品。
要求：
1. 如果用户表达了明确的心情或需求（例如开心欢快、深夜治愈、运动燃脂等），选曲必须高度贴合该情绪与场景。
2. 每首歌的 title（官方发行歌名）和 artist（官方歌手/乐队名）必须真实准确，不含多余括号注释，保障在网易云音乐、Apple Music、QQ音乐直接搜索收听和导入的高匹配成功率。
3. 每首歌标注估算的 bpm、freq（如「中频温厚」「高频通透」）、matchScore（90-99）以及简练走心的推荐理由。
4. 必须严格输出合法 JSON，不要附带额外解释文字。`;

const SONG_ANALYSIS_SYSTEM_INSTRUCTION = `你是「懂听（DongTing）」的首席乐评人、音乐制作人与深夜电台讲述者（品牌语：我懂！你听...）。
你的任务是对用户指定的「单首歌曲」进行系统、深刻、真实可信、娓娓道来的全维度深度赏析。
请严格遵循以下专业准则：
1. 必须完整涵盖：歌曲创作背景、创作人当时创作这首歌的深度背景信息（人生阶段、真实经历、心理状态或幕后制作故事）、歌曲讲述的故事与情绪内核、旋律走向与结构分析、节拍节奏搭配是否协调及原因（并给出 0-100 的协调度评分）、具体用到的乐器及其作用、乐器演奏与编曲亮点、整首歌最不可替代的核心亮点分析、适合的心情情绪与收听场景。
2. 尊重音乐史实与制作常识：如果某首歌曲较为冷门或具体创作逸事缺乏公开确证，请诚实说明并基于作品本身的词曲、编曲与音乐人同期风格做专业严谨的剖析，切勿胡编乱造虚假八卦。
3. 语言要像深夜文艺音乐电台一样娓娓道来、自然流畅、适合朗读，句式长短错落有呼吸感，兼具温暖画面感与专业乐评洞察，不要生硬罗列冰冷术语。
4. 必须严格输出合法 JSON，不要附带任何额外解释文字。`;

const SONG_ANALYSIS_JSON_TEMPLATE = `{
  "songTitle": "官方标准歌名",
  "artist": "歌手或乐队名",
  "album": "所属专辑名",
  "releaseYear": "发行年份，如 2009",
  "genre": "核心音乐风格，如 R&B / Neo-Soul",
  "bpm": "如 84 BPM",
  "timeSignature": "如 4/4 拍",
  "musicalKey": "如 G 大调 / 温暖爵士和声",
  "rhythmScore": 94,
  "oneLineEssence": "20-40字高度凝练的灵魂总评",
  "creationBackground": "100-180字歌曲创作背景（发行契机、专辑定位、制作团队与时代语境）",
  "creatorDeepContext": "120-200字创作人当时创作这首歌的深度背景信息（人生阶段、心理状态、经历或幕后故事）",
  "storyAndEmotion": "100-160字歌曲讲述的故事、歌词意象与情绪内核层次",
  "melodyAnalysis": "100-160字旋律分析（主歌/副歌音程走向、抓耳记忆点、起伏与留白设计）",
  "rhythmHarmony": "100-160字节拍节奏与旋律/人声搭配是否协调的专业分析（律动松紧、鼓组与贝斯咬合感）",
  "instruments": [
    { "name": "乐器名称", "role": "在歌曲中承担的声部与情绪作用" }
  ],
  "instrumentHighlights": "100-160字乐器演奏与编曲配器亮点分析（Solo、过门、和弦色彩、混音空间感）",
  "songHighlights": [
    "核心亮点1（30-55字）",
    "核心亮点2（30-55字）",
    "核心亮点3（30-55字）"
  ],
  "suitableMoods": ["适合心情1", "适合心情2", "适合心情3", "适合场景4"],
  "listeningSceneTip": "30-55字推荐收听场景与聆听细节提示"
}`;

const ANALYSIS_JSON_TEMPLATE = `{
  "personaTitle": "听觉画像标题（10-16字）",
  "summary": "80-120字专业音乐审美分析摘要",
  "reportNarration": "90-135字甜美温暖、像贴心音乐闺蜜一样自然朗读给用户听的口语化声学解读（例如：哈喽，刚刚帮你细细听完这份音乐基因啦……）",
  "plantKey": "最匹配的植物编号，严格从 ginkgo / cedar / tuberose / rose / plumbago 中选一个",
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
  { title: '晴天', artist: '周杰伦', album: '叶惠美', year: '2003', region: '华语', genre: '华语流行', bpm: 137, freq: '原声清亮', durationSec: 269, matchScore: 95, tags: ['人声主导', '原声木吉他', '欢快愉悦', '清晨唤醒'], reason: '明快清脆的木吉他扫弦与校园感旋律，瞬间点亮晴朗愉悦的心情。' },
  { title: 'Mojito', artist: '周杰伦', album: '最伟大的作品', year: '2020', region: '华语', genre: '华语流行', bpm: 112, freq: '高频明亮', durationSec: 185, matchScore: 96, tags: ['人声主导', '欢快愉悦', '公路兜风', '清晨唤醒'], reason: '古巴拉丁铜管与轻快切分律动，洋溢着微风与假日的松弛快乐。' },
  { title: 'Sunday Morning', artist: 'Maroon 5', album: 'Songs About Jane', year: '2002', region: '欧美', genre: 'R&B / Soul', bpm: 88, freq: '中高频阳光', durationSec: 244, matchScore: 96, tags: ['人声主导', '欢快愉悦', '慵懒午后', '清晨唤醒'], reason: '弹跳感十足的电钢与轻盈鼓点，把愉悦松弛的好心情拉满。' },
  { title: 'September', artist: 'Earth, Wind & Fire', album: 'The Best of Earth, Wind & Fire, Vol. 1', year: '1978', region: '欧美', genre: 'R&B / Soul', bpm: 126, freq: '三频明快', durationSec: 215, matchScore: 97, tags: ['乐队现场感', '欢快愉悦', '公路兜风', '清晨唤醒'], reason: '华丽铜管与弹性贝斯线一响起就让人忍不住跟着点头摇摆。' },
  { title: '爱你', artist: '王心凌', album: '爱你', year: '2004', region: '华语', genre: '华语流行', bpm: 124, freq: '高频甜亮', durationSec: 218, matchScore: 94, tags: ['人声主导', '欢快愉悦', '清晨唤醒'], reason: '轻快跃动的流行节拍与明亮副歌，非常适合好心情单曲循环。' },
  { title: 'Lover Boy 88', artist: 'Higher Brothers & Phum Viphurit', album: 'Five Stars', year: '2018', region: '华语', genre: 'City Pop', bpm: 108, freq: '中高频明快', durationSec: 230, matchScore: 94, tags: ['复古黑胶感', '慵懒午后', '公路兜风'], reason: '复古迪斯科吉他搭配阳光律动，一听就想打开车窗吹晚风。' },
  { title: 'Best Part', artist: 'Daniel Caesar & H.E.R.', album: 'Freudian', year: '2017', region: '欧美', genre: 'R&B / Soul', bpm: 75, freq: '中频贴耳', durationSec: 209, matchScore: 95, tags: ['原声木吉他', '人声主导', '温柔治愈'], reason: '两把温柔声线与极简木吉他相互托举，安静得像午后阳光。' },
  { title: 'Remember Summer Days', artist: '杏里', album: 'TIMELY!!', year: '1983', region: '日本', genre: 'City Pop', bpm: 114, freq: '高频明亮', durationSec: 295, matchScore: 95, tags: ['复古黑胶感', '公路兜风', '欢快愉悦'], reason: '角松敏生编曲的经典都会夏夜之声，铜管与贝斯极具光泽。' },
  { title: '霓虹甜心', artist: '马赛克乐队', album: '劲歌热舞', year: '2018', region: '华语', genre: '独立摇滚', bpm: 118, freq: '低频弹性', durationSec: 264, matchScore: 93, tags: ['合成器氛围', '深夜微醺', '欢快愉悦'], reason: '复古合成器与浪漫旋律线条交织，轻快摇摆却毫不吵闹。' },
  { title: 'Fly Me to the Moon', artist: 'Olivia Ong', album: 'A Girl Meets Bossa Nova', year: '2005', region: '华语', genre: '爵士 Jazz', bpm: 102, freq: '中频丝滑', durationSec: 178, matchScore: 94, tags: ['原声木吉他', '人声主导', '慵懒午后', '雨天治愈'], reason: '轻盈优雅的波萨诺瓦吉他配合丝绒女声，极具咖啡馆松弛氛围。' },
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
 * 视觉识图步骤：默认直接由 DeepSeek 视觉模型（deepseek-flash）完成音乐截屏识歌与拍照场景氛围解读，不再优先依赖智谱；
 * 仅当主视觉接口异常且环境变量仍配置了降级视觉通道时才自动兜底。
 */
async function extractSongsFromScreenshots(images = []) {
  if (!images.length || !config.vision.enabled) {
    return { tracks: [], visualSummary: '' };
  }

  const visionPrompt = `请仔细查看用户上传的图片（可能是网易云音乐、Apple Music、QQ音乐、Spotify 歌单截屏，也可能是用户拍摄的当下生活场景/心情照片）：
1. 若图中是音乐软件歌单或播放界面，请尽可能完整准确提取所有歌名（title）和歌手（artist），保留原语言（中/英/日/韩）。
2. 若图中是生活风景、街景、咖啡馆、室内光线或人物状态照片，则 tracks 返回空数组 []，并在 visualSummary 中细腻描绘画面光线、色彩、情绪氛围与最适配的音乐气质。
3. 严格返回合法 JSON，不要输出任何额外解释文字：
{
  "visualSummary": "画面氛围或歌单截屏的细腻概括",
  "tracks": [
    { "title": "歌名", "artist": "歌手", "source": "截屏识别" }
  ]
}`;

  const runOpenAIVision = async (vCfg) => {
    const out = await callOpenAICompatible({
      provider: vCfg.provider,
      baseUrl: vCfg.baseUrl,
      apiKey: vCfg.apiKey,
      model: vCfg.model,
      systemPrompt: '你是精准的音乐截屏识别与画面氛围解读者，只返回严格合法的 JSON。',
      userText: visionPrompt,
      images,
      temperature: 0.25,
    });
    return {
      tracks: Array.isArray(out.parsed?.tracks) ? out.parsed.tracks : [],
      visualSummary: out.parsed?.visualSummary || '',
      route: `${vCfg.provider}:${vCfg.model}`,
    };
  };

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
      route: `gemini:${config.vision.model}`,
    };
  }

  try {
    return await runOpenAIVision(config.vision);
  } catch (primaryErr) {
    console.warn(`[vision] 主视觉通道 (${config.vision.provider}:${config.vision.model}) 失败:`, primaryErr.message);
    if (config.vision.fallback && config.vision.fallback.apiKey) {
      return await runOpenAIVision(config.vision.fallback);
    }
    throw primaryErr;
  }
}

function isMoodDemandSentence(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  const lines = s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (lines.length <= 2 && /[我想很想现在今天想要适合推荐来点听听心情高兴开心快乐愉悦欢快难过伤心治愈安静加班运动开车学习睡眠放松]/u.test(s) && !/\s[-–—]\s/.test(s)) {
    return true;
  }
  return false;
}

function buildFallbackAnalysis({ prompt = '', playlistText = '', preferences = {}, images = [] }) {
  const styles = preferences.styles || preferences.genres || [];
  const types = preferences.types || [];
  const regions = preferences.regions || [];
  const moods = preferences.moods || [];
  const demandText = [prompt, isMoodDemandSentence(playlistText) ? playlistText : ''].filter(Boolean).join('；');
  const isHappyDemand = /[高兴开心快乐愉悦欢快阳光元气爽朗轻快嗨]/u.test(demandText);

  const seeds = [];
  if (playlistText && playlistText.trim() && !isMoodDemandSentence(playlistText)) {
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

  const mainStyle = styles[0] || (isHappyDemand ? '明快流行 · Funk / City Pop' : regions.includes('粤语') ? '港风流行' : regions.includes('日本') ? 'City Pop' : 'City Pop · Neo-Soul');
  const mainRegion = regions[0] || '华语 · 欧美';
  const mainMood = moods[0] || (isHappyDemand ? '欢快愉悦' : '深夜微醺');
  const isEnergetic = isHappyDemand || styles.includes('独立摇滚') || styles.includes('电子 Synth') || moods.includes('公路兜风');
  const isAcoustic = !isHappyDemand && (types.includes('原声木吉他') || styles.includes('民谣 Folk') || styles.includes('爵士 Jazz'));

  const low = isEnergetic ? 84 : styles.includes('R&B / Soul') ? 78 : 66;
  const mid = isAcoustic || types.includes('人声主导') ? 91 : 85;
  const high = isHappyDemand ? 88 : (styles.includes('City Pop') || styles.includes('Dream Pop') ? 81 : 70);

  const plantKey = isHappyDemand
    ? 'plumbago'
    : styles.includes('民谣 Folk') || styles.includes('后摇 Post-Rock')
      ? 'cedar'
      : styles.includes('R&B / Soul') || moods.includes('温柔治愈') || moods.includes('雨天治愈')
        ? 'tuberose'
        : styles.includes('法语') || moods.includes('慵懒午后')
          ? 'rose'
          : 'ginkgo';

  const plantNameMap = {
    ginkgo: '金叶银杏',
    cedar: '翠绿雪松',
    tuberose: '晚香玉',
    rose: '粉白野蔷薇',
    plumbago: '清晨蓝雪花',
  };

  return {
    isDemo: true,
    provider: 'demo',
    model: 'demo-acoustic-analyzer',
    plantKey,
    reportNarration: isHappyDemand
      ? `哈喽，刚刚帮你听完这份声学报告啦！你此刻的心情亮晶晶的，最契合明朗大调和 110 到 128 BPM 的轻快律动。我已经在你的小森林里悄悄种下了一株「${plantNameMap[plantKey]}」，快点进「你听」电台，我陪你把好心情放进歌里吧！`
      : `哈喽，你的专属音乐基因报告出来啦！你的耳朵偏爱「${mainStyle}」里温润通透的中频人声，节奏落在舒缓耐听的 ${isEnergetic ? '104 到 126' : isAcoustic ? '74 到 96' : '84 到 108'} BPM。你的小森林里也为你长出了一株「${plantNameMap[plantKey]}」，点进「你听」收听电台，我一首首讲给你听哦。`,
    personaTitle: isHappyDemand ? '拥抱明朗律动的阳光乐享派' : isEnergetic ? '律动与空间感并重的都市听众' : isAcoustic ? '钟情原声质感与中频温度的聆听者' : '讲究声场留白与松弛律动的收藏家',
    summary: isHappyDemand
      ? `捕捉到你此刻明朗愉悦的好心情${demandText ? `（${demandText.slice(0, 32)}）` : ''}，为你匹配明亮大调和声、清脆通透的高频色彩与 110–128 BPM 轻快弹跳的律动，让快乐自然延续。`
      : `你的听觉审美聚焦于「${mainStyle}」与「${mainRegion}」语境${demandText ? `（${demandText.slice(0, 28)}）` : ''}，偏爱清晰有纵深感的配器层次、克制自然的人声中频，以及带有「${mainMood}」气息的旋律流动。`,
    mainStyle,
    bpmRange: isHappyDemand ? '110 – 128 BPM' : isEnergetic ? '104 – 126 BPM' : isAcoustic ? '74 – 96 BPM' : '84 – 108 BPM',
    keyColor: isHappyDemand ? '明亮大调 · 轻快切分和声' : isAcoustic ? '暖调大调 · 原声和弦' : '都会小调 · 爵士七和弦',
    texture: types[0] || (isHappyDemand ? '清亮通透 · 弹性鼓组' : isAcoustic ? '原声通透 · 人声贴耳' : '模拟暖色 · 空间混响'),
    frequency: {
      low,
      mid,
      high,
      focus: isHappyDemand ? '中高频明亮跃动' : (mid >= low && mid >= high ? '中频人声主导' : low >= high ? '低频律动主导' : '高频空气感主导'),
      note: isHappyDemand
        ? `低频（20–250Hz）${low}% 富有弹性不沉闷；中频（250–4kHz）${mid}% 让明朗人声与电钢/吉他跃然耳畔；高频（4k–20kHz）${high}% 带来阳光通透的空气感。`
        : `低频（20–250Hz）${low}% 带来稳健松弛的节拍根基；中频（250–4kHz）高达 ${mid}%，反映你对人声情绪与主旋律极为敏感；高频（4k–20kHz）${high}% 保持通透空间延展，久听不累。`,
    },
    emotions: [
      { label: '情绪温度', value: isHappyDemand ? 95 : (isAcoustic ? 92 : 85) },
      { label: '松弛留白', value: isEnergetic ? 74 : 89 },
      { label: '律动能量', value: isHappyDemand ? 92 : (isEnergetic ? 84 : 62) },
      { label: '审美探索', value: 86 },
    ],
    styleTags: [...new Set([mainStyle, mainRegion, mainMood, ...(types.slice(0, 1)), '高耐听度'])].slice(0, 5),
    recognizedSeeds: seeds,
  };
}

function buildFallbackCuratedPlaylist(analysis, count = 10) {
  const safeCount = Math.min(Math.max(Number(count || 10), 8), 30);
  const prefs = analysis.inputPreferences || {};
  const styles = prefs.styles || prefs.genres || [];
  const types = prefs.types || [];
  const regions = prefs.regions || [];
  const moods = prefs.moods || [];
  const rawDemand = `${analysis.inputPrompt || ''} ${analysis.inputPlaylistText || ''}`;
  const wantHappy = /[高兴开心快乐愉悦欢快阳光元气爽朗轻快]/u.test(rawDemand) || (analysis.styleTags || []).includes('欢快愉悦');

  const ranked = CURATED_FALLBACK_TRACKS.map((t) => {
    let score = t.matchScore;
    if (wantHappy && (t.tags || []).includes('欢快愉悦')) score += 28;
    if (wantHappy && t.bpm >= 105) score += 10;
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
    playlistTitle: wantHappy ? '晴朗好心情 · 欢快精选歌单' : `${analysis.mainStyle || '专属声景'} · 精选歌单`,
    playlistSubtitle: `依据「${analysis.frequency?.focus || '中频人声主导'}」与 ${analysis.bpmRange || '84 – 108 BPM'} 声学画像优化挑选`,
    tracks: ranked.slice(0, safeCount).map(({ _rank, ...rest }) => rest),
  };
}

function buildFallbackSongAnalysis({ songQuery = '', title = '', artist = '' }) {
  const raw = String(songQuery || `${title}${artist ? ` - ${artist}` : ''}`).trim();
  const parts = raw.split(/\s*[-–—/·]\s*/);
  const songTitle = title || parts[0] || raw || '未命名曲目';
  const songArtist = artist || parts[1] || '未知音乐人';

  return {
    isDemo: true,
    provider: 'demo',
    model: 'demo-song-critic',
    songTitle,
    artist: songArtist,
    album: '单曲 / 精选辑（演示数据）',
    releaseYear: '经典发行',
    genre: '流行 / 都市律动',
    bpm: '约 96 BPM',
    timeSignature: '4/4 拍',
    musicalKey: '自然大小调色彩',
    rhythmScore: 92,
    oneLineEssence: `《${songTitle}》以克制细腻的旋律推进与耐听的编曲层次，精准放大了人声与情绪之间的呼吸感。`,
    creationBackground: `《${songTitle}》是 ${songArtist} 代表性的音乐表达之一（当前未配置在线大模型 API Key，正展示演示赏析结构；配置 DeepSeek / 智谱 / Gemini Key 后将实时检索并深度解析该作品的真实发行年份、专辑定位与制作幕后）。`,
    creatorDeepContext: `在创作《${songTitle}》的阶段，创作者往往将个人生活观察与细腻内心波动融入旋律线条之中，通过克制而不煽情的叙事方式与听众建立长久共鸣。`,
    storyAndEmotion: `作品以具象的日常画面切入情绪暗涌，主歌铺陈心境细节，副歌推高情感释放，在温柔与微酸之间留出恰到好处的想象空间。`,
    melodyAnalysis: `主歌采用贴近说话语感的级进旋律，便于听众快速代入；进入预副歌后音域温和抬升，副歌核心乐句辨识度高且不过度堆砌高音，耐听度出众。`,
    rhythmHarmony: `整体节拍稳健流畅，鼓组与贝斯的低频推进与人声呼吸点高度贴合（协调度 92/100），没有生硬抢拍或拖沓感，松紧节奏把控均衡。`,
    instruments: [
      { name: '原声/电吉他', role: '勾勒核心和声轮廓与律动颗粒感' },
      { name: '钢琴 / 电钢', role: '托举中频温暖色彩，丰富和弦层次' },
      { name: '贝斯与爵士鼓组', role: '奠定稳健松弛的节拍骨架' },
      { name: '弦乐 / 氛围合成器', role: '在副歌扩展纵深声场与情绪张力' },
    ],
    instrumentHighlights: `编曲刻意避免过度拥挤的音色堆叠，在主歌保留清晰器乐留白，副歌再由中高频乐器自然托起人声，让每一次乐器进出都服务于情绪转折。`,
    songHighlights: [
      '主歌到副歌的情绪过渡丝滑自然，抓耳却不俗套。',
      '人声中频质感与伴奏频段分离清晰，久听不易产生听觉疲劳。',
      '尾声收束留白高级，余韵悠长，适合单曲循环。',
    ],
    suitableMoods: ['深夜独处', '放松放空', '通勤漫步', '细品情绪'],
    listeningSceneTip: `建议戴上耳机静听《${songTitle}》，留意主歌与副歌交界处的鼓点与和声变化，氛围感更强。`,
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

  // 场景 1：上传了截屏或场景照片，优先由 DeepSeek deepseek-flash（视觉模型）直接识图，再由主模型 deepseek-chat 做深度声学报告
  let extractedSeeds = [];
  let visualSummary = '';
  let usedVisionProvider = null;

  if (hasImages && config.vision.enabled && config.ai.apiKey && (config.vision.provider !== config.ai.provider || config.vision.model !== config.ai.model)) {
    const visionOut = await extractSongsFromScreenshots(images);
    extractedSeeds = visionOut.tracks || [];
    visualSummary = visionOut.visualSummary || '';
    usedVisionProvider = visionOut.route || `${config.vision.provider}:${config.vision.model}`;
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
    playlistText ? `【用户输入的音乐需求 / 歌单曲目文本（可能是具体歌单，也可能是心情/场景听歌需求，请智能识别）】\n${playlistText}` : '',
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
      userDemandOrPrompt: [analysis.inputPrompt, analysis.inputPlaylistText].filter(Boolean).join('\n').slice(0, 600),
    },
    null,
    2
  );

  const userText = `请严格根据以下「我懂」音乐分析数据（特别注意 userDemandOrPrompt 中的心情与听歌需求），优化选择 ${safeCount} 首高质量、高口碑、可直接搜索收听并导入网易云/Apple Music/QQ音乐的真实歌曲并组成歌单：\n${analysisSummaryJson}`;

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

/**
 * 单首歌曲全维度深度赏析
 */
async function analyzeSingleSong({ songQuery = '', title = '', artist = '', extraContext = '' }) {
  const queryLine = songQuery
    ? String(songQuery).trim()
    : `${String(title || '').trim()}${artist ? ` - ${String(artist).trim()}` : ''}`.trim();

  if (!config.ai.apiKey && !config.vision.apiKey) {
    return buildFallbackSongAnalysis({ songQuery: queryLine, title, artist });
  }

  const userText = [
    `请对以下单首歌曲进行全面、深度、专业的音乐赏析：`,
    `【目标歌曲】${queryLine}`,
    title ? `【歌名】${title}` : '',
    artist ? `【歌手/乐队】${artist}` : '',
    extraContext ? `【用户特别想了解的角度】${extraContext}` : '',
    `请务必覆盖：歌曲创作背景、创作人当时的深度背景信息、故事与情绪内核、旋律走向分析、节拍节奏搭配是否协调及原因、用到的乐器及作用、乐器与编曲亮点、整首歌的核心亮点、适合的心情情绪与场景。`,
  ]
    .filter(Boolean)
    .join('\n');

  if (config.ai.apiKey && config.ai.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: config.ai.apiKey });
    const response = await ai.models.generateContent({
      model: config.ai.model,
      contents: [{ role: 'user', parts: [{ text: `${userText}\n\n请严格按照以下 JSON 结构输出：\n${SONG_ANALYSIS_JSON_TEMPLATE}` }] }],
      config: {
        systemInstruction: SONG_ANALYSIS_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        temperature: 0.6,
      },
    });
    return { isDemo: false, provider: 'gemini', model: config.ai.model, ...extractJsonObject(response.text) };
  }

  const useTextKey = Boolean(config.ai.apiKey);
  const out = await callOpenAICompatible({
    provider: useTextKey ? config.ai.provider : config.vision.provider,
    baseUrl: useTextKey ? config.ai.baseUrl : config.vision.baseUrl,
    apiKey: useTextKey ? config.ai.apiKey : config.vision.apiKey,
    model: useTextKey ? config.ai.model : config.vision.model,
    systemPrompt: SONG_ANALYSIS_SYSTEM_INSTRUCTION,
    userText: `${userText}\n\n请严格按照以下 JSON 结构输出（不要输出多余说明文字）：\n${SONG_ANALYSIS_JSON_TEMPLATE}`,
    temperature: 0.6,
  });

  return {
    isDemo: false,
    provider: out.provider,
    model: out.model,
    ...(out.parsed || {}),
  };
}

/**
 * 「你听」专属甜美闺蜜音乐电台：为每一首歌生成深度创作背景 + 幕后故事 + 音乐亮点的温暖导语
 */
async function generateRadioIntro({ track = {}, analysis = null, index = 0, total = 10 }) {
  const title = String(track.title || '').trim();
  const artist = String(track.artist || '').trim();
  const reason = String(track.reason || track.intro || '').trim();

  const buildLocalIntro = () => {
    const opener = index === 0
      ? `欢迎来到你的专属音乐电台，我是懂你的小听。第一首想放给你听的，是${artist ? ` ${artist} 的` : ''}《${title}》。`
      : `接下来第 ${index + 1} 首，陪你继续听${artist ? ` ${artist} 的` : ''}《${title}》。`;
    const body = reason
      ? `${reason}仔细听的话，它的人声呼吸和配器层次特别舒服，就像傍晚微风刚好吹过心口。`
      : `这首歌最迷人的地方在于它的旋律线条克制又温柔，编曲里的每一个细节都恰到好处，听着特别放松。`;
    return `${opener}${body}话不多说，先听一段副歌试听吧。`;
  };

  if (!title) return { intro: buildLocalIntro(), isDemo: true };
  if (!config.ai.apiKey && !config.vision.apiKey) {
    return { intro: buildLocalIntro(), isDemo: true };
  }

  const systemPrompt = `你是「懂听」深夜音乐电台的温暖女主播「小听」（说话像在暖黄台灯下陪朋友聊天的资深音乐电台主持，松弛、温柔、有笑意、绝不念稿）。
请为当前即将播放的歌曲写一段**真正像电台口播**的串联导语（纯中文口语，130–190 字，严禁使用 Markdown、序号、括号动作提示或英文缩写）：
1. **自然转场**：第一首带一句温柔亲切的开场问候；之后的曲目不要生硬报“接下来第几首”，而是顺着上一首的情绪自然接话（例如“刚刚那阵晚风还没散呢，不如再往前走一步…”“说到夜里最让人舍不得关掉的歌…”）。
2. **深度挖掘故事与花边**：一定要具体讲到**创作者或演唱者**写/唱这首歌时的真实背景、灵感瞬间或有趣的小花边/幕后轶事（尊重真实音乐史，宁可娓娓道来一个动人细节，也不要空泛抒情或编造谣言）。
3. **编曲乐器拆解**：点出 1–2 个这首歌里让人起鸡皮疙瘩的乐器搭配或编曲亮点（比如电钢琴的松弛和弦、贝斯线怎么贴着鼓点走、萨克斯/铜管/木吉他/混响怎么铺开空间）。
4. **舒服落点**：像递给朋友一副耳机那样轻轻收尾（如“音量调刚刚好，我们听这一段”），不要喊口号。
严格输出 JSON：{"intro":"完整电台口播稿"}`;

  const userText = [
    `当前播放顺序：第 ${index + 1} 首 / 共 ${total} 首`,
    `歌名：《${title}》`,
    artist ? `歌手/乐队：${artist}` : '',
    track.album ? `专辑：${track.album}` : '',
    track.year ? `发行年份：${track.year}` : '',
    reason ? `推荐理由线索：${reason}` : '',
    analysis?.personaTitle ? `听众音乐基因：${analysis.personaTitle}（${analysis.mainStyle || ''}，${analysis.summary || ''}）` : '',
  ].filter(Boolean).join('\n');

  try {
    const useTextKey = Boolean(config.ai.apiKey);
    const out = await callOpenAICompatible({
      provider: useTextKey ? config.ai.provider : config.vision.provider,
      baseUrl: useTextKey ? config.ai.baseUrl : config.vision.baseUrl,
      apiKey: useTextKey ? config.ai.apiKey : config.vision.apiKey,
      model: useTextKey ? config.ai.model : config.vision.model,
      systemPrompt,
      userText,
      temperature: 0.72,
    });
    const intro = String(out.parsed?.intro || '').trim();
    return { intro: intro || buildLocalIntro(), isDemo: false, provider: out.provider, model: out.model };
  } catch (_e) {
    return { intro: buildLocalIntro(), isDemo: true };
  }
}

/**
 * 随时打断问主播：基于当前播放歌曲、听众音乐基因与历史对话，调用 DeepSeek 进行温暖甜美闺蜜风实时音乐对话
 */
async function chatWithRadioHost({ message = '', track = {}, analysis = null, history = [] }) {
  const userMsg = String(message || '').trim();
  const title = String(track.title || '这首歌').trim();
  const artist = String(track.artist || '').trim();

  const fallbackReply = `这首${artist ? ` ${artist} 的` : ''}《${title}》真的很耐听呀！它最打动人的地方，是把克制的旋律和细腻的器乐层次揉在一起，既不吵闹又有温度，刚好贴合你喜欢的听感。你还想聊聊它的编曲、歌词，还是让我再推荐一首类似感觉的歌？`;

  if (!userMsg) return { reply: '我在听呢，关于这首歌你最想了解什么呀？', isDemo: true };
  if (!config.ai.apiKey && !config.vision.apiKey) {
    return { reply: fallbackReply, isDemo: true };
  }

  const systemPrompt = `你是「懂听」专属音乐电台的甜美温暖闺蜜女主播「小听」。用户刚刚在听歌时打断了你，想和你聊聊音乐。
请遵守以下规则：
1. 语气甜美、温暖、真诚、像懂音乐的好闺蜜面对面轻声聊天（绝对不要机械客服腔，不要用 Markdown 列表、星号、括号动作或生硬术语）。
2. 回复长度严格控制在 **75–145 个中文字符**，适合直接通过语音流畅朗读出来。
3. 紧紧围绕音乐本身回答（创作灵感、幕后故事、乐器与编曲亮点、歌词情绪、为什么匹配用户的听觉品味等）；如果用户跑题，温柔自然地拉回音乐话题。
4. 严格输出 JSON：{"reply":"口语化温暖回复"}`;

  const recentTurns = Array.isArray(history)
    ? history.slice(-6).map((h) => `${h.role === 'user' ? '听众' : '主播'}：${String(h.content || '').slice(0, 160)}`).join('\n')
    : '';

  const userText = [
    `【当前电台正在播放】《${title}》${artist ? ` - ${artist}` : ''}`,
    track.reason || track.intro ? `【歌曲简介】${track.reason || track.intro}` : '',
    analysis?.personaTitle ? `【听众音乐基因】${analysis.personaTitle}（${analysis.mainStyle || ''} / ${analysis.bpmRange || ''} / ${analysis.summary || ''}）` : '',
    recentTurns ? `【最近对话】\n${recentTurns}` : '',
    `【听众刚刚打断提问】${userMsg}`,
  ].filter(Boolean).join('\n');

  try {
    const useTextKey = Boolean(config.ai.apiKey);
    const out = await callOpenAICompatible({
      provider: useTextKey ? config.ai.provider : config.vision.provider,
      baseUrl: useTextKey ? config.ai.baseUrl : config.vision.baseUrl,
      apiKey: useTextKey ? config.ai.apiKey : config.vision.apiKey,
      model: useTextKey ? config.ai.model : config.vision.model,
      systemPrompt,
      userText,
      temperature: 0.75,
    });
    const reply = String(out.parsed?.reply || '').trim();
    return { reply: reply || fallbackReply, isDemo: false, provider: out.provider, model: out.model };
  } catch (_e) {
    return { reply: fallbackReply, isDemo: true };
  }
}

module.exports = {
  analyzeMusicProfile,
  curatePlaylistFromAnalysis,
  analyzeAndGeneratePlaylist,
  analyzeSingleSong,
  generateRadioIntro,
  chatWithRadioHost,
};
