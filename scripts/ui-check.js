'use strict';

/**
 * 无头浏览器 UI 巡检：逐页截图并捕获前端运行时错误。
 * 用法: node scripts/ui-check.js
 */
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');

const errors = [];
let pass = 0;

function log(msg) { console.log(msg); }

async function loginToken(account, password = '123456') {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, password }),
  });
  const json = await res.json();
  if (json.code !== 0) throw new Error(`登录失败：${json.message}`);
  return json.data.token;
}

/** 通过真实登录表单进入，确保 Cookie 会话生效（页面内的 <img> 也依赖 Cookie） */
async function newPage(browser, account, password = '123456') {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  page.on('pageerror', (err) => {
    errors.push(`[pageerror] ${page.url()} :: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!/Failed to load resource.*404|favicon/.test(text)) {
        errors.push(`[console] ${page.url()} :: ${text}`);
      }
    }
  });
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem('cv_device', 'UI-CHECK-DEVICE'); } catch (_) { /* about:blank */ }
  });
  await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#login-form [name=account]');
  await page.type('#login-form [name=account]', account);
  await page.type('#login-form [name=password]', password);
  await Promise.all([
    page.waitForFunction(() => !location.hash.startsWith('#/login'), { timeout: 20000 }),
    page.click('#login-form button[type=submit]'),
  ]);
  return page;
}

async function shot(page, name, waitSelector) {
  try {
    if (waitSelector) await page.waitForSelector(waitSelector, { timeout: 12000 });
    await new Promise((r) => setTimeout(r, 700));
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
    pass += 1;
    log(`  ✓ ${name}.png`);
  } catch (err) {
    errors.push(`[shot] ${name} :: ${err.message}`);
    log(`  ✗ ${name}.png  ${err.message}`);
  }
}

async function open(page, hash, selector) {
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle2', timeout: 20000 });
  if (selector) await page.waitForSelector(selector, { timeout: 12000 });
  await new Promise((r) => setTimeout(r, 500));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none', '--lang=zh-CN'],
    defaultViewport: { width: 1440, height: 960 },
  });

  log('\n  UI 巡检开始\n');

  // 1) 登录页（未登录）
  const guestContext = await browser.createBrowserContext();
  const guest = await guestContext.newPage();
  await guest.setViewport({ width: 1440, height: 960 });
  guest.on('pageerror', (err) => errors.push(`[pageerror] login :: ${err.message}`));
  guest.on('console', (msg) => {
    if (msg.type() === 'error' && !/favicon/.test(msg.text())) {
      errors.push(`[console] login :: ${msg.text()}`);
    }
  });
  await guest.goto(`${BASE}/#/login`, { waitUntil: 'networkidle2' });
  await guest.waitForSelector('.auth-box');
  await new Promise((r) => setTimeout(r, 600));
  await guest.screenshot({ path: path.join(OUT, '01-login.png'), fullPage: false });
  pass += 1;
  log('  ✓ 01-login.png');
  await guest.close();

  // 2) 学生端
  const student = await newPage(browser, '202600041');
  await open(student, '/home', '.detail-hero');
  await shot(student, '02-student-home', '.stat-card');
  await open(student, '/activities', '.activity-card');
  await shot(student, '03-student-activities', '.activity-card');
  await open(student, '/activity/4', '.detail-hero');
  await shot(student, '04-student-activity-detail', '.timeline');
  await open(student, '/my-hours', 'table.data');
  await shot(student, '05-student-hours', 'table.data');
  await open(student, '/appeals', '.page-head');
  await shot(student, '06-student-appeals', '.page-head');
  await open(student, '/profile', '#profile-form');
  await shot(student, '07-student-profile', '#profile-form');
  await student.close();

  // 3) 组织者端
  const orgToken = await loginToken('202600042');
  const mineJson = await (await fetch(`${BASE}/api/activities?scope=mine&pageSize=50`, {
    headers: { Authorization: `Bearer ${orgToken}` },
  })).json();
  const demoActivityId = mineJson.data.items.find((a) => a.status === 'approved').id;
  const org = await newPage(browser, '202600042');
  await open(org, '/org', 'table.data');
  await shot(org, '08-organizer-dashboard', 'table.data');
  await open(org, '/org/activities', 'table.data');
  await shot(org, '09-organizer-activities', 'table.data');
  await open(org, '/org/activity/new', '#activity-form');
  await shot(org, '10-organizer-editor', '#activity-form');
  await open(org, `/org/activity/${demoActivityId}/manage?tab=enroll`, 'table.data, .empty');
  await shot(org, '11-organizer-manage-enroll', '.card-pad');
  await open(org, `/org/activity/${demoActivityId}/manage?tab=board`, 'table.data');
  await shot(org, '12-organizer-board', 'table.data');
  await open(org, `/org/activity/${demoActivityId}/manage?tab=qr`, '#qr-img');
  await shot(org, '13-organizer-qrcode', '#qr-img');
  await org.close();

  // 4) 管理员端
  const admin = await newPage(browser, '90000001');
  await open(admin, '/admin', '.stat-card');
  await shot(admin, '14-admin-dashboard', '.stat-card');
  await open(admin, '/admin/activities', 'table.data, .empty');
  await shot(admin, '15-admin-review', '.card');
  await open(admin, '/admin/appeals', '.page-head');
  await shot(admin, '16-admin-appeals', '.page-head');
  await open(admin, '/admin/users', 'table.data');
  await shot(admin, '17-admin-users', 'table.data');
  await open(admin, '/admin/reports', '#chart-college');
  await new Promise((r) => setTimeout(r, 1200));
  await shot(admin, '18-admin-reports', 'table.data');
  await open(admin, '/admin/logs', 'table.data');
  await shot(admin, '19-admin-logs', 'table.data');
  await open(admin, '/admin/settings', '#config-form');
  await shot(admin, '20-admin-settings', '#config-form');
  await admin.close();

  // 5) 移动端签到页
  const mobile = await newPage(browser, '202600050');
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const qr = await (await fetch(`${BASE}/api/activities/${demoActivityId}/qr-token`, {
    headers: { Authorization: `Bearer ${orgToken}` },
  })).json();
  // 二维码默认指向局域网地址，巡检时换成当前 BASE，保证与登录 Cookie 同源
  const checkinUrl = qr.data.url.replace(/^https?:\/\/[^/]+/, BASE);
  await mobile.goto(checkinUrl, { waitUntil: 'networkidle2' });
  await mobile.waitForSelector('.checkin-card');
  await new Promise((r) => setTimeout(r, 700));
  await mobile.screenshot({ path: path.join(OUT, '21-checkin-mobile.png'), fullPage: false });
  pass += 1;
  log('  ✓ 21-checkin-mobile.png');
  await mobile.close();

  await browser.close();

  log(`\n  截图 ${pass} 张，前端错误 ${errors.length} 条\n`);
  if (errors.length) {
    errors.slice(0, 30).forEach((e) => log(`  · ${e}`));
    fs.writeFileSync(path.join(OUT, 'ui-errors.txt'), errors.join('\n'), 'utf8');
    process.exit(1);
  }
  log('  未发现前端运行时错误\n');
})().catch((err) => {
  console.error('巡检失败：', err);
  process.exit(1);
});
