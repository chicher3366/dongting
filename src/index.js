const express = require('express');
const path = require('path');
const cors = require('cors');
const config = require('./config');
const authRoutes = require('./routes/auth');
const playlistRoutes = require('./routes/playlist');
const paymentRoutes = require('./routes/payment');
const paymentService = require('./services/paymentService');

function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'dongting-backend',
      brand: '懂听 · 我懂！你听...',
      aiConfigured: Boolean(config.ai.apiKey),
      aiProvider: config.ai.provider,
      aiModel: config.ai.model,
      visionConfigured: Boolean(config.vision.enabled),
      visionProvider: config.vision.enabled ? config.vision.provider : null,
      visionModel: config.vision.enabled ? config.vision.model : null,
      supportsVision: Boolean(config.vision.enabled),
      hybridRouting: Boolean(config.vision.dedicated && config.ai.apiKey),
      payMode: paymentService.hasRealWechatPayConfig() ? 'wechat_v3' : 'mock_sandbox',
      exportPriceYuan: (config.payment.exportPriceFen / 100).toFixed(2),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/playlist', playlistRoutes);
  app.use('/api/payment', paymentRoutes);

  // 托管手机 H5 网页版 / PWA 前端（与后端同源，零跨域、免暴露 API Key）
  const publicDir = path.resolve(__dirname, '../public');
  app.use(express.static(publicDir, { index: 'v2.html' }));
  app.get('/', (_req, res) => {
    res.sendFile(path.join(publicDir, 'v2.html'));
  });

  app.use((err, _req, res, _next) => {
    console.error('[server error]', err);
    res.status(err.status || 500).json({
      ok: false,
      error: err.message || '服务器内部错误',
    });
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  app.listen(config.port, '0.0.0.0', () => {
    console.log('====================================================');
    console.log('  🎧 懂听 (DongTing) 后端服务已启动');
    console.log('  推广语：我懂！你听...');
    console.log(`  监听端口：0.0.0.0:${config.port}`);
    console.log(
      `  大模型引擎：${
        config.ai.apiKey
          ? `已启用 [${config.ai.provider}] (${config.ai.model} / 视觉: ${config.ai.visionModel})`
          : '演示模式（请在 .env 配置 AI_PROVIDER 与 AI_API_KEY）'
      }`
    );
    console.log(
      `  导出计费：¥${(config.payment.exportPriceFen / 100).toFixed(2)} / 次 (${
        paymentService.hasRealWechatPayConfig() ? '正式微信支付 V3' : '开发模拟支付模式'
      })`
    );
    console.log('====================================================');
  });
}

// Vercel Express 运行时要求默认导出 Express app 实例，同时挂载 createApp 兼容本地调用与测试
app.createApp = createApp;
module.exports = app;
