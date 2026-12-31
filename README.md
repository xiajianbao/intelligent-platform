# 智能化平台 MySQL 运维项目

一套面向 MySQL 8.0 运维实战的企业化学习项目，包含业务数据库、GTID 主从复制、半同步复制、延迟复制、监控告警、逻辑备份与恢复、MySQL Router 读写分离、Web 管理后台和性能优化练习。

> 适用环境：银河麒麟 V10 SP1、MySQL 8.0.x、两台虚拟机（V10 主库、V11 从库）。三节点 MGR/InnoDB Cluster 为可选扩展，需要第三台虚拟机，详见 [docs/MGR.md](docs/MGR.md)。
>
> 仓库中所有密码都是占位符。部署前请替换为自己的强密码，不要把真实密码、`.cnf` 文件或备份文件提交到 GitHub。

## 新手从这里开始

本项目不是一键自动安装脚本。请按照 [docs/DEPLOY.md](docs/DEPLOY.md) 在两台虚拟机上分步执行，文档中的每条命令都标明了执行机器。

部署前只需要准备和修改下面几类值，不需要修改 Python 代码：

| 需要准备的值 | 示例 | 说明 |
|---|---|---|
| V10 主库 IP | `192.168.197.128` | 写在 `05_create_web_user.sql`、V11 复制命令、V11 防火墙服务和可选 exporter 账号 SQL 中 |
| V11 从库 IP | `192.168.197.129` | 写入 V10 复制账号 SQL、连接配置和 V10 防火墙服务 |
| Windows 宿主机 IP | `192.168.197.1` | 写入 `deploy/ropeway-platform-firewall.service`，用于从浏览器访问 V10 |
| Linux 用户和主组 | `mysqlops` | 登录虚拟机后，按 `docs/DEPLOY.md` 第 6、7 节用 `sed` 自动替换成当前用户 |
| 复制账号密码 | `CHANGE_ME_REPL_PASSWORD` | 在 V10 创建 `repl_user`、在 V11 启动复制时使用 |
| Web 账号密码 | `CHANGE_ME_SHOP_WEB_PASSWORD` | 修改 `05_create_web_user.sql` 和本机 Web 连接文件 |
| 备份账号密码 | `CHANGE_ME_BACKUP_PASSWORD` | 修改 `11_create_backup_user.sql` 和备份连接文件 |
| 监控账号密码（可选） | `CHANGE_ME_EXPORTER_PASSWORD` | 仅第 9 节监控扩展需要 |

直接修改 SQL 文件中的密码后，注意不要把带真实密码的文件提交到 Git。`deploy/*.example` 只是模板，请先复制成 `~/.my-*.cnf` 或 `~/.mysql-replica.my.cnf` 等实际配置文件，再修改副本。

## 技术栈

- 银河麒麟 V10 SP1
- MySQL 8.0.x
- GTID 主从复制、TLS 加密连接
- 可选：半同步复制、延迟复制、Clone Plugin
- `mysqldump`、`systemd timer`、SHA256 校验、7 天备份保留
- 可选：Prometheus、mysqld_exporter、Alertmanager
- 可选：MySQL Router 读写分离
- Python 3 标准库 Web 控制台
- systemd、iptables、nmcli

## 项目内容

### 核心部署内容

- 业务库 `shop_core`：客户、物资、库存、订单、订单明细、支付、退款、库存流水
- 初始种子数据：2 万客户、1000 个物资、5 万订单、15 万订单明细
- Web 控制台：监控总览、运营订单、物资与库存、物资管理、数据同步、监控告警
- 物资管理：新增、修改、删除、分页、搜索、分类和状态筛选
- V10 到 V11 的 GTID 主从复制、TLS 连接和只读保护
- 每日自动逻辑备份、SHA256 校验和 7 天保留
- systemd 服务托管、iptables 自动放行规则

### 可选学习内容

- 中文 `ngram` 全文索引和 `MATCH ... AGAINST` 查询
- JSON 扩展属性和存储生成列索引
- 物资变更审计表和三支触发器
- Event Scheduler 汇总表和慢查询练习
- 半同步复制和超时降级
- 延迟复制和误操作恢复演练
- Clone Plugin 在线克隆和恢复验证
- Prometheus 规则、Alertmanager 和平台 Webhook 通知
- MySQL Router 读写分离
- 事务隔离级别、MVCC、分区表、CTE 和窗口函数

这些可选内容用于后续学习，不是 Web 控制台启动的前置条件。`docs/DEPLOY.md` 以核心部署为主，第 9 节补充监控和半同步基础配置。

## 目录结构

```text
01_create_schema.sql        创建数据库、表、约束、索引和视图
02_seed_data.sql            导入模拟企业数据
03_verify.sql               数据量和支付对账校验
04_business_queries.sql     经营报表查询
05_create_web_user.sql      Web 业务账号和权限模板
06_enable_product_crud.sql  旧环境补授权脚本，新部署通常不需要
07_create_sales_summary.sql 热销汇总表和每 5 分钟刷新事件
08_create_order_archive.sql 按时间分区归档演练
09_add_fulltext_index.sql   中文 ngram 全文索引
10_create_product_audit.sql 物资变更审计表和触发器
11_create_backup_user.sql   最小权限逻辑备份账号模板
scripts/                    备份脚本
deploy/                     systemd、防火墙、备份和监控配置模板
web/                        Web 控制台（Python 标准库 + 本地 CSS/JS）
docs/DEPLOY.md              新手完整部署步骤
docs/RUNBOOK.md             运维和重启验收操作卡
docs/MGR.md                 三节点 MGR/InnoDB Cluster 扩展指南
docs/images/                页面示例截图
prometheus_queries.md       Prometheus 查询示例
```

## 部署流程总览

完整命令请以 [docs/DEPLOY.md](docs/DEPLOY.md) 为准。不要跳过文档中的修改密码和修改 IP 步骤。

1. 准备两台虚拟机、固定 IP、确认 SSH/终端可登录，并安装 MySQL 8.0、git 和 curl。
2. 在 V10 和 V11 分别下载本项目。
3. 在 V10 配置 MySQL 主库、创建复制账号、导入 `shop_core`、创建 Web 和备份账号。
4. 在 V11 配置只读从库，使用复制账号启动 GTID 复制并等待同步完成。
5. 在 V10 创建 Web 和备份连接文件，测试三个数据库连接。
6. 在 V10 部署防火墙、Web 控制台和每日自动备份。
7. 按 `docs/DEPLOY.md` 第 8 节完成 V10、V11 和浏览器验收。

部署成功后，在 Windows 浏览器打开：

```text
http://192.168.197.128:8088/
```

如果 V10 使用了其他 IP，请使用实际 V10 IP。

## 数据与验证参考

在全新的种子数据环境中，核心验收值应为：

```text
orders         50000
products       1000
customers      20000
order_items    150000
V11 复制状态   Replica_IO_Running = Yes
V11 复制状态   Replica_SQL_Running = Yes
V11 复制延迟   Seconds_Behind_Source = 0
```

`10_create_product_audit.sql` 是可选练习。执行并新增、修改、删除测试物资后，`product_audit_log` 才会出现对应审计记录；全新部署时审计表还没有记录。

逻辑备份恢复演练应在独立的临时 MySQL 实例中进行，不能直接覆盖在线业务库。仓库中的备份脚本会生成 `.sql.gz` 和 `.sql.gz.sha256`，校验文件使用相对文件名，便于复制到 Windows 或其他机器后继续执行 `sha256sum -c`。

## 备份与恢复

- 每日 `02:30` 由 systemd timer 自动执行逻辑备份
- 使用 `mysqldump --single-transaction` 保证一致性
- 备份文件使用 gzip 压缩，并生成 `.sha256` 校验文件
- 本地自动保留最近 7 天的备份
- 逻辑备份包含表、触发器、事件和业务数据，不包含 MySQL 系统账号
- 重要备份应复制到 Windows 或外部存储
- 恢复验证应在独立临时 MySQL 实例中进行

## 安全说明

- 仓库中的密码均为占位符，部署前必须替换
- `.cnf` 文件、真实备份、日志和私钥已通过 `.gitignore` 排除
- Web 业务账号只拥有 V10 本机 `shop_core.products` 的写权限
- Web 查询 V11 的账号只有只读和复制状态查询权限
- 不要把实验环境直接暴露到公网
- 生产环境应使用密钥管理、最小权限和审计机制

## 服务名说明

systemd 服务文件名保留 `ropeway-platform.service` 和 `ropeway-platform-firewall.service`，是为了兼容已有实验环境；页面标题、项目名称和 Web 展示内容统一为“智能化平台”。

## 两台机器阶段边界

基础部署使用 V10、V11 两台虚拟机完成主从、TLS、可选半同步、可选延迟复制、备份恢复和 Web 展示。三节点 MGR/InnoDB Cluster 属于可选扩展，需要 V10、V11、V12 三台虚拟机，详见 [docs/MGR.md](docs/MGR.md)。

## 用途说明

本项目用于 MySQL 运维学习和作品展示，不包含生产环境配置。部署到自己的环境前，请根据实际情况修改 IP、主机名、目录、密码和 systemd 路径。