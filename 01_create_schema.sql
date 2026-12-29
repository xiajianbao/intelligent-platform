-- 智能化平台 MySQL 运维项目
-- 01_create_schema.sql
-- 用途：创建 shop_core 业务库、表、索引、约束和业务视图。
-- 适合 MySQL 8.0.x。

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP DATABASE IF EXISTS shop_core;
CREATE DATABASE shop_core
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE shop_core;

CREATE TABLE categories (
  id INT NOT NULL,
  category_name VARCHAR(50) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_category_name (category_name)
) ENGINE=InnoDB;

CREATE TABLE warehouses (
  id INT NOT NULL,
  warehouse_code VARCHAR(20) NOT NULL,
  warehouse_name VARCHAR(80) NOT NULL,
  city VARCHAR(30) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_warehouse_code (warehouse_code)
) ENGINE=InnoDB;

CREATE TABLE customers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_no VARCHAR(20) NOT NULL,
  customer_name VARCHAR(50) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(100) NOT NULL,
  member_level VARCHAR(10) NOT NULL,
  status TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_customer_no (customer_no),
  UNIQUE KEY uk_customer_phone (phone),
  KEY idx_customer_created_at (created_at)
) ENGINE=InnoDB;

CREATE TABLE products (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku VARCHAR(30) NOT NULL,
  product_name VARCHAR(100) NOT NULL,
  category_id INT NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'ON_SALE',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_product_sku (sku),
  KEY idx_product_category_status (category_id, status),
  KEY idx_product_created_at (created_at),
  CONSTRAINT fk_product_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT chk_product_price CHECK (price > 0),
  CONSTRAINT chk_product_status CHECK (status IN ('ON_SALE','OFF_SHELF'))
) ENGINE=InnoDB;

CREATE TABLE inventory (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  warehouse_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 0,
  locked_quantity INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_inventory_product_warehouse (product_id, warehouse_id),
  KEY idx_inventory_warehouse (warehouse_id),
  CONSTRAINT fk_inventory_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_inventory_warehouse FOREIGN KEY (warehouse_id) REFERENCES warehouses (id),
  CONSTRAINT chk_inventory_quantity CHECK (quantity >= 0),
  CONSTRAINT chk_inventory_locked CHECK (locked_quantity >= 0 AND locked_quantity <= quantity)
) ENGINE=InnoDB;

CREATE TABLE orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_no VARCHAR(30) NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  order_status VARCHAR(12) NOT NULL,
  total_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  order_source VARCHAR(12) NOT NULL,
  created_at DATETIME NOT NULL,
  paid_at DATETIME NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_order_no (order_no),
  KEY idx_order_customer_created (customer_id, created_at),
  KEY idx_order_status_created (order_status, created_at),
  KEY idx_order_created_at (created_at),
  CONSTRAINT fk_order_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT chk_order_status CHECK (order_status IN ('NEW','PAID','SHIPPED','CANCELLED','REFUNDED')),
  CONSTRAINT chk_order_total_amount CHECK (total_amount >= 0)
) ENGINE=InnoDB;

CREATE TABLE order_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  line_no SMALLINT NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(12,2) NOT NULL,
  line_amount DECIMAL(14,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uk_order_line (order_id, line_no),
  KEY idx_order_item_product (product_id),
  CONSTRAINT fk_order_item_order FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT fk_order_item_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_order_item_quantity CHECK (quantity > 0),
  CONSTRAINT chk_order_item_price CHECK (unit_price > 0)
) ENGINE=InnoDB;

CREATE TABLE payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_no VARCHAR(30) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  pay_channel VARCHAR(16) NOT NULL,
  pay_status VARCHAR(16) NOT NULL,
  paid_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_payment_no (payment_no),
  KEY idx_payment_order (order_id),
  KEY idx_payment_paid_at (paid_at),
  CONSTRAINT fk_payment_order FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT chk_payment_amount CHECK (amount > 0),
  CONSTRAINT chk_payment_status CHECK (pay_status IN ('SUCCESS','FAILED','REFUNDED'))
) ENGINE=InnoDB;

CREATE TABLE refunds (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  refund_no VARCHAR(30) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  reason VARCHAR(100) NOT NULL,
  refund_status VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_refund_no (refund_no),
  KEY idx_refund_order_created (order_id, created_at),
  CONSTRAINT fk_refund_order FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT chk_refund_amount CHECK (amount > 0),
  CONSTRAINT chk_refund_status CHECK (refund_status IN ('PENDING','APPROVED','REJECTED','COMPLETED'))
) ENGINE=InnoDB;

CREATE TABLE inventory_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  warehouse_id INT NOT NULL,
  order_id BIGINT UNSIGNED NULL,
  change_qty INT NOT NULL,
  log_type VARCHAR(20) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_inventory_log_product_time (product_id, created_at),
  KEY idx_inventory_log_order (order_id),
  CONSTRAINT fk_inventory_log_product FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_inventory_log_warehouse FOREIGN KEY (warehouse_id) REFERENCES warehouses (id),
  CONSTRAINT fk_inventory_log_order FOREIGN KEY (order_id) REFERENCES orders (id)
) ENGINE=InnoDB;

CREATE OR REPLACE VIEW v_daily_sales AS
SELECT DATE(o.created_at) AS sale_date,
       COUNT(*) AS order_count,
       SUM(o.total_amount) AS gmv,
       ROUND(AVG(o.total_amount), 2) AS avg_order_amount
FROM orders AS o
WHERE o.order_status IN ('PAID','SHIPPED')
GROUP BY DATE(o.created_at);

CREATE OR REPLACE VIEW v_customer_order_summary AS
SELECT c.id AS customer_id,
       c.customer_no,
       c.customer_name,
       c.member_level,
       COUNT(o.id) AS order_count,
       COALESCE(SUM(CASE WHEN o.order_status IN ('PAID','SHIPPED') THEN o.total_amount ELSE 0 END), 0) AS paid_amount,
       MAX(o.created_at) AS last_order_at
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
GROUP BY c.id, c.customer_no, c.customer_name, c.member_level;

CREATE OR REPLACE VIEW v_low_stock AS
SELECT p.id AS product_id,
       p.sku,
       p.product_name,
       w.warehouse_name,
       i.quantity,
       i.locked_quantity,
       (i.quantity - i.locked_quantity) AS available_quantity
FROM inventory AS i
JOIN products AS p ON p.id = i.product_id
JOIN warehouses AS w ON w.id = i.warehouse_id
WHERE (i.quantity - i.locked_quantity) < 50;

CREATE OR REPLACE VIEW v_unpaid_orders AS
SELECT o.id AS order_id,
       o.order_no,
       o.customer_id,
       o.total_amount,
       o.created_at
FROM orders AS o
WHERE o.order_status = 'NEW';

CREATE OR REPLACE VIEW v_payment_reconciliation AS
SELECT o.id AS order_id,
       o.order_no,
       o.order_status,
       o.total_amount AS order_amount,
       COALESCE(p.paid_amount, 0) AS payment_amount,
       ROUND(o.total_amount - COALESCE(p.paid_amount, 0), 2) AS difference_amount
FROM orders AS o
LEFT JOIN (
  SELECT order_id, SUM(amount) AS paid_amount
  FROM payments
  WHERE pay_status IN ('SUCCESS','REFUNDED')
  GROUP BY order_id
) AS p ON p.order_id = o.id;

SET FOREIGN_KEY_CHECKS = 1;

SELECT 'shop_core schema created' AS result;
