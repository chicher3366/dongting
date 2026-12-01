const express = require('express');
const crypto = require('crypto');
const config = require('../config');
const store = require('../services/storeService');

const router = express.Router();

/**
 * 微信小程序登录：用 wx.login() 返回的 code 换取 openid
 * 开发环境未配置 WECHAT_APPID/WECHAT_SECRET 时，自动分配稳定的本地测试 openid
 */
router.post('/login', async (req, res) => {
  try {
    const { code, deviceId } = req.body || {};

    let openid = '';
    let mode = 'dev';

    if (config.wechat.appId && config.wechat.secret && code && !String(code).startsWith('dev_')) {
      const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(
        config.wechat.appId
      )}&secret=${encodeURIComponent(config.wechat.secret)}&js_code=${encodeURIComponent(
        code
      )}&grant_type=authorization_code`;

      const wxRes = await fetch(url);
      const wxData = await wxRes.json();

      if (wxData.openid) {
        openid = wxData.openid;
        mode = 'wechat';
      } else {
        return res.status(400).json({
          ok: false,
          error: `微信登录失败: ${wxData.errmsg || '无效 code'}`,
        });
      }
    } else {
      const seed = deviceId || code || 'dongting-local-user';
      const hash = crypto.createHash('sha256').update(String(seed)).digest('hex').slice(0, 16);
      openid = `dev_openid_${hash}`;
      mode = 'dev';
    }

    const user = store.upsertUser(openid, { lastLoginAt: new Date().toISOString() });

    return res.json({
      ok: true,
      mode,
      token: openid,
      user: {
        openid: user.openid,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || '登录服务异常' });
  }
});

module.exports = router;
