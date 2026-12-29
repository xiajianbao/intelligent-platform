-- 08_create_order_archive.sql
-- 创建按月分区的历史订单归档表演示。
-- 请在 V10 主库执行。

USE shop_core;

DROP TABLE IF EXISTS orders_archive;

CREATE TABLE orders_archive (
  id BIGINT UNSIGNED NOT NULL,
  order_no VARCHAR(30) NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  order_status VARCHAR(12) NOT NULL,
  total_amount DECIMAL(14,2) NOT NULL,
  order_source VARCHAR(12) NOT NULL,
  created_at DATETIME NOT NULL,
  paid_at DATETIME NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id, created_at),
  KEY idx_archive_created (created_at),
  KEY idx_archive_status_created (order_status, created_at)
) ENGINE=InnoDB
PARTITION BY RANGE COLUMNS(created_at) (
  PARTITION p202610 VALUES LESS THAN ('2026-11-01'),
  PARTITION p202611 VALUES LESS THAN ('2026-12-01'),
  PARTITION p202612 VALUES LESS THAN ('2027-01-01'),
  PARTITION pmax VALUES LESS THAN (MAXVALUE)
);

INSERT INTO orders_archive
(id, order_no, customer_id, order_status, total_amount, order_source, created_at, paid_at, updated_at)
SELECT id, order_no, customer_id, order_status, total_amount, order_source, created_at, paid_at, updated_at
FROM orders;

SELECT COUNT(*) AS archived_orders FROM orders_archive;

SELECT PARTITION_NAME, TABLE_ROWS
FROM information_schema.PARTITIONS
WHERE TABLE_SCHEMA = 'shop_core' AND TABLE_NAME = 'orders_archive'
ORDER BY PARTITION_ORDINAL_POSITION;