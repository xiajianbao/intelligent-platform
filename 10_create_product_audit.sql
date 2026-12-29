-- 10_create_product_audit.sql
-- 为物资资料表创建变更审计日志和触发器。使用 USER() 记录实际客户端账号。
-- 请在 V10 主库执行。触发器在写入 products 时自动记录审计信息。

USE shop_core;

CREATE TABLE IF NOT EXISTS product_audit_log (
  audit_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  action VARCHAR(10) NOT NULL,
  old_sku VARCHAR(30) NULL,
  new_sku VARCHAR(30) NULL,
  old_name VARCHAR(100) NULL,
  new_name VARCHAR(100) NULL,
  old_price DECIMAL(12,2) NULL,
  new_price DECIMAL(12,2) NULL,
  old_status VARCHAR(12) NULL,
  new_status VARCHAR(12) NULL,
  changed_by VARCHAR(100) NOT NULL,
  changed_at DATETIME NOT NULL,
  PRIMARY KEY (audit_id),
  KEY idx_product_audit_product_time (product_id, changed_at),
  KEY idx_product_audit_action_time (action, changed_at)
) ENGINE=InnoDB;

DROP TRIGGER IF EXISTS trg_products_audit_ai;
DROP TRIGGER IF EXISTS trg_products_audit_au;
DROP TRIGGER IF EXISTS trg_products_audit_ad;

CREATE TRIGGER trg_products_audit_ai
AFTER INSERT ON products
FOR EACH ROW
INSERT INTO product_audit_log
(product_id, action, new_sku, new_name, new_price, new_status, changed_by, changed_at)
VALUES
(NEW.id, 'INSERT', NEW.sku, NEW.product_name, NEW.price, NEW.status, USER(), NOW());

CREATE TRIGGER trg_products_audit_au
AFTER UPDATE ON products
FOR EACH ROW
INSERT INTO product_audit_log
(product_id, action, old_sku, new_sku, old_name, new_name, old_price, new_price,
 old_status, new_status, changed_by, changed_at)
VALUES
(OLD.id, 'UPDATE', OLD.sku, NEW.sku, OLD.product_name, NEW.product_name,
 OLD.price, NEW.price, OLD.status, NEW.status, USER(), NOW());

CREATE TRIGGER trg_products_audit_ad
AFTER DELETE ON products
FOR EACH ROW
INSERT INTO product_audit_log
(product_id, action, old_sku, old_name, old_price, old_status, changed_by, changed_at)
VALUES
(OLD.id, 'DELETE', OLD.sku, OLD.product_name, OLD.price, OLD.status, USER(), NOW());

SELECT TRIGGER_NAME, EVENT_MANIPULATION, ACTION_TIMING
FROM information_schema.TRIGGERS
WHERE TRIGGER_SCHEMA = 'shop_core'
  AND EVENT_OBJECT_TABLE = 'products'
ORDER BY TRIGGER_NAME;