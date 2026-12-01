const fs = require('fs');
const crypto = require('crypto');
const config = require('../config');

function hasRealWechatPayConfig() {
  const p = config.payment;
  return Boolean(
    !p.mockPay &&
      config.wechat.appId &&
      p.mchId &&
      p.mchSerialNo &&
      p.apiV3Key &&
      p.notifyUrl &&
      p.privateKeyPath &&
      fs.existsSync(p.privateKeyPath)
  );
}

function getPrivateKey() {
  return fs.readFileSync(config.payment.privateKeyPath, 'utf8');
}

function signRsaSha256(message, privateKeyPem) {
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(message);
  sign.end();
  return sign.sign(privateKeyPem, 'base64');
}

function buildWechatAuthHeader(method, canonicalUrl, bodyStr, privateKeyPem) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonceStr = crypto.randomBytes(16).toString('hex');
  const message = `${method}\n${canonicalUrl}\n${timestamp}\n${nonceStr}\n${bodyStr}\n`;
  const signature = signRsaSha256(message, privateKeyPem);
  return `WECHATPAY2-SHA256-RSA2048 mchid="${config.payment.mchId}",nonce_str="${nonceStr}",signature="${signature}",timestamp="${timestamp}",serial_no="${config.payment.mchSerialNo}"`;
}

function buildMiniProgramPayParams(prepayId, privateKeyPem) {
  const timeStamp = Math.floor(Date.now() / 1000).toString();
  const nonceStr = crypto.randomBytes(16).toString('hex');
  const pkg = `prepay_id=${prepayId}`;
  const message = `${config.wechat.appId}\n${timeStamp}\n${nonceStr}\n${pkg}\n`;
  const paySign = signRsaSha256(message, privateKeyPem);

  return {
    timeStamp,
    nonceStr,
    package: pkg,
    signType: 'RSA',
    paySign,
  };
}

/**
 * 创建小程序微信支付预下单（默认 ¥0.10 = 10 分）
 * 未配置真实商户号或开启 MOCK_PAY=true 时，自动返回开发演示支付参数
 */
async function createMiniProgramPayment({ orderNo, openid, description, amountFen }) {
  const totalFen = Number(amountFen || config.payment.exportPriceFen || 10);

  if (!hasRealWechatPayConfig()) {
    return {
      mode: 'mock',
      orderNo,
      amountFen: totalFen,
      amountYuan: (totalFen / 100).toFixed(2),
      description,
      mockTip: '当前为开发演示支付模式（MOCK_PAY=true），配置真实微信商户号后将自动切换为正式微信支付。',
    };
  }

  const privateKeyPem = getPrivateKey();
  const canonicalUrl = '/v3/pay/transactions/jsapi';
  const payload = {
    appid: config.wechat.appId,
    mchid: config.payment.mchId,
    description,
    out_trade_no: orderNo,
    notify_url: config.payment.notifyUrl,
    amount: {
      total: totalFen,
      currency: 'CNY',
    },
    payer: {
      openid,
    },
  };

  const bodyStr = JSON.stringify(payload);
  const authorization = buildWechatAuthHeader('POST', canonicalUrl, bodyStr, privateKeyPem);

  const response = await fetch(`https://api.mch.weixin.qq.com${canonicalUrl}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: authorization,
      'User-Agent': 'DongTing-MiniProgram/1.0',
    },
    body: bodyStr,
  });

  const data = await response.json();
  if (!response.ok || !data.prepay_id) {
    throw new Error(`微信支付下单失败: ${data.message || JSON.stringify(data)}`);
  }

  const payParams = buildMiniProgramPayParams(data.prepay_id, privateKeyPem);
  return {
    mode: 'wechat',
    orderNo,
    prepayId: data.prepay_id,
    amountFen: totalFen,
    amountYuan: (totalFen / 100).toFixed(2),
    payParams,
  };
}

/**
 * 解密微信支付 V3 异步回调报文（AEAD_AES_256_GCM）
 */
function decryptWechatNotifyResource(resource) {
  const { ciphertext, nonce, associated_data: associatedData = '' } = resource || {};
  if (!ciphertext || !nonce) {
    throw new Error('回调报文缺少加密字段');
  }
  const key = Buffer.from(config.payment.apiV3Key, 'utf8');
  const buf = Buffer.from(ciphertext, 'base64');
  const authTag = buf.subarray(buf.length - 16);
  const encrypted = buf.subarray(0, buf.length - 16);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(authTag);
  if (associatedData) {
    decipher.setAAD(Buffer.from(associatedData, 'utf8'));
  }

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted);
}

module.exports = {
  hasRealWechatPayConfig,
  createMiniProgramPayment,
  decryptWechatNotifyResource,
};
