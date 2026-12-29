-- 09_add_fulltext_index.sql
-- 为物资名称增加中文 ngram 全文索引（已有项目一次性执行）。
-- MySQL 8 的 ngram 分词大小为 2 时，建议使用不少于 2 个字符的关键词。

USE shop_core;

ALTER TABLE products
  ADD FULLTEXT INDEX ft_product_name (product_name) WITH PARSER ngram;