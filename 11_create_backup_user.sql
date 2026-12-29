-- 11_create_backup_user.sql
-- 创建最小权限的逻辑备份账号（MySQL 8 默认认证方式）。
-- 请在 V10 主库执行。

USE shop_core;

CREATE USER IF NOT EXISTS 'backup_user'@'127.0.0.1'
  IDENTIFIED BY 'CHANGE_ME_BACKUP_PASSWORD';

ALTER USER 'backup_user'@'127.0.0.1'
  IDENTIFIED BY 'CHANGE_ME_BACKUP_PASSWORD';

GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES
  ON shop_core.* TO 'backup_user'@'127.0.0.1';

GRANT PROCESS, REPLICATION CLIENT
  ON *.* TO 'backup_user'@'127.0.0.1';

FLUSH PRIVILEGES;

SHOW GRANTS FOR 'backup_user'@'127.0.0.1';