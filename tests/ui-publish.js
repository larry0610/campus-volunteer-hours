'use strict';

/**
 * UI 发布链路测试：验证「组织者点击提交审核」确实把活动送进待审核队列。
 * 曾出现过前端把按钮状态存成布尔、又用 === 1 比较，导致永远存成草稿的问题。
 *
 * 用法: node tests/ui-publish.js [baseUrl]
 * 依赖: puppeteer-core + 本机 Edge
 */
const path = require('path');
const puppeteer = require('puppeteer-core');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:3000';
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

let passed = 0;
let failed = 0;
function ok(name, extra = '') {
  passed += 1;
  console.log(`  \x1b[32m✓\x1b[0m ${name}${extra ? `  \x1b[90m${extra}\x1b[0m` : ''}`);
}
function bad(name, err) {
  failed += 1;
  console.log(`  \x1b[31m✗\x1b[0m ${name}\n      \x1b[31m${err}\x1b[0m`);
}

async function login(page, account, password = '123456') {
  await page.goto(`${BASE}/#/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#login-form [name=account]', { timeout: 20000 });
  await page.type('#login-form [name=account]', account);
  await page.type('#login-form [name=password]', password);
  await Promise.all([
    page.waitForFunction(() => !location.hash.startsWith('#/login'), { timeout: 20000 }),
    page.click('#login-form button[type=submit]'),
  ]);
}

(async () => {
  console.log('\n  \x1b[1m发布活动 UI 链路测试\x1b[0m\n');
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    args: ['--no-sandbox'],
  });
  const title = `UI-TEST-发布链路-${Date.now()}`;
  let newId = null;

  try {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 1440, height: 1000 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await login(page, '202600042');
    await page.goto(`${BASE}/#/org/activity/new`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#activity-form', { timeout: 20000 });

    await page.evaluate((t) => {
      const f = document.querySelector('#activity-form');
      f.title.value = t;
      f.location.value = '测试地点';
      f.recruitCount.value = '15';
      f.description.value = '自动化测试活动，验证提交审核链路';
      f.startTime.value = '2027-02-10T09:00';
      f.endTime.value = '2027-02-10T12:00';
      f.enrollStart.value = '2026-12-20T08:00';
      f.enrollEnd.value = '2027-02-08T20:00';
      f.checkinOpen.value = '2027-02-10T08:30';
      f.checkinClose.value = '2027-02-10T12:30';
    }, title);

    // 点击「提交审核」
    await page.click('[data-submit="1"]');
    await page.waitForFunction(
      () => location.hash.startsWith('#/org/activities'),
      { timeout: 20000 },
    );
    ok('点击「提交审核」后跳转到我的活动列表');

    const state = await page.evaluate(async (t) => {
      const r = await fetch('/api/activities?scope=mine&pageSize=50', { headers: { 'X-Device-Id': 'UI-TEST' } });
      const j = await r.json();
      return j.data.items.find((a) => a.title === t) || null;
    }, title);
    if (state && state.status === 'pending') {
      newId = state.id;
      ok('活动状态为待审核 pending', `id=${state.id}`);
    } else {
      bad('活动状态为待审核 pending', `实际为 ${state ? state.status : '未找到'}`);
    }

    // 管理员端确认
    const ctx2 = await browser.createBrowserContext();
    const admin = await ctx2.newPage();
    await admin.setViewport({ width: 1440, height: 1000 });
    await login(admin, '90000001');
    await admin.goto(`${BASE}/#/admin/activities`, { waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 1200));
    const inQueue = await admin.evaluate((t) => document.body.innerText.includes(t), title);
    if (inQueue) ok('管理员「活动审核」列表出现该活动');
    else bad('管理员「活动审核」列表出现该活动', '页面未找到测试活动');

    if (errors.length) bad('前端无运行时错误', errors.slice(0, 2).join('; '));
    else ok('前端无运行时错误');

    // 驳回测试数据，避免污染待审核队列
    if (newId) {
      await admin.evaluate(async (id) => {
        await fetch(`/api/activities/${id}/review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'UI-TEST' },
          body: JSON.stringify({ approve: false, comment: '自动化测试数据，驳回清理。' }),
        });
      }, newId);
      ok('测试活动已由管理员驳回（清理待审核队列）', `id=${newId}`);
    }
  } catch (err) {
    bad('测试执行', err.message);
  } finally {
    await browser.close();
  }

  console.log(`\n  \x1b[1m结果：${passed} 项通过，${failed} 项失败\x1b[0m\n`);
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error('测试执行异常：', err);
  process.exit(1);
});