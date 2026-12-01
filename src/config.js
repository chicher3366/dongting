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
    visionModel: 'deepseek-chat',
    supportsVision: false,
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

// 独立视觉引擎配置（例如：主模型用 DeepSeek，截屏识图自动路由到智谱 glm-4v-flash）
const visionApiKey = process.env.VISION_API_KEY || '';
const rawVisionProvider = (
  process.env.VISION_PROVIDER ||
  (visionApiKey ? 'zhipu' : rawProvider)
).toLowerCase();
const visionDefaults = PROVIDER_DEFAULTS[rawVisionProvider] || PROVIDER_DEFAULTS.zhipu;

const effectiveVisionKey = visionApiKey || (defaults.supportsVision ? apiKey : '');
const effectiveSupportsVision = Boolean(effectiveVisionKey && visionDefaults.supportsVision);

const config = {
  port: Number(process.env.PORT || 3000),
  baseUrl: (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),
  dataDir: path.resolve(__dirname, '../data'),
  uploadDir: path.resolve(__dirname, '../uploads'),

  ai: {
    provider: rawProvider,
    apiKey,
    baseUrl: (process.env.AI_BASE_URL || defaults.baseUrl).replace(/\/$/, ''),
    model: process.env.AI_MODEL || (rawProvider === 'gemini' ? process.env.GEMINI_MODEL || defaults.model : defaults.model),
    visionModel: process.env.AI_VISION_MODEL || process.env.AI_MODEL || defaults.visionModel,
    supportsVision: effectiveSupportsVision,
  },

  vision: {
    dedicated: Boolean(visionApiKey),
    provider: rawVisionProvider,
    apiKey: effectiveVisionKey,
    baseUrl: (process.env.VISION_BASE_URL || visionDefaults.baseUrl).replace(/\/$/, ''),
    model: process.env.VISION_MODEL || visionDefaults.visionModel,
    enabled: effectiveSupportsVision,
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
