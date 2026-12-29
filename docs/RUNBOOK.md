# 运维操作卡

完整部署步骤见 [DEPLOY.md](DEPLOY.md)。本操作卡用于日常检查、重启验收和常见故障排查。

## 服务器角色

```text
V10：192.168.197.128  主库、Web 控制台、自动备份
V11：192.168.197.129  从库、复制状态查询
```

Prometheus、Alertmanager、主库 exporter、从库 exporter 和 MySQL Router 属于可选扩展，未安装时不影响 MySQL 主从复制和 Web 业务页面。

## 重启验收顺序

建议先重启 V11，确认 MySQL 和复制正常后，再重启 V10。

### V11

```bash
hostname -I
nmcli connection show "有线连接 2" | grep -E 'ipv4.method|ipv4.addresses|ipv4.never-default'
systemctl is-active mysql mysql-repl-firewall-v10.service
sudo mysql --table -e "SELECT @@read_only AS ro, @@super_read_only AS sro, @@event_scheduler AS es;"
sudo mysql -e "SHOW REPLICA STATUS\G" | grep -E "Source_Host|Replica_IO_Running|Replica_SQL_Running|Seconds_Behind_Source|Last_IO_Error|Last_SQL_Error"
```

预期：

- 静态 IP 是 `.129`。
- `systemctl is-active` 输出 `active`。
- `read_only = 1`，`super_read_only = 1`。
- 本机没有启用刷新事件时，Event Scheduler 显示 `OFF` 是正常的。
- 复制 IO/SQL 均为 `Yes`，延迟为 `0`。

### V10 核心服务

```bash
hostname -I
systemctl is-active mysql ropeway-platform ropeway-platform-firewall mysql-backup.timer
sudo mysql --table -e "SELECT @@read_only AS ro, @@super_read_only AS sro, @@event_scheduler AS es;"
sudo ss -lntp | grep -E ':(22|3306|8088)\b'
```

预期：

- 静态 IP 是 `.128`。
- `systemctl is-active` 的四个核心服务均为 `active`。
- 主库可写，`read_only = 0`、`super_read_only = 0`。
- 监听 22、3306、8088 端口。
- 如果已经执行 `07_create_sales_summary.sql`，`event_scheduler` 应为 `ON`；如果显示 `OFF`，可在 V10 执行 `sudo mysql -e "SET PERSIST event_scheduler = ON;"` 后重查。

### V10 可选监控和 Router（装了才检查）

```bash
systemctl is-active prometheus prometheus-alertmanager prometheus-mysqld-exporter prometheus-mysqld-exporter-replica mysqlrouter
sudo ss -lntp | grep -E ':(9090|9093|9104|9105|6446|6447)\b'
```

没有安装对应组件时，命令返回 `inactive` 或 `unknown` 是正常的。

### 可选半同步状态

只有第 9.2 节启用了半同步插件时才执行：

```bash
sudo mysql --table -e "SELECT @@rpl_semi_sync_source_enabled AS source_enabled; SHOW STATUS LIKE 'Rpl_semi_sync_source_clients';"
```

预期 `source_enabled = 1`，客户端数为 `1`。

## 复制异常处理

在 V11 检查：

```bash
sudo mysql -e "SHOW REPLICA STATUS\G" | grep -E "Source_Host|Replica_IO_Running|Replica_SQL_Running|Seconds_Behind_Source|Last_IO_Error|Last_SQL_Error"
```

如果 IO/SQL 线程停止，先尝试：

```bash
sudo mysql -e "STOP REPLICA; START REPLICA;"
```

如果出现复制元数据错误，可在确认 V10 业务数据正常后，在 V11 重置复制通道，并使用 GTID 自动定位重新接回主库。先把 `CHANGE_ME_REPL_PASSWORD` 替换为真实复制密码，再执行：

```sql
STOP REPLICA;
RESET REPLICA ALL;
CHANGE REPLICATION SOURCE TO
  SOURCE_HOST = '192.168.197.128',
  SOURCE_PORT = 3306,
  SOURCE_USER = 'repl_user',
  SOURCE_PASSWORD = 'CHANGE_ME_REPL_PASSWORD',
  SOURCE_AUTO_POSITION = 1,
  GET_SOURCE_PUBLIC_KEY = 1,
  SOURCE_SSL = 1,
  SOURCE_SSL_VERIFY_SERVER_CERT = 0;
START REPLICA;
```

如果 V10/V11 的连接因为大量错误被阻塞，在对应数据库服务器上执行：

```bash
sudo mysql -e "FLUSH HOSTS;"
```

然后检查 `Last_IO_Error` 和 `Last_SQL_Error`，不要反复执行 `START REPLICA` 掩盖真实错误。

## 备份与恢复

手工执行逻辑备份：

```bash
bash < ~/mysql-study/scripts/backup_shop_core.sh
```

查看定时器和备份：

```bash
systemctl list-timers mysql-backup.timer --no-pager
ls -lh ~/mysql-study/backups/shop_core-*.sql.gz*
(cd ~/mysql-study/backups && sha256sum -c shop_core-*.sql.gz.sha256)
```

逻辑备份恢复应在独立临时 MySQL 实例中进行，不要直接覆盖在线业务库。恢复验证时至少检查：

```sql
SELECT COUNT(*) AS orders FROM shop_core.orders;
SELECT COUNT(*) AS products FROM shop_core.products;
SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = 'shop_core';
SHOW EVENTS FROM shop_core;
```

`mysqldump` 备份包含业务数据、触发器、事件和视图，但不包含 `mysql` 系统库中的账号。账号应通过部署 SQL 脚本或单独的账号管理流程恢复。

## 告警检查（可选监控）

```bash
curl -sG http://127.0.0.1:9090/api/v1/query \
  --data-urlencode 'query=ALERTS{alertstate="firing"}'
curl -s http://127.0.0.1:9093/api/v1/alerts
curl -s http://127.0.0.1:8088/api/alert-notifications
```

## Web 控制台检查

```bash
systemctl is-active ropeway-platform.service
journalctl -u ropeway-platform.service -n 100 --no-pager
curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:8088/api/dashboard
curl -s http://127.0.0.1:8088/api/dashboard | head -c 300; echo
```

Windows 浏览器无法打开时，先在 Windows PowerShell 检查：

```powershell
Test-NetConnection 192.168.197.128 -Port 8088
```

如果 V10 本机能访问、Windows 不能访问，检查：

```bash
systemctl is-active ropeway-platform-firewall.service
sudo iptables -L INPUT -n --line-numbers
```

## 安全提醒

- 修改占位密码后再执行 SQL 脚本。
- 不要把 `.cnf`、备份文件、私钥或真实密码提交到 Git。
- 不要直接覆盖在线业务库做恢复演练。
- 仅在两台隔离实验虚拟机中使用本项目配置。