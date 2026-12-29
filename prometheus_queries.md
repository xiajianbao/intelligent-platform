# 智能化平台 Prometheus 浏览器查询

本页属于可选监控扩展。请先完成 `docs/DEPLOY.md` 第 9.1 节并确认 Prometheus 正在运行。

浏览器入口：

```text
http://192.168.197.128:9090/graph
```

如果 Windows 宿主机无法打开，请确认 V10 上的 `ropeway-platform-firewall.service` 已经启用；它负责放行 Windows 到 V10 的 `9090` 和 `9093` 端口。

## 基础监控查询

```promql
up
```

```promql
mysql_up
```

```promql
mysql_global_status_threads_connected
```

```promql
mysql_global_status_threads_running
```

```promql
mysql_global_status_questions
```

```promql
rate(mysql_global_status_questions[2m])
```

```promql
mysql_global_status_slow_queries
```

```promql
mysql_global_status_innodb_buffer_pool_read_requests
```

```promql
rate(mysql_global_status_innodb_buffer_pool_read_requests[2m])
```

```promql
rate(mysql_global_status_innodb_buffer_pool_reads[2m])
```

```promql
mysql_global_status_innodb_buffer_pool_pages_free
```

```promql
mysql_global_status_innodb_buffer_pool_pages_dirty
```

如果同时配置了主库和从库 exporter，可以在查询后加上任务标签，例如：

```promql
mysql_up{job="mysql"}
```

```promql
mysql_up{job="mysql_replica"}
```

## 常用页面路径

```text
/graph       指标查询和折线图
/targets     查看已配置的采集目标
/alerts      查看当前告警
/rules       查看告警规则
```

`/targets` 中显示哪些任务取决于 `/etc/prometheus/prometheus.yml` 的 `scrape_configs`，不要求固定为三个目标。

## 推荐观察顺序

1. 确认 `up` 和 `mysql_up` 都是 1。
2. 观察 `mysql_global_status_questions` 和 `rate(...[2m])` 在业务查询期间的变化。
3. 执行较重的订单查询时，观察 Buffer Pool 请求量和磁盘读。
4. 停止 `prometheus-mysqld-exporter-replica`，观察 `MySQLReplicaExporterDown` 告警；重新启动后观察告警恢复。