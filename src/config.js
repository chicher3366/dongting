const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const toBool = (value, defaultValue = false) => {
  if (value === undefined || value === null || value === '') return defaultValue;
  return String(value).toLowerCase() === 'true';
};

const rawProvider = (process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'deepseek')).toLowerCase();

const PROVIDER_DEFAULTS = {
  qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    visionModel: 'qwen-vl-max',
    supportsVision: true,
  },
  zhipu: {
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    visionModel: 'glm-4v-flash',
    supportsVision: true,
  },
  deepseek: {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    visionModel: 'deepseek-flash',
    supportsVision: true,
  },
  gemini: {
    baseUrl: '',
    model: 'gemini-2.5-flash',
    visionModel: 'gemini-2.5-flash',
    supportsVision: true,
  },
  custom: {
    baseUrl: '',
    model: 'gpt-4o-mini',
    visionModel: 'gpt-4o-mini',
    supportsVision: true,
  },
};

const defaults = PROVIDER_DEFAULTS[rawProvider] || PROVIDER_DEFAULTS.deepseek;
const apiKey = process.env.AI_API_KEY || (rawProvider === 'gemini' ? process.env.GEMINI_API_KEY || '' : '');

// 视觉引擎配置：优先直接使用主模型（DeepSeek deepseek-flash 已支持原生读图，无需额外依赖智谱）；
// 仅当显式配置了 VISION_API_KEY 且主模型不支持视觉，或用作降级兜底时才使用独立视觉通道。
const forceDedicatedVision = toBool(process.env.FORCE_DEDICATED_VISION, false);
const visionApiKey = process.env.VISION_API_KEY || '';
const usePrimaryVision = Boolean(apiKey && defaults.supportsVision && !forceDedicatedVision);
const rawVisionProvider = usePrimaryVision
  ? rawProvider
  : (process.env.VISION_PROVIDER || (visionApiKey ? 'zhipu' : rawProvider)).toLowerCase();
const visionDefaults = PROVIDER_DEFAULTS[rawVisionProvider] || PROVIDER_DEFAULTS.deepseek;

const effectiveVisionKey = usePrimaryVision ? apiKey : (visionApiKey || (defaults.supportsVision ? apiKey : ''));
const effectiveSupportsVision = Boolean(effectiveVisionKey && visionDefaults.supportsVision);

// 可选降级视觉通道（仅当 DeepSeek 读图调用异常且仍配置了 VISION_API_KEY 时启用）
const fallbackVisionProvider = (process.env.VISION_PROVIDER || 'zhipu').toLowerCase();
const fallbackVisionDefaults = PROVIDER_DEFAULTS[fallbackVisionProvider] || PROVIDER_DEFAULTS.zhipu;

const isVercel = Boolean(process.env.VERCEL);
const inferredBaseUrl =
  process.env.BASE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : `http://localhost:${process.env.PORT || 3000}`);

const config = {
  port: Number(process.env.PORT || 3000),
  baseUrl: inferredBaseUrl.replace(/\/$/, ''),
  dataDir: isVercel ? '/tmp/dongting-data' : path.resolve(__dirname, '../data'),
  uploadDir: isVercel ? '/tmp/dongting-uploads' : path.resolve(__dirname, '../uploads'),

  ai: {
    provider: rawProvider,
    apiKey,
    baseUrl: (process.env.AI_BASE_URL || defaults.baseUrl).replace(/\/$/, ''),
    model: process.env.AI_MODEL || (rawProvider === 'gemini' ? process.env.GEMINI_MODEL || defaults.model : defaults.model),
    visionModel: process.env.AI_VISION_MODEL || defaults.visionModel,
    supportsVision: effectiveSupportsVision,
  },

  vision: {
    dedicated: !usePrimaryVision && Boolean(visionApiKey),
    provider: rawVisionProvider,
    apiKey: effectiveVisionKey,
    baseUrl: (usePrimaryVision ? (process.env.AI_BASE_URL || defaults.baseUrl) : (process.env.VISION_BASE_URL || visionDefaults.baseUrl)).replace(/\/$/, ''),
    model: usePrimaryVision ? (process.env.AI_VISION_MODEL || defaults.visionModel) : (process.env.VISION_MODEL || visionDefaults.visionModel),
    enabled: effectiveSupportsVision,
    fallback: visionApiKey && usePrimaryVision
      ? {
          provider: fallbackVisionProvider,
          apiKey: visionApiKey,
          baseUrl: (process.env.VISION_BASE_URL || fallbackVisionDefaults.baseUrl).replace(/\/$/, ''),
          model: process.env.VISION_MODEL || fallbackVisionDefaults.visionModel,
        }
      : null,
  },

  minimax: {
    apiKey: process.env.MINIMAX_API_KEY || '',
    groupId: process.env.MINIMAX_GROUP_ID || '',
    model: process.env.MINIMAX_MODEL || 'speech-02-turbo',
    // 默认采用温润柔和的深夜电台女声（不尖锐、温暖贴心）
    voiceId: process.env.MINIMAX_VOICE_ID || 'Chinese (Mandarin)_Warm_Bestie',
    speed: Number(process.env.MINIMAX_SPEED || 0.92),
    pitch: Number(process.env.MINIMAX_PITCH || -1),
  },

  gemini: {
    apiKey: apiKey || process.env.GEMINI_API_KEY || '',
    model: process.env.AI_MODEL || process.env.GEMINI_MODEL || defaults.model,
  },

  wechat: {
    appId: process.env.WECHAT_APPID || '',
    secret: process.env.WECHAT_SECRET || '',
  },

  payment: {
    exportPriceFen: Number(process.env.EXPORT_PRICE_FEN || 10),
    mockPay: toBool(process.env.MOCK_PAY, true),
    mchId: process.env.WECHAT_MCHID || '',
    mchSerialNo: process.env.WECHAT_MCH_SERIAL_NO || '',
    apiV3Key: process.env.WECHAT_API_V3_KEY || '',
    privateKeyPath: process.env.WECHAT_PRIVATE_KEY_PATH
      ? path.resolve(__dirname, '..', process.env.WECHAT_PRIVATE_KEY_PATH)
      : '',
    notifyUrl: process.env.WECHAT_PAY_NOTIFY_URL || '',
  },
};

module.exports = config;
