-- 06_enable_product_crud.sql
-- 已部署过 Web 控制台的项目，执行本脚本为物资管理页面开启 products 表增删改权限。
-- 仅开放本地 Web 服务使用的 127.0.0.1 账号，不开放订单、支付等核心业务表写权限。

USE shop_core;

GRANT INSERT, UPDATE, DELETE ON shop_core.products TO 'shop_web'@'127.0.0.1';
FLUSH PRIVILEGES;

SHOW GRANTS FOR 'shop_web'@'127.0.0.1';