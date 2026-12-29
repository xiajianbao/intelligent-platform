# 智能化平台服务部署

完整的新手部署步骤请看 [docs/DEPLOY.md](../docs/DEPLOY.md)。本文件只说明 `deploy/` 目录下各文件的用途，不能代替完整部署指南。

默认示例环境：

```text
Linux 用户：mysqlops
项目目录：/home/mysqlops/mysql-study
V10 主库：192.168.197.128
V11 从库：192.168.197.129
Windows 宿主机：192.168.197.1
```

如果用户名、目录或 IP 不同，请按照 `docs/DEPLOY.md` 修改实际安装后的 systemd 文件和防火墙服务文件。不要直接修改连接配置模板中的真实密码；应先复制到用户目录，再编辑副本。

## 连接配置模板

下面这些文件是模板，复制后修改：

```text
deploy/mysql-web-local.cnf.example
deploy/mysql-web-replica.cnf.example
deploy/mysql-backup.cnf.example
deploy/mysql-replica-exporter.cnf.example
```

复制后的用户配置文件应设置为 `600` 权限。Prometheus 使用的 exporter 配置文件应设置为 `root:prometheus` 和 `640` 权限。

## Web 控制台和防火墙

`ropeway-platform.service` 用于启动 Web 控制台；`ropeway-platform-firewall.service` 用于放行 Windows 宿主机访问 V10 的 22、8088、9090、9093 端口。

完整安装命令见 [docs/DEPLOY.md](../docs/DEPLOY.md) 第 6 节。服务文件名中的 `ropeway-platform` 是为了兼容已有实验环境，页面和项目名称统一显示为“智能化平台”。

## 每日逻辑备份

`mysql-backup.service` 和 `mysql-backup.timer` 用于每天 02:30 执行 `scripts/backup_shop_core.sh`。备份脚本使用当前用户的 `$HOME` 定位 `~/.my-backup.cnf` 和 `~/mysql-study/backups`，不需要手工修改脚本中的用户名。

KySec 可能限制直接执行脚本，因此 service 使用 `/bin/bash < 脚本` 的方式启动。完整安装命令见 [docs/DEPLOY.md](../docs/DEPLOY.md) 第 7 节。

## 复制和监控服务

- `mysql-repl-firewall.service`：V10 放行 V11 访问 3306。
- `mysql-repl-firewall-v10.service`：V11 放行 V10 访问 3306。
- `prometheus-mysqld-exporter-replica.service`：V11 从库 exporter，监听 9105。
- `prometheus/mysql-platform-alert.rules.yml`：Prometheus 告警规则。
- `prometheus/alertmanager.yml`：Alertmanager Webhook 配置。

监控和半同步属于可选扩展，不影响核心 Web 控制台启动；配置步骤见 [docs/DEPLOY.md](../docs/DEPLOY.md) 第 9 节。