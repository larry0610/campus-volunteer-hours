-- ============================================================
-- 校园活动志愿工时管理系统  数据库结构 (MySQL 8.0)
-- 库名: campus_volunteer   字符集: utf8mb4
-- 说明: 所有表均按第三范式设计, 外键用于保证引用完整性,
--       业务状态用 ENUM 固化, 关键查询字段建立索引。
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS appeals;
DROP TABLE IF EXISTS work_hours;
DROP TABLE IF EXISTS supplements;
DROP TABLE IF EXISTS checkin_attempts;
DROP TABLE IF EXISTS scan_logs;
DROP TABLE IF EXISTS checkins;
DROP TABLE IF EXISTS enrollments;
DROP TABLE IF EXISTS activities;
DROP TABLE IF EXISTS organizer_applications;
DROP TABLE IF EXISTS email_codes;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS semesters;
DROP TABLE IF EXISTS colleges;
DROP TABLE IF EXISTS configs;

SET FOREIGN_KEY_CHECKS = 1;

-- ------------------------------------------------------------
-- 1. 学院字典 (S05 学院归类 / S25 统计口径)
-- ------------------------------------------------------------
CREATE TABLE colleges (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name         VARCHAR(50)  NOT NULL COMMENT '学院名称',
  code         VARCHAR(20)  DEFAULT NULL COMMENT '学院编码',
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_college_name (name)
) ENGINE=InnoDB COMMENT='学院字典';

-- ------------------------------------------------------------
-- 2. 学期 (S22 按学期切换累计工时)
-- ------------------------------------------------------------
CREATE TABLE semesters (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name         VARCHAR(30)  NOT NULL COMMENT '如 2026-2027-1',
  display_name VARCHAR(50)  NOT NULL COMMENT '如 2026-2027学年第一学期',
  start_date   DATE         NOT NULL,
  end_date     DATE         NOT NULL,
  is_current   TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_semester_name (name)
) ENGINE=InnoDB COMMENT='学期字典';

-- ------------------------------------------------------------
-- 3. 用户 (S01 注册 / S02 登录 / S04 角色 / S05 资料)
-- ------------------------------------------------------------
CREATE TABLE users (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_no       VARCHAR(20)  NOT NULL COMMENT '学号(工号)',
  name             VARCHAR(50)  NOT NULL COMMENT '姓名',
  email            VARCHAR(100) NOT NULL COMMENT '校园邮箱',
  password_hash    VARCHAR(255) NOT NULL COMMENT 'scrypt 哈希',
  role             ENUM('student','organizer','admin') NOT NULL DEFAULT 'student' COMMENT '三类角色',
  college          VARCHAR(50)  DEFAULT NULL COMMENT '学院',
  grade            VARCHAR(20)  DEFAULT NULL COMMENT '年级',
  phone            VARCHAR(20)  DEFAULT NULL COMMENT '联系方式',
  status           ENUM('active','disabled') NOT NULL DEFAULT 'active' COMMENT '账号状态',
  email_verified   TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '邮箱是否已验证',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0 COMMENT '首次登录强制改密',
  fail_count       INT          NOT NULL DEFAULT 0 COMMENT '连续登录失败次数',
  locked_until     DATETIME     DEFAULT NULL COMMENT '锁定到期时间',
  last_login_at    DATETIME     DEFAULT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_student_no (student_no),
  UNIQUE KEY uk_user_email (email),
  KEY idx_user_role (role),
  KEY idx_user_college (college)
) ENGINE=InnoDB COMMENT='用户表(学生/组织者/团委管理员)';

-- ------------------------------------------------------------
-- 4. 邮箱验证码 (S01 注册验证 / S02 找回密码)
-- ------------------------------------------------------------
CREATE TABLE email_codes (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email      VARCHAR(100) NOT NULL,
  code       CHAR(6)      NOT NULL,
  purpose    ENUM('register','reset') NOT NULL DEFAULT 'register',
  expires_at DATETIME     NOT NULL,
  used       TINYINT(1)   NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_code_lookup (email, purpose, expires_at)
) ENGINE=InnoDB COMMENT='邮箱验证码';

-- ------------------------------------------------------------
-- 5. 组织者权限申请 (S03)
-- ------------------------------------------------------------
CREATE TABLE organizer_applications (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id           INT UNSIGNED NOT NULL,
  organization_name VARCHAR(80)  NOT NULL COMMENT '社团/学院组织名称',
  college           VARCHAR(50)  DEFAULT NULL,
  reason            VARCHAR(500) DEFAULT NULL COMMENT '申请理由',
  status            ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by       INT UNSIGNED DEFAULT NULL,
  review_comment    VARCHAR(255) DEFAULT NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at       DATETIME     DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_app_user (user_id),
  KEY idx_app_status (status),
  CONSTRAINT fk_app_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='活动发布权限申请';

-- ------------------------------------------------------------
-- 6. 志愿活动 (S06 发布 / S07 时间窗 / S08 审核 / S09 浏览)
-- ------------------------------------------------------------
CREATE TABLE activities (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title             VARCHAR(100) NOT NULL COMMENT '活动名称',
  type              VARCHAR(30)  NOT NULL DEFAULT '其他' COMMENT '活动类型',
  description       TEXT         COMMENT '活动简介',
  organizer_id      INT UNSIGNED NOT NULL COMMENT '发布者',
  organization_name VARCHAR(80)  DEFAULT NULL COMMENT '主办社团',
  college           VARCHAR(50)  DEFAULT NULL COMMENT '面向/所属学院',
  location          VARCHAR(120) NOT NULL COMMENT '服务地点',
  start_time        DATETIME     NOT NULL COMMENT '服务开始时间',
  end_time          DATETIME     NOT NULL COMMENT '服务结束时间',
  recruit_count     INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '招募人数',
  unit_hours        DECIMAL(4,1) NOT NULL DEFAULT 1.0 COMMENT '每小时折算工时系数',
  enroll_start      DATETIME     NOT NULL COMMENT '报名开始',
  enroll_end        DATETIME     NOT NULL COMMENT '报名截止',
  checkin_open      DATETIME     NOT NULL COMMENT '签到开放时间',
  checkin_close     DATETIME     NOT NULL COMMENT '签到截止时间',
  checkin_password  CHAR(6)      NOT NULL COMMENT '现场活动口令',
  checkin_secret    CHAR(32)     NOT NULL COMMENT '二维码签名密钥',
  status            ENUM('draft','pending','approved','rejected','offline','finished')
                    NOT NULL DEFAULT 'draft' COMMENT '活动状态机',
  review_comment    VARCHAR(255) DEFAULT NULL COMMENT '审核意见',
  reviewed_by       INT UNSIGNED DEFAULT NULL,
  reviewed_at       DATETIME     DEFAULT NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_act_status (status),
  KEY idx_act_org (organizer_id),
  KEY idx_act_time (start_time),
  KEY idx_act_college (college),
  CONSTRAINT fk_act_organizer FOREIGN KEY (organizer_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='志愿活动';

-- ------------------------------------------------------------
-- 7. 报名记录 (S11 报名撤销 / S12 报名审核)
-- ------------------------------------------------------------
CREATE TABLE enrollments (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  activity_id   INT UNSIGNED NOT NULL,
  user_id       INT UNSIGNED NOT NULL,
  status        ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  applied_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by   INT UNSIGNED DEFAULT NULL,
  reviewed_at   DATETIME     DEFAULT NULL,
  reject_reason VARCHAR(255) DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_enroll_activity_user (activity_id, user_id),
  KEY idx_enroll_user (user_id),
  KEY idx_enroll_status (status),
  CONSTRAINT fk_enroll_activity FOREIGN KEY (activity_id) REFERENCES activities (id) ON DELETE CASCADE,
  CONSTRAINT fk_enroll_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='活动报名';

-- ------------------------------------------------------------
-- 8. 签到签退记录 (S14 签到 / S15 签退 / S19 未签到不发工时)
-- ------------------------------------------------------------
CREATE TABLE checkins (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  activity_id    INT UNSIGNED NOT NULL,
  user_id        INT UNSIGNED NOT NULL,
  enroll_id      INT UNSIGNED DEFAULT NULL,
  checkin_at     DATETIME     NOT NULL,
  checkin_device VARCHAR(120) DEFAULT NULL COMMENT '设备指纹',
  checkin_ip     VARCHAR(45)  DEFAULT NULL,
  checkout_at    DATETIME     DEFAULT NULL,
  checkout_device VARCHAR(120) DEFAULT NULL,
  checkout_ip    VARCHAR(45)  DEFAULT NULL,
  source         ENUM('qrcode','supplement') NOT NULL DEFAULT 'qrcode',
  PRIMARY KEY (id),
  UNIQUE KEY uk_checkin_activity_user (activity_id, user_id),
  KEY idx_checkin_user (user_id),
  KEY idx_checkin_time (checkin_at),
  CONSTRAINT fk_checkin_activity FOREIGN KEY (activity_id) REFERENCES activities (id) ON DELETE CASCADE,
  CONSTRAINT fk_checkin_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='签到签退';

-- ------------------------------------------------------------
-- 9. 扫码日志 (S14 同设备 10 秒内重复扫码只记一次)
-- ------------------------------------------------------------
CREATE TABLE scan_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  activity_id INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED DEFAULT NULL,
  device      VARCHAR(120) DEFAULT NULL,
  action      ENUM('checkin','checkout') NOT NULL,
  ok          TINYINT(1)   NOT NULL DEFAULT 0,
  message     VARCHAR(255) DEFAULT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_scan_dedupe (activity_id, user_id, device, created_at)
) ENGINE=InnoDB COMMENT='扫码行为日志/去重依据';

-- ------------------------------------------------------------
-- 10. 口令尝试次数 (S14 口令错 3 次锁定 1 分钟)
-- ------------------------------------------------------------
CREATE TABLE checkin_attempts (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  activity_id INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED NOT NULL,
  fail_count  INT          NOT NULL DEFAULT 0,
  locked_until DATETIME    DEFAULT NULL,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_attempt (activity_id, user_id)
) ENGINE=InnoDB COMMENT='签到口令错误计数';

-- ------------------------------------------------------------
-- 11. 补签申请 (S16)
-- ------------------------------------------------------------
CREATE TABLE supplements (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  activity_id   INT UNSIGNED NOT NULL,
  user_id       INT UNSIGNED NOT NULL,
  type          ENUM('checkin','checkout') NOT NULL,
  reason        VARCHAR(500) NOT NULL,
  requested_at  DATETIME     NOT NULL COMMENT '补签时间点',
  status        ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by   INT UNSIGNED DEFAULT NULL,
  review_comment VARCHAR(255) DEFAULT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at   DATETIME     DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_supp_activity (activity_id),
  KEY idx_supp_user (user_id),
  CONSTRAINT fk_supp_activity FOREIGN KEY (activity_id) REFERENCES activities (id) ON DELETE CASCADE,
  CONSTRAINT fk_supp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='补签申请';

-- ------------------------------------------------------------
-- 12. 工时记录 (S18 核算 / S19 发放条件 / S20 异常 / S24 回写)
-- ------------------------------------------------------------
CREATE TABLE work_hours (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NOT NULL,
  activity_id    INT UNSIGNED NOT NULL,
  checkin_id     INT UNSIGNED DEFAULT NULL,
  planned_minutes INT         NOT NULL DEFAULT 0 COMMENT '活动计划时长',
  raw_minutes    INT          NOT NULL DEFAULT 0 COMMENT '实际服务分钟数',
  hours          DECIMAL(4,1) NOT NULL DEFAULT 0.0 COMMENT '核定工时',
  rule_snapshot  VARCHAR(255) DEFAULT NULL COMMENT '核算规则快照(可追溯)',
  status         ENUM('granted','withheld','adjusted') NOT NULL DEFAULT 'withheld',
  anomaly_flag   TINYINT(1)   NOT NULL DEFAULT 0,
  anomaly_reason VARCHAR(255) DEFAULT NULL,
  remark         VARCHAR(255) DEFAULT NULL,
  granted_at     DATETIME     DEFAULT NULL,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_wh_user_activity (user_id, activity_id),
  KEY idx_wh_user (user_id),
  KEY idx_wh_status (status),
  KEY idx_wh_anomaly (anomaly_flag),
  CONSTRAINT fk_wh_activity FOREIGN KEY (activity_id) REFERENCES activities (id) ON DELETE CASCADE,
  CONSTRAINT fk_wh_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='工时记录';

-- ------------------------------------------------------------
-- 13. 工时申诉 (S23 提交 / S24 处理回写)
-- ------------------------------------------------------------
CREATE TABLE appeals (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  appeal_no      VARCHAR(30)  NOT NULL COMMENT '申诉单号',
  user_id        INT UNSIGNED NOT NULL,
  work_hour_id   INT UNSIGNED DEFAULT NULL,
  activity_id    INT UNSIGNED DEFAULT NULL,
  reason         VARCHAR(1000) NOT NULL,
  attachment     VARCHAR(255) DEFAULT NULL COMMENT '签到截图',
  status         ENUM('submitted','processing','approved','rejected') NOT NULL DEFAULT 'submitted',
  handler_id     INT UNSIGNED DEFAULT NULL,
  handle_comment VARCHAR(500) DEFAULT NULL,
  adjust_hours   DECIMAL(4,1) DEFAULT NULL COMMENT '调整后的工时',
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at     DATETIME     DEFAULT NULL,
  deadline       DATETIME     DEFAULT NULL COMMENT '3 个工作日办结时限',
  PRIMARY KEY (id),
  UNIQUE KEY uk_appeal_no (appeal_no),
  KEY idx_appeal_user (user_id),
  KEY idx_appeal_status (status),
  CONSTRAINT fk_appeal_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_appeal_wh FOREIGN KEY (work_hour_id) REFERENCES work_hours (id) ON DELETE SET NULL
) ENGINE=InnoDB COMMENT='工时申诉';

-- ------------------------------------------------------------
-- 14. 站内通知 (S12 报名结果 / S03 审批 / S24 申诉结果)
-- ------------------------------------------------------------
CREATE TABLE notifications (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  title      VARCHAR(120) NOT NULL,
  content    VARCHAR(500) DEFAULT NULL,
  type       VARCHAR(30)  NOT NULL DEFAULT 'system',
  is_read    TINYINT(1)   NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_noti_user (user_id, is_read),
  CONSTRAINT fk_noti_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='站内通知';

-- ------------------------------------------------------------
-- 15. 操作日志 (S27 审计 / S04 越权记录)
-- ------------------------------------------------------------
CREATE TABLE audit_logs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED DEFAULT NULL,
  user_name    VARCHAR(50)  DEFAULT NULL,
  action       VARCHAR(50)  NOT NULL COMMENT '动作编码',
  target_type  VARCHAR(30)  DEFAULT NULL,
  target_id    INT UNSIGNED DEFAULT NULL,
  before_value TEXT         DEFAULT NULL,
  after_value  TEXT         DEFAULT NULL,
  ip           VARCHAR(45)  DEFAULT NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_log_user (user_id),
  KEY idx_log_action (action),
  KEY idx_log_time (created_at)
) ENGINE=InnoDB COMMENT='操作日志(保留 180 天)';

-- ------------------------------------------------------------
-- 16. 系统参数配置 (S30 核算规则参数)
-- ------------------------------------------------------------
CREATE TABLE configs (
  config_key   VARCHAR(50)  NOT NULL,
  config_value VARCHAR(255) NOT NULL,
  description  VARCHAR(255) DEFAULT NULL,
  updated_by   INT UNSIGNED DEFAULT NULL,
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (config_key)
) ENGINE=InnoDB COMMENT='系统参数';