const express = require('express');
const config = require('../config');
const store = require('../services/storeService');
const exportService = require('../services/exportService');
const paymentService = require('../services/paymentService');

const router = express.Router();

function getUserOpenId(req) {
  return (
    req.headers['x-openid'] ||
    req.headers['authorization']?.replace(/^Bearer\s+/i, '') ||
    req.body?.openid ||
    'dev_openid_guest'
  );
}

function attachDownloadUrls(orderNo, exportPackage) {
  const downloadUrls = {};
  for (const key of Object.keys(exportPackage.formats || {})) {
    downloadUrls[key] = `${config.baseUrl}/api/playlist/export-file/${orderNo}/${key}`;
  }
  return {
    ...exportPackage,
    downloadUrls,
  };
}

/**
 * 创建 0.10 元可导入歌单导出订单
 */
router.post('/create-export-order', async (req, res) => {
  try {
    const openid = getUserOpenId(req);
    const { playlistId, platform = 'netease', forceNew = false } = req.body || {};

    if (!playlistId) {
      return res.status(400).json({ ok: false, error: '缺少 playlistId' });
    }
    if (!exportService.PLATFORM_META[platform]) {
      return res.status(400).json({ ok: false, error: `不支持的目标平台: ${platform}` });
    }

    const playlist = store.getPlaylist(playlistId);
    if (!playlist) {
      return res.status(404).json({ ok: false, error: '歌单不存在，请重新生成' });
    }

    // 若该用户此前已为同一歌单+同一平台付过费，避免误操作重复扣款，可直接复用凭证（forceNew=true 时重新计费生成）
    if (!forceNew) {
      const paidOrder = store.findPaidOrder(openid, playlistId, platform);
      if (paidOrder) {
        const pkg =
          paidOrder.exportPackage || exportService.generateExportPackage(playlist, platform);
        return res.json({
          ok: true,
          alreadyPaid: true,
          orderNo: paidOrder.orderNo,
          amountFen: paidOrder.amountFen,
          amountYuan: (paidOrder.amountFen / 100).toFixed(2),
          exportPackage: attachDownloadUrls(paidOrder.orderNo, pkg),
        });
      }
    }

    const platformMeta = exportService.PLATFORM_META[platform];
    const amountFen = config.payment.exportPriceFen || 10; // 默认 0.10 元 = 10 分

    const order = store.createOrder({
      openid,
      playlistId,
      playlistTitle: playlist.playlistTitle,
      platform,
      platformName: platformMeta.name,
      amountFen,
      description: `懂听-生成${platformMeta.shortName}可导入歌单`,
    });

    const paymentResult = await paymentService.createMiniProgramPayment({
      orderNo: order.orderNo,
      openid,
      description: order.description,
      amountFen,
    });

    store.updateOrder(order.orderNo, {
      payMode: paymentResult.mode,
      prepayId: paymentResult.prepayId || null,
    });

    return res.json({
      ok: true,
      alreadyPaid: false,
      orderNo: order.orderNo,
      mode: paymentResult.mode,
      amountFen,
      amountYuan: (amountFen / 100).toFixed(2),
      platform: platformMeta.id,
      platformName: platformMeta.name,
      payParams: paymentResult.payParams || null,
      mockTip: paymentResult.mockTip || null,
    });
  } catch (err) {
    console.error('[payment/create-export-order] error:', err);
    return res.status(500).json({
      ok: false,
      error: err.message || '创建支付订单失败',
    });
  }
});

/**
 * 开发演示模式专用：确认 0.10 元模拟支付并立即生成导入歌单
 * 生产环境配置真实微信商户号且 MOCK_PAY=false 后自动禁用
 */
router.post('/mock-confirm', (req, res) => {
  if (paymentService.hasRealWechatPayConfig()) {
    return res.status(403).json({
      ok: false,
      error: '生产环境已启用正式微信支付，模拟支付确认接口已关闭',
    });
  }

  const { orderNo } = req.body || {};
  const order = store.getOrder(orderNo);
  if (!order) {
    return res.status(404).json({ ok: false, error: '订单不存在' });
  }

  const playlist = store.getPlaylist(order.playlistId);
  if (!playlist) {
    return res.status(404).json({ ok: false, error: '关联歌单不存在' });
  }

  const exportPackage = exportService.generateExportPackage(playlist, order.platform);
  const updated = store.updateOrder(order.orderNo, {
    status: 'PAID',
    transactionId: `MOCK_WX_${Date.now()}`,
    paidAt: new Date().toISOString(),
    exportPackage,
  });

  return res.json({
    ok: true,
    orderNo: updated.orderNo,
    status: updated.status,
    paidAt: updated.paidAt,
    amountYuan: (updated.amountFen / 100).toFixed(2),
    exportPackage: attachDownloadUrls(updated.orderNo, exportPackage),
  });
});

/**
 * 微信支付 V3 异步结果通知回调
 */
router.post('/wechat-notify', (req, res) => {
  try {
    const body = req.body || {};
    if (body.event_type !== 'TRANSACTION.SUCCESS') {
      return res.json({ code: 'SUCCESS', message: '忽略非成功事件' });
    }

    const decrypted = paymentService.decryptWechatNotifyResource(body.resource);
    const orderNo = decrypted.out_trade_no;
    const order = store.getOrder(orderNo);

    if (!order) {
      return res.status(404).json({ code: 'FAIL', message: '订单不存在' });
    }

    if (order.status !== 'PAID' && decrypted.trade_state === 'SUCCESS') {
      const playlist = store.getPlaylist(order.playlistId);
      const exportPackage = playlist
        ? exportService.generateExportPackage(playlist, order.platform)
        : null;

      store.updateOrder(orderNo, {
        status: 'PAID',
        transactionId: decrypted.transaction_id || '',
        paidAt: decrypted.success_time || new Date().toISOString(),
        exportPackage,
      });
    }

    return res.json({ code: 'SUCCESS', message: '成功' });
  } catch (err) {
    console.error('[payment/wechat-notify] error:', err);
    return res.status(500).json({ code: 'FAIL', message: err.message || '回调处理失败' });
  }
});

/**
 * 查询订单状态并获取已解锁的导入歌单包
 */
router.get('/order/:orderNo', (req, res) => {
  const order = store.getOrder(req.params.orderNo);
  if (!order) {
    return res.status(404).json({ ok: false, error: '订单不存在' });
  }

  let exportPackage = null;
  if (order.status === 'PAID') {
    const playlist = store.getPlaylist(order.playlistId);
    const rawPkg =
      order.exportPackage ||
      (playlist ? exportService.generateExportPackage(playlist, order.platform) : null);
    if (rawPkg) {
      exportPackage = attachDownloadUrls(order.orderNo, rawPkg);
    }
  }

  return res.json({
    ok: true,
    order: {
      orderNo: order.orderNo,
      playlistId: order.playlistId,
      playlistTitle: order.playlistTitle,
      platform: order.platform,
      platformName: order.platformName,
      amountFen: order.amountFen,
      amountYuan: (order.amountFen / 100).toFixed(2),
      status: order.status,
      paidAt: order.paidAt || null,
      createdAt: order.createdAt,
    },
    exportPackage,
  });
});

module.exports = router;
