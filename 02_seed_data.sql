-- 智能化平台 MySQL 运维项目
-- 02_seed_data.sql
-- 请先执行 01_create_schema.sql，再执行本文件。
-- 本次生成：2 万客户、1000 商品、5000 库存行、5 万订单、15 万订单明细、
-- 约 4.1 万支付、约 3500 退款、3 万库存流水。

USE shop_core;
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

TRUNCATE TABLE inventory_logs;
TRUNCATE TABLE refunds;
TRUNCATE TABLE payments;
TRUNCATE TABLE order_items;
TRUNCATE TABLE orders;
TRUNCATE TABLE inventory;
TRUNCATE TABLE products;
TRUNCATE TABLE customers;
TRUNCATE TABLE warehouses;
TRUNCATE TABLE categories;

SET FOREIGN_KEY_CHECKS = 1;

INSERT INTO categories (id, category_name) VALUES
(1,'手机数码'),(2,'电脑办公'),(3,'家用电器'),(4,'服装鞋包'),
(5,'食品生鲜'),(6,'美妆个护'),(7,'母婴用品'),(8,'运动户外'),
(9,'图书文具'),(10,'家居家装'),(11,'汽车用品'),(12,'珠宝配饰'),
(13,'宠物用品'),(14,'乐器'),(15,'游戏动漫'),(16,'医药保健'),
(17,'旅行箱包'),(18,'厨房用品'),(19,'智能设备'),(20,'其他');

INSERT INTO warehouses (id, warehouse_code, warehouse_name, city) VALUES
(1,'WH-EAST-01','华东一号仓','杭州'),
(2,'WH-NORTH-01','华北一号仓','北京'),
(3,'WH-SOUTH-01','华南一号仓','广州'),
(4,'WH-WEST-01','西南一号仓','成都'),
(5,'WH-CENTRAL-01','华中一号仓','武汉');

SET SESSION cte_max_recursion_depth = 50001;

CREATE TEMPORARY TABLE tmp_numbers (n INT NOT NULL PRIMARY KEY);
INSERT INTO tmp_numbers (n)
WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 50000
)
SELECT n FROM seq;

INSERT INTO customers
(id, customer_no, customer_name, phone, email, member_level, status, created_at)
SELECT n,
       CONCAT('CUST', LPAD(n, 8, '0')),
       CONCAT('客户', LPAD(n, 6, '0')),
       CONCAT('138', LPAD(n, 8, '0')),
       CONCAT('customer', n, '@xinghe.example'),
       ELT(MOD(n - 1, 4) + 1, '普通', '银牌', '金牌', 'VIP'),
       1,
       DATE_SUB('2026-12-25 00:00:00', INTERVAL MOD(n * 53, 180 * 86400) SECOND)
FROM tmp_numbers
WHERE n <= 20000;

INSERT INTO products
(id, sku, product_name, category_id, price, status, created_at)
SELECT n,
       CONCAT('SKU', LPAD(n, 6, '0')),
       CONCAT('运营物资', LPAD(n, 5, '0')),
       MOD(n - 1, 20) + 1,
       ROUND(19.90 + MOD(n * 37, 980) + MOD(n, 100) / 100, 2),
       IF(MOD(n, 50) = 0, 'OFF_SHELF', 'ON_SALE'),
       DATE_SUB('2026-12-25 00:00:00', INTERVAL MOD(n * 29, 365 * 86400) SECOND)
FROM tmp_numbers
WHERE n <= 1000;

INSERT INTO inventory
(product_id, warehouse_id, quantity, locked_quantity, updated_at)
SELECT FLOOR((n - 1) / 5) + 1,
       MOD(n - 1, 5) + 1,
       MOD(n * 17, 500) + 20,
       MOD(n * 7, 15),
       '2026-12-25 00:00:00'
FROM tmp_numbers
WHERE n <= 5000;

INSERT INTO orders
(id, order_no, customer_id, order_status, total_amount,
 order_source, created_at, paid_at, updated_at)
SELECT n,
       CONCAT('ORD', LPAD(n, 10, '0')),
       MOD(n * 13, 20000) + 1,
       CASE
         WHEN MOD(n, 100) < 10 THEN 'NEW'
         WHEN MOD(n, 100) < 65 THEN 'PAID'
         WHEN MOD(n, 100) < 85 THEN 'SHIPPED'
         WHEN MOD(n, 100) < 93 THEN 'CANCELLED'
         ELSE 'REFUNDED'
       END,
       0.00,
       ELT(MOD(n - 1, 4) + 1, 'APP', 'WEB', 'MINI', 'STORE'),
       DATE_SUB('2026-12-25 00:00:00', INTERVAL MOD(n * 97, 90 * 86400) SECOND),
       CASE
         WHEN (MOD(n, 100) BETWEEN 10 AND 84) OR MOD(n, 100) >= 93
         THEN DATE_ADD(
                DATE_SUB('2026-12-25 00:00:00', INTERVAL MOD(n * 97, 90 * 86400) SECOND),
                INTERVAL MOD(n * 31, 3600) SECOND)
         ELSE NULL
       END,
       DATE_SUB('2026-12-25 00:00:00', INTERVAL MOD(n * 97, 90 * 86400) SECOND)
FROM tmp_numbers
WHERE n <= 50000;

INSERT INTO order_items
(order_id, line_no, product_id, quantity, unit_price)
SELECT o.id,
       line_no,
       p.id,
       MOD(o.id + line_no, 3) + 1,
       p.price
FROM orders AS o
JOIN tmp_numbers AS n ON n.n = o.id
CROSS JOIN (
  SELECT 1 AS line_no
  UNION ALL SELECT 2
  UNION ALL SELECT 3
) AS line_nums
JOIN products AS p
  ON p.id = MOD(o.id * 7 + line_nums.line_no * 13, 1000) + 1;

UPDATE orders AS o
JOIN (
  SELECT order_id, SUM(line_amount) AS total_amount
  FROM order_items
  GROUP BY order_id
) AS x ON x.order_id = o.id
SET o.total_amount = x.total_amount;

INSERT INTO payments
(payment_no, order_id, amount, pay_channel, pay_status, paid_at, created_at)
SELECT CONCAT('PAY', LPAD(o.id, 10, '0')),
       o.id,
       o.total_amount,
       ELT(MOD(o.id - 1, 4) + 1, 'ALIPAY', 'WECHAT', 'UNIONPAY', 'BALANCE'),
       IF(o.order_status = 'REFUNDED', 'REFUNDED', 'SUCCESS'),
       o.paid_at,
       o.paid_at
FROM orders AS o
WHERE o.order_status IN ('PAID','SHIPPED','REFUNDED');

INSERT INTO refunds
(refund_no, order_id, amount, reason, refund_status, created_at)
SELECT CONCAT('REF', LPAD(o.id, 10, '0')),
       o.id,
       ROUND(o.total_amount * 0.5, 2),
       ELT(MOD(o.id - 1, 5) + 1, '质量问题', '七天无理由', '物流延迟', '重复下单', '价格保护'),
       'COMPLETED',
       DATE_ADD(o.paid_at, INTERVAL 2 + MOD(o.id, 5) DAY)
FROM orders AS o
WHERE o.order_status = 'REFUNDED';

INSERT INTO inventory_logs
(product_id, warehouse_id, order_id, change_qty, log_type, created_at)
SELECT oi.product_id,
       MOD(oi.order_id - 1, 5) + 1,
       oi.order_id,
       -oi.quantity,
       'ORDER_DEDUCT',
       o.created_at
FROM order_items AS oi
JOIN orders AS o ON o.id = oi.order_id
WHERE oi.order_id <= 10000;

DROP TEMPORARY TABLE tmp_numbers;

ANALYZE TABLE categories, warehouses, customers, products, inventory,
              orders, order_items, payments, refunds, inventory_logs;

SELECT 'shop_core seed data completed' AS result;
