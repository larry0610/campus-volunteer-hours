'use strict';

/**
 * 初始化数据库：读取 db/schema.sql 并执行。
 * 用法: node db/init.js
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config');

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
    allowPublicKeyRetrieval: true,
    charset: 'utf8mb4',
  });

  console.log(`[init] 连接 ${config.db.host}:${config.db.port} ...`);
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`);
  await conn.query(`USE \`${config.db.database}\``);
  await conn.query(sql);
  const [tables] = await conn.query(
    `SELECT TABLE_NAME FROM information_schema.tables
      WHERE table_schema = ? ORDER BY TABLE_NAME`,
    [config.db.database],
  );
  console.log(`[init] 数据库 ${config.db.database} 初始化完成，共 ${tables.length} 张表：`);
  console.log('       ' + tables.map((t) => t.TABLE_NAME).join(', '));
  await conn.end();
}

main().catch((err) => {
  console.error('[init] 失败：', err.message);
  process.exit(1);
});