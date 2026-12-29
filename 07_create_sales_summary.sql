-- 07_create_sales_summary.sql
-- 创建热销物资汇总表，并通过 MySQL Event Scheduler 每 5 分钟刷新一次。
-- 请在 V10 主库执行，事件只在主库执行，结果通过复制同步到 V11。

USE shop_core;

CREATE TABLE IF NOT EXISTS product_sales_summary (
  product_id BIGINT UNSIGNED NOT NULL,
  sold_quantity BIGINT NOT NULL DEFAULT 0,
  sales_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (product_id),
  KEY idx_product_sales_rank (sold_quantity, sales_amount),
  CONSTRAINT fk_product_sales_summary_product
    FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB;

REPLACE INTO product_sales_summary (product_id, sold_quantity, sales_amount, updated_at)
SELECT oi.product_id,
       SUM(oi.quantity) AS sold_quantity,
       ROUND(SUM(oi.line_amount), 2) AS sales_amount,
       NOW() AS updated_at
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
WHERE o.order_status IN ('PAID','SHIPPED')
GROUP BY oi.product_id;

CREATE EVENT IF NOT EXISTS ev_refresh_product_sales_summary
ON SCHEDULE EVERY 5 MINUTE
STARTS CURRENT_TIMESTAMP
DO
  REPLACE INTO product_sales_summary (product_id, sold_quantity, sales_amount, updated_at)
  SELECT oi.product_id,
         SUM(oi.quantity) AS sold_quantity,
         ROUND(SUM(oi.line_amount), 2) AS sales_amount,
         NOW() AS updated_at
  FROM orders AS o
  JOIN order_items AS oi ON oi.order_id = o.id
  WHERE o.order_status IN ('PAID','SHIPPED')
  GROUP BY oi.product_id;

SELECT @@event_scheduler AS event_scheduler;
SELECT COUNT(*) AS summary_rows FROM product_sales_summary;
SHOW EVENTS FROM shop_core LIKE 'ev_refresh_product_sales_summary';