'use strict';

/**
 * 全局配置：优先读取环境变量，便于部署时覆盖。
 */
const path = require('path');
const os = require('os');

/** 取本机局域网 IPv4，便于手机扫描二维码访问签到页 */
function lanAddress() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

const port = Number(process.env.PORT || 3000);

module.exports = {
  port,
  host: process.env.HOST || '0.0.0.0',

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '123456',
    database: process.env.DB_NAME || 'campus_volunteer',
    charset: 'utf8mb4',
    dateStrings: true,
    waitForConnections: true,
    connectionLimit: 10,
    multipleStatements: true,
    allowPublicKeyRetrieval: true, // 本地 MySQL 8 caching_sha2_password 认证所需
  },

  // 会话令牌签名密钥（生产环境务必通过环境变量覆盖）
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret-change-in-production',
  sessionTtlSeconds: Number(process.env.SESSION_TTL || 8 * 3600),

  // 对外访问地址：用于生成签到二维码链接（默认取局域网 IP，手机可直接扫码）
  publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://${lanAddress()}:${port}`,
  lanAddress: lanAddress(),

  uploadDir: path.join(__dirname, '..', 'public', 'uploads'),
  maxUploadBytes: 5 * 1024 * 1024, // S23: 附件超过 5MB 提示压缩

  // 演示模式：验证码、短信等不真正外发，直接返回给前端
  demoMode: process.env.DEMO_MODE !== '0',

  // 业务规则默认值（可在后台 S30 修改，运行时以数据库为准）
  defaultRules: {
    round_mode: 'round_up_half',      // 取整方式
    max_over_ratio: '0.2',            // S20 超过活动规定时长 20% 判定异常
    appeal_deadline_days: '3',        // S24 申诉 3 个工作日办结
    qr_rotate_seconds: '60',          // S14 二维码 60 秒轮换
    code_max_fail: '3',               // S14 口令错误 3 次
    code_lock_seconds: '60',          // 锁定 1 分钟
    scan_dedupe_seconds: '10',        // 同设备 10 秒内重复扫码只记一次
    log_retain_days: '180',           // S27 日志保留 180 天
  },
};
