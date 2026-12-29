-- 05_create_web_user.sql
-- 为智能化平台 Web 控制台创建业务账号。
-- 业务数据只读，仅允许通过 V10 本机 Web 服务维护 products 物资资料表。
-- 请在 V10 主库执行；账号和授权会通过复制同步到 V11。
-- 执行前请把 CHANGE_ME_SHOP_WEB_PASSWORD 替换为自己的强密码。
-- 默认主机 192.168.197.128 是 V10 的 IP；若 IP 不同，请同时替换。

USE shop_core;

CREATE USER IF NOT EXISTS 'shop_web'@'127.0.0.1'
  IDENTIFIED BY 'CHANGE_ME_SHOP_WEB_PASSWORD';
ALTER USER 'shop_web'@'127.0.0.1'
  IDENTIFIED BY 'CHANGE_ME_SHOP_WEB_PASSWORD';

CREATE USER IF NOT EXISTS 'shop_web'@'192.168.197.128'
  IDENTIFIED BY 'CHANGE_ME_SHOP_WEB_PASSWORD';
ALTER USER 'shop_web'@'192.168.197.128'
  IDENTIFIED BY 'CHANGE_ME_SHOP_WEB_PASSWORD';

GRANT SELECT ON shop_core.* TO 'shop_web'@'127.0.0.1';
GRANT PROCESS, REPLICATION CLIENT ON *.* TO 'shop_web'@'127.0.0.1';
GRANT INSERT, UPDATE, DELETE ON shop_core.products TO 'shop_web'@'127.0.0.1';

GRANT SELECT ON shop_core.* TO 'shop_web'@'192.168.197.128';
GRANT PROCESS, REPLICATION CLIENT ON *.* TO 'shop_web'@'192.168.197.128';

FLUSH PRIVILEGES;

SHOW GRANTS FOR 'shop_web'@'127.0.0.1';
SHOW GRANTS FOR 'shop_web'@'192.168.197.128';
