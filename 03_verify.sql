-- 03_verify.sql
USE shop_core;

SELECT 'customers' AS table_name, COUNT(*) AS row_count FROM customers
UNION ALL SELECT 'products', COUNT(*) FROM products
UNION ALL SELECT 'inventory', COUNT(*) FROM inventory
UNION ALL SELECT 'orders', COUNT(*) FROM orders
UNION ALL SELECT 'order_items', COUNT(*) FROM order_items
UNION ALL SELECT 'payments', COUNT(*) FROM payments
UNION ALL SELECT 'refunds', COUNT(*) FROM refunds
UNION ALL SELECT 'inventory_logs', COUNT(*) FROM inventory_logs;

SELECT order_status, COUNT(*) AS order_count, ROUND(SUM(total_amount),2) AS total_amount
FROM orders
GROUP BY order_status
ORDER BY order_count DESC;

SELECT 'paid_order_gmv' AS metric, ROUND(SUM(total_amount),2) AS value
FROM orders
WHERE order_status IN ('PAID','SHIPPED');

SELECT COUNT(*) AS payment_difference_orders
FROM v_payment_reconciliation
WHERE order_status IN ('PAID','SHIPPED','REFUNDED')
  AND ABS(difference_amount) > 0.01;

SELECT * FROM v_daily_sales
ORDER BY sale_date DESC
LIMIT 10;
