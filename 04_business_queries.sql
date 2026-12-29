-- 04_business_queries.sql
USE shop_core;

-- 最近 10 天日销售趋势
SELECT * FROM v_daily_sales
ORDER BY sale_date DESC
LIMIT 10;

-- 热销商品 TOP 10
SELECT p.sku, p.product_name,
       SUM(oi.quantity) AS sold_quantity,
       ROUND(SUM(oi.line_amount),2) AS sales_amount
FROM order_items AS oi
JOIN orders AS o ON o.id = oi.order_id
JOIN products AS p ON p.id = oi.product_id
WHERE o.order_status IN ('PAID','SHIPPED')
GROUP BY p.id, p.sku, p.product_name
ORDER BY sold_quantity DESC
LIMIT 10;

-- 高价值客户 TOP 10
SELECT customer_no, customer_name, member_level,
       order_count, paid_amount, last_order_at
FROM v_customer_order_summary
ORDER BY paid_amount DESC
LIMIT 10;

-- 低库存商品 TOP 20
SELECT * FROM v_low_stock
ORDER BY available_quantity ASC
LIMIT 20;

-- 未支付订单汇总
SELECT COUNT(*) AS unpaid_order_count,
       ROUND(SUM(total_amount),2) AS unpaid_amount
FROM v_unpaid_orders;

-- 各支付渠道统计
SELECT pay_channel,
       COUNT(*) AS payment_count,
       ROUND(SUM(amount),2) AS payment_amount
FROM payments
WHERE pay_status = 'SUCCESS'
GROUP BY pay_channel
ORDER BY payment_amount DESC;
