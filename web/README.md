# 智能化平台 Web 控制台部署

完整的新手部署步骤见 [docs/DEPLOY.md](../docs/DEPLOY.md)。本文件只说明 Web 控制台本身的配置和排查方法。

Web 控制台使用 Python 3 标准库和本地 CSS/JS，不依赖 CDN。正式运行由 systemd 托管，不需要一直打开终端。

## 1. Web 账号和权限

在 V10 执行：

```bash
cd ~/mysql-study
sudo mysql < 05_create_web_user.sql
```

执行前必须先按 `docs/DEPLOY.md` 第 3.1 节把 `05_create_web_user.sql` 中的 `CHANGE_ME_SHOP_WEB_PASSWORD` 替换为自己的 Web 密码，并把 V10 IP 改成真实 IP（如果与默认值不同）。

`05` 中已经包含 `products` 表增删改授权，所以新部署不需要再执行 `06_enable_product_crud.sql`。`06` 只用于给旧环境补授权。

Web 账号权限如下：

- 在 V10 本机连接时，对 `shop_core.*` 只有只读权限。
- 在 V10 本机连接时，允许对 `shop_core.products` 执行 `INSERT`、`UPDATE`、`DELETE`。
- 可以查询 MySQL 进程和复制状态，用于页面展示。
- 不允许修改订单、支付、退款等核心业务表。
- 连接 V11 的账号只授予只读和复制状态查询权限。

不要在 V11 手工执行 `05_create_web_user.sql`。账号和授权应从 V10 通过复制自动同步。

## 2. 创建连接配置文件

在 V10 的项目目录执行：

```bash
cd ~/mysql-study
cp deploy/mysql-web-local.cnf.example ~/.my-shop-web-local.cnf
cp deploy/mysql-web-replica.cnf.example ~/.my-shop-web-replica.cnf
chmod 600 ~/.my-shop-web-local.cnf ~/.my-shop-web-replica.cnf
```

编辑 `~/.my-shop-web-local.cnf`：

```bash
nano ~/.my-shop-web-local.cnf
```

内容如下，把密码改成与 `05_create_web_user.sql` 中相同的 Web 密码：

```ini
[client]
user=shop_web
password=CHANGE_ME_SHOP_WEB_PASSWORD
host=127.0.0.1
port=3306
protocol=TCP
database=shop_core
```

编辑 `~/.my-shop-web-replica.cnf`：

```bash
nano ~/.my-shop-web-replica.cnf
```

把 `host` 改成真实 V11 IP，密码仍使用同一个 Web 密码：

```ini
[client]
user=shop_web
password=CHANGE_ME_SHOP_WEB_PASSWORD
host=192.168.197.129
port=3306
protocol=TCP
database=shop_core
```

测试连接：

```bash
mysql --defaults-extra-file="$HOME/.my-shop-web-local.cnf" --batch -e "SELECT COUNT(*) AS orders FROM shop_core.orders;"
mysql --defaults-extra-file="$HOME/.my-shop-web-replica.cnf" --batch -e "SELECT COUNT(*) AS orders_on_v11 FROM shop_core.orders;"
```

两次查询都应返回 `50000`。

## 3. 安装并启动 systemd 服务

确认已经按照 `docs/DEPLOY.md` 第 6 节复制并修正了服务文件中的用户、目录和防火墙 IP，然后在 V10 执行：

```bash
cd ~/mysql-study
sudo cp deploy/ropeway-platform.service /etc/systemd/system/
sudo cp deploy/ropeway-platform-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ropeway-platform-firewall.service ropeway-platform.service
systemctl status ropeway-platform.service --no-pager
```

正常应看到 `Active: active (running)`。完整替换用户名、主组、目录和 IP 的命令见 `docs/DEPLOY.md` 第 6 节。

## 4. Windows 浏览器访问

```text
http://192.168.197.128:8088/
```

如果 V10 IP 不同，请使用实际 V10 IP。页面包含：

- 监控总览
- 运营订单：状态筛选、关键词搜索、分页
- 物资与库存：低库存预警
- 物资管理：按分类、状态、关键词查询物资，并支持新增、编辑、删除
- 数据同步：V11 的 IO/SQL 线程、延迟、GTID、TLS
- 监控告警：Prometheus 目标、当前告警和趋势图；未安装 Prometheus 时该页会提示查询异常，但不影响其他页面

## 5. 手动调试方式

仅在排查问题时使用：

```bash
cd ~/mysql-study/web
python3 -c "import runpy; runpy.run_path('server.py', run_name='__main__')"
```

手动方式需要保持终端打开；正式使用请通过 systemd 服务启动。

## 6. Alertmanager 通知集成

Alertmanager 告警 Webhook 地址：

```text
http://127.0.0.1:8088/api/alertmanager-webhook
```

只有在本机发起的 Webhook 请求会被接受。平台会在“监控告警”页面展示最近的告警和恢复通知。