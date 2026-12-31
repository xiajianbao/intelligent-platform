# 新手部署指南

这份指南面向第一次接触本项目的读者。基础部署使用 V10、V11 两台虚拟机；三节点 MGR/InnoDB Cluster 属于可选扩展，需要额外的 V12 虚拟机，详见 [MGR.md](MGR.md)。

- V10 主库：MySQL 8.0 主库、Web 控制台、自动逻辑备份。
- V11 从库：MySQL 8.0 从库，通过 GTID 和 TLS 与 V10 同步。
- Windows 宿主机：通过浏览器访问 `http://192.168.197.128:8088/`。

> 本项目不是一键安装脚本，不能从头到尾只按回车完成。请先完成第 0 节准备，再按第 1～8 节顺序在指定机器上执行命令。第 9 节是可选扩展，做不做都不影响 Web 控制台启动。

执行时请特别看清每一节的“在 V10 执行”或“在 V11 执行”。如果当前终端不是对应机器，请不要粘贴该代码块。

## 0. 部署前准备

### 0.1 服务器角色

本文默认使用下面的两台虚拟机：

| 角色 | 主机名示例 | IP 示例 | 用途 |
|---|---|---|---|
| V10 主库 | `mysql-master-128` | `192.168.197.128` | MySQL 主库、Web 控制台、自动备份 |
| V11 从库 | `mysql-replica-129` | `192.168.197.129` | MySQL 从库、复制状态查询 |
| Windows 宿主机 | 你的 Windows 电脑 | `192.168.197.1` | 浏览器访问 Web 和监控页面 |

`192.168.197.1` 是 VMware 仅主机网络的常见地址，不一定是你的真实地址。请在 Windows PowerShell 中执行 `ipconfig`，查看 VMnet1 或 VMnet8 网卡的 IPv4 地址，并以实际结果为准。

### 0.2 确认两台虚拟机在同一网段

分别在 V10 和 V11 执行：

```bash
hostname -I
```

应分别看到 `192.168.197.128` 和 `192.168.197.129`。再测试互通：在 V10 执行 `ping -c 2 192.168.197.129`，在 V11 执行 `ping -c 2 192.168.197.128`。两台机器都应收到回复。

如果 IP 会变化，建议在 VMware 的仅主机网络中固定 IP。银河麒麟桌面环境中，可先用下面的命令确认连接名称：

```bash
nmcli device status
nmcli connection show
```

例如连接名称是 `有线连接 2`，在 V10 执行：

```bash
sudo nmcli connection modify "有线连接 2" \
  ipv4.method manual \
  ipv4.addresses 192.168.197.128/24 \
  ipv4.never-default yes
sudo nmcli connection up "有线连接 2"
```

在 V11 执行时，把地址改成 `192.168.197.129/24`。如果你的连接名称不是 `有线连接 2`，请替换成 `nmcli connection show` 中看到的真实名称。`ipv4.never-default yes` 表示这块仅主机网卡不抢占默认上网路由，是常见实验配置。

### 0.3 确认 Linux 用户和项目目录

本文示例用户是 `mysqlops`，项目放在 `/home/mysqlops/mysql-study`。实际使用时不必改名，使用你日常登录且有 `sudo` 权限的用户即可。

在 V10 和 V11 分别执行：

```bash
id -un
id -gn
echo "$HOME"
```

后文默认把项目下载到 `~/mysql-study`。这样第 6 节的 `sed` 命令可以自动把 systemd 文件中的示例用户 `mysqlops` 替换成你的真实用户和主组。

### 0.4 新手只需要修改这些值

不需要修改 Python 代码。部署前请准备下面几项。每个数据库账号应分别设置自己的强密码；同一个账号在 SQL 脚本和配置文件中必须填写相同的密码：

| 要修改的值 | 默认示例 | 修改位置 |
|---|---|---|
| V10 主库 IP | `192.168.197.128` | `05_create_web_user.sql`、V11 上的 `mysql-repl-firewall-v10.service`、V11 复制命令、可选 exporter 账号 SQL |
| V11 从库 IP | `192.168.197.129` | V10 上创建 `repl_user` 的 SQL、`~/.my-shop-web-replica.cnf`、`~/.mysql-replica.my.cnf`、V10 上的 `mysql-repl-firewall.service` |
| Windows 宿主机 IP | `192.168.197.1` | `deploy/ropeway-platform-firewall.service` |
| Linux 用户和主组 | `mysqlops` | 第 6、7 节复制 systemd 文件后，用 `sed` 自动替换 |
| 复制账号密码 | `CHANGE_ME_REPL_PASSWORD` | 第 2.3 节、第 4.3 节、`docs/RUNBOOK.md` |
| Web 账号密码 | `CHANGE_ME_SHOP_WEB_PASSWORD` | `05_create_web_user.sql`、`~/.my-shop-web-local.cnf`、`~/.my-shop-web-replica.cnf` |
| 备份账号密码 | `CHANGE_ME_BACKUP_PASSWORD` | `11_create_backup_user.sql`、`~/.my-backup.cnf` |
| 监控账号密码（可选） | `CHANGE_ME_EXPORTER_PASSWORD` | 第 9.1 节、`~/.mysql-replica.my.cnf` |

补充说明：

- `deploy/*.example` 是模板文件。请先复制成实际配置文件（例如 `~/.my-shop-web-local.cnf`、`~/.my-shop-web-replica.cnf`、`~/.my-backup.cnf`、`~/.mysql-replica.my.cnf`），再修改副本，不要直接把真实密码写进仓库模板。
- 密码请自行设置，建议包含字母、数字和常用符号（例如 `@!_-`）。为避免 SQL 字符串转义问题，实验环境中尽量不要使用单引号 `'`。
- 修改带真实密码的文件后，不要执行 `git add` 或 `git commit`；部署完成后可以用 `git checkout -- 05_create_web_user.sql 11_create_backup_user.sql` 恢复仓库中的占位符。
- 默认 IP 与你的环境不同时，除了上面的配置文件，还要修改防火墙服务文件中的对应 IP。

### 0.5 nano 编辑器的保存方法

本指南多处使用 `nano` 修改文件。操作方法是：

1. 执行命令打开文件。
2. 用方向键找到并修改目标内容。
3. 按 `Ctrl+O`，再按回车确认保存。
4. 按 `Ctrl+X` 退出编辑器。

### 0.6 安装基础软件

在 V10 和 V11 两台机器上分别执行：

```bash
sudo apt update
sudo apt install -y git mysql-server mysql-client curl
systemctl is-active mysql
mysql --version
```

预期 `systemctl is-active mysql` 输出 `active`，`mysql --version` 显示 `8.0.x`。

再确认 Python 3：

```bash
python3 --version
```

如果没有输出，执行：

```bash
sudo apt install -y python3
```

Web 控制台只使用 Python 3 标准库，不需要 `pip install`。如果虚拟机不能联网，请用已有的离线软件包安装 MySQL 8.0、git 和 curl；本项目不支持 MySQL 5.7。

## 1. 在 V10 和 V11 下载项目

请在两台机器上分别执行，保证 V11 也有防火墙服务文件：

```bash
cd ~
git clone https://github.com/xiajianbao/intelligent-platform.git mysql-study
cd ~/mysql-study
ls
```

如果已经下载过项目，直接进入目录即可：

```bash
cd ~/mysql-study
```

也可以从 GitHub 页面下载 ZIP，解压后保证 `01_create_schema.sql`、`deploy/`、`web/` 这些文件和目录直接位于 `~/mysql-study` 下。不要把项目再嵌套一层目录，否则后面的 systemd 路径会找不到。

## 2. 配置 V10 主库

以下命令全部在 **V10** 执行。

### 2.1 先确认是否需要保留已有数据

`01_create_schema.sql` 的第一条重要语句是 `DROP DATABASE IF EXISTS shop_core;`，会删除已有的 `shop_core` 数据库。只有在全新的实验环境中才能直接执行。如果 V10 上已经有需要保留的数据，请先备份，不要直接执行 01 脚本。

### 2.2 写入 V10 的 MySQL 配置

执行：

```bash
sudo nano /etc/mysql/mysql.conf.d/zz-learning.cnf
```

如果文件不存在，nano 会新建它。写入以下内容：

```ini
[mysqld]
server_id = 1
log_bin = binlog
binlog_format = ROW
gtid_mode = ON
enforce_gtid_consistency = ON
binlog_expire_logs_seconds = 604800
character-set-server = utf8mb4
collation-server = utf8mb4_0900_ai_ci
bind_address = 0.0.0.0
slow_query_log = ON
long_query_time = 1
innodb_buffer_pool_size = 256M
```

按第 0.5 节的方法保存退出。然后重启 MySQL 并检查：

```bash
sudo systemctl restart mysql
sudo mysql --table -e "SELECT @@server_id AS server_id, @@gtid_mode AS gtid_mode, @@log_bin AS log_bin, @@bind_address AS bind_address;"
```

预期：

- `server_id = 1`
- `gtid_mode = ON`
- `log_bin = 1`
- `bind_address = 0.0.0.0`

如果 `sudo systemctl restart mysql` 失败，先执行 `sudo journalctl -u mysql -n 80 --no-pager` 查看错误，不要继续后面的步骤。

### 2.3 创建复制账号

先执行：

```bash
sudo mysql
```

进入 `mysql>` 提示符后，把下面的 `CHANGE_ME_REPL_PASSWORD` 替换成你自己的复制密码，再粘贴执行。默认主机 `192.168.197.129` 是 V11 的 IP；如果 V11 IP 不同，也要替换。

```sql
CREATE USER IF NOT EXISTS 'repl_user'@'192.168.197.129'
  IDENTIFIED BY 'CHANGE_ME_REPL_PASSWORD';
ALTER USER 'repl_user'@'192.168.197.129'
  IDENTIFIED BY 'CHANGE_ME_REPL_PASSWORD';
GRANT REPLICATION SLAVE ON *.* TO 'repl_user'@'192.168.197.129';
FLUSH PRIVILEGES;
EXIT;
```

检查授权：

```bash
sudo mysql --table -e "SHOW GRANTS FOR 'repl_user'@'192.168.197.129';"
```

预期能看到 `GRANT REPLICATION SLAVE ON *.* TO ...`。

### 2.4 允许 V11 连接 V10 的 3306 端口

先确认防火墙服务中的来源 IP。默认文件内容是允许 `192.168.197.129` 访问 `3306`。如果你的 V11 IP 不同，执行：

```bash
cd ~/mysql-study
nano deploy/mysql-repl-firewall.service
```

把其中的 `192.168.197.129` 改成真实 V11 IP，保存退出。IP 与默认值相同时不需要修改。

然后在 V10 执行：

```bash
cd ~/mysql-study
sudo cp deploy/mysql-repl-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mysql-repl-firewall.service
systemctl is-active mysql-repl-firewall.service
```

预期输出 `active`。这个服务会在开机时自动把 iptables 规则放到 INPUT 链前面，避免被银河麒麟 KSC 的默认规则拦截。

## 3. 在 V10 导入业务数据并创建 Web、备份账号

以下命令全部在 **V10** 执行。

### 3.1 修改 SQL 文件中的占位密码

进入项目目录：

```bash
cd ~/mysql-study
```

编辑 Web 账号脚本：

```bash
nano 05_create_web_user.sql
```

把文件内所有 `CHANGE_ME_SHOP_WEB_PASSWORD` 替换为同一个 Web 密码，共 4 处。如果 V10 IP 不是 `192.168.197.128`，还要把文件中的 `192.168.197.128` 替换成真实 V10 IP。保存退出。

编辑备份账号脚本：

```bash
nano 11_create_backup_user.sql
```

把文件内所有 `CHANGE_ME_BACKUP_PASSWORD` 替换为同一个备份密码，共 2 处。保存退出。

确认没有漏掉占位符：

```bash
grep -n "CHANGE_ME" 05_create_web_user.sql 11_create_backup_user.sql
```

没有输出才表示占位符已经全部替换。

### 3.2 按顺序执行 SQL

在 V10 执行：

```bash
cd ~/mysql-study
sudo mysql < 01_create_schema.sql
sudo mysql < 02_seed_data.sql
sudo mysql --table < 03_verify.sql
sudo mysql < 05_create_web_user.sql
sudo mysql < 11_create_backup_user.sql
```

说明：

- `01` 创建数据库、表、视图和索引，并会先删除旧 `shop_core` 数据库。
- `02` 导入模拟数据，数据量较大，需要等待一段时间。
- `03` 用于校验，预期 `orders` 为 `50000`、`products` 为 `1000`，其他表不应全是 0。
- `05` 创建 Web 账号；同一文件已经包含 `products` 表增删改权限，新部署不需要再执行 `06_enable_product_crud.sql`。
- `06_enable_product_crud.sql` 只用于给“已经部署过的旧环境”补授权。
- `11` 创建最小权限备份账号，第 7 节自动备份会使用它。

检查账号：

```bash
sudo mysql --table -e "SELECT user, host FROM mysql.user WHERE user IN ('shop_web', 'backup_user') ORDER BY user, host;"
```

预期能看到：

- `shop_web@127.0.0.1`
- `shop_web@192.168.197.128`（如果改了 V10 IP，这里显示你的 V10 IP）
- `backup_user@127.0.0.1`

## 4. 配置 V11 从库并启动复制

以下命令全部在 **V11** 执行。

### 4.1 写入 V11 的 MySQL 配置

执行：

```bash
sudo nano /etc/mysql/mysql.conf.d/zz-learning.cnf
```

写入：

```ini
[mysqld]
server_id = 2
log_bin = binlog
binlog_format = ROW
gtid_mode = ON
enforce_gtid_consistency = ON
binlog_expire_logs_seconds = 604800
character-set-server = utf8mb4
collation-server = utf8mb4_0900_ai_ci
bind_address = 0.0.0.0
read_only = ON
super_read_only = ON
```

保存退出后重启并检查：

```bash
sudo systemctl restart mysql
sudo mysql --table -e "SELECT @@server_id AS server_id, @@gtid_mode AS gtid_mode, @@read_only AS read_only, @@super_read_only AS super_read_only;"
```

预期 `server_id = 2`、`gtid_mode = ON`、`read_only = 1`、`super_read_only = 1`。

不要在 V11 手工导入 `01_create_schema.sql` 或 `02_seed_data.sql`。业务数据应通过主从复制从 V10 同步过来。

### 4.2 允许 V10 连接 V11 的 3306 端口

默认文件允许 `192.168.197.128` 访问 V11 的 `3306`。如果 V10 IP 不同，先执行：

```bash
cd ~/mysql-study
nano deploy/mysql-repl-firewall-v10.service
```

把 `192.168.197.128` 改成真实 V10 IP，保存退出。IP 与默认值相同时不需要修改。

然后在 V11 执行：

```bash
cd ~/mysql-study
sudo cp deploy/mysql-repl-firewall-v10.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mysql-repl-firewall-v10.service
systemctl is-active mysql-repl-firewall-v10.service
```

预期输出 `active`。这个规则除了供 Web 查询 V11 复制状态，也避免 V10 访问 V11 的 3306 被防火墙拦住。

### 4.3 连接 V10 主库并启动复制

在 V11 执行：

```bash
sudo mysql
```

进入 `mysql>` 后，把 `CHANGE_ME_REPL_PASSWORD` 替换成第 2.3 节设置的复制密码，再粘贴下面的语句。若 V10 IP 不同，同时替换 `SOURCE_HOST`。

```sql
STOP REPLICA;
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
EXIT;
```

第一次执行 `STOP REPLICA;` 时，MySQL 可能提示“复制尚未配置”。这条提示可以忽略，继续执行后面的 `CHANGE REPLICATION SOURCE TO` 和 `START REPLICA` 即可。

### 4.4 验证复制和 V11 数据

等待 10～30 秒，让初始数据同步完成，然后在 V11 执行：

```bash
sudo mysql -e "SHOW REPLICA STATUS\G" | grep -E "Source_Host|Replica_IO_Running|Replica_SQL_Running|Seconds_Behind_Source|Last_IO_Error|Last_SQL_Error"
```

预期：

- `Source_Host: 192.168.197.128`
- `Replica_IO_Running: Yes`
- `Replica_SQL_Running: Yes`
- `Seconds_Behind_Source: 0`
- `Last_IO_Error` 和 `Last_SQL_Error` 为空

再验证数据量和账号是否已同步：

```bash
sudo mysql --table -e "SELECT COUNT(*) AS orders FROM shop_core.orders; SELECT COUNT(*) AS products FROM shop_core.products; SELECT user, host FROM mysql.user WHERE user = 'shop_web' ORDER BY host;"
```

预期 `orders = 50000`、`products = 1000`，并能看到 `shop_web` 账号。

如果 `Seconds_Behind_Source` 暂时不是 0，请继续等待后重查；如果 IO/SQL 线程是 `No`，请继续检查 V11 的 `SHOW REPLICA STATUS` 输出和防火墙状态。

## 5. 在 V10 创建 Web 和备份连接文件

以下命令全部在 **V10** 执行。

### 5.1 复制配置模板

```bash
cd ~/mysql-study
cp deploy/mysql-web-local.cnf.example ~/.my-shop-web-local.cnf
cp deploy/mysql-web-replica.cnf.example ~/.my-shop-web-replica.cnf
cp deploy/mysql-backup.cnf.example ~/.my-backup.cnf
chmod 600 ~/.my-shop-web-local.cnf ~/.my-shop-web-replica.cnf ~/.my-backup.cnf
```

### 5.2 编辑 Web 本地连接文件

```bash
nano ~/.my-shop-web-local.cnf
```

改成下面内容，把密码替换为第 3.1 节设置的 Web 密码：

```ini
[client]
user=shop_web
password=CHANGE_ME_SHOP_WEB_PASSWORD
host=127.0.0.1
port=3306
protocol=TCP
database=shop_core
```

保存退出。

### 5.3 编辑 V11 状态查询连接文件

```bash
nano ~/.my-shop-web-replica.cnf
```

改成下面内容，把 `host` 改成真实 V11 IP，把密码替换为同一个 Web 密码：

```ini
[client]
user=shop_web
password=CHANGE_ME_SHOP_WEB_PASSWORD
host=192.168.197.129
port=3306
protocol=TCP
database=shop_core
```

保存退出。

### 5.4 编辑备份连接文件

```bash
nano ~/.my-backup.cnf
```

改成下面内容，把密码替换为第 3.1 节设置的备份密码：

```ini
[client]
user=backup_user
password=CHANGE_ME_BACKUP_PASSWORD
host=127.0.0.1
port=3306
protocol=TCP
```

保存退出。

### 5.5 测试三个数据库连接

在 V10 执行：

```bash
mysql --defaults-extra-file="$HOME/.my-shop-web-local.cnf" --batch -e "SELECT COUNT(*) AS orders FROM shop_core.orders;"
mysql --defaults-extra-file="$HOME/.my-shop-web-replica.cnf" --batch -e "SELECT COUNT(*) AS orders_on_v11 FROM shop_core.orders;"
mysql --defaults-extra-file="$HOME/.my-backup.cnf" --batch -e "SELECT COUNT(*) AS products FROM shop_core.products;"
```

预期三次都输出 `50000`、`50000`、`1000`。

如果第二条连接报 `Host ... is not allowed` 或密码错误，请检查：

1. 第 4.3 节的复制是否正常，`shop_web@192.168.197.128` 是否已经同步到 V11。
2. `~/.my-shop-web-replica.cnf` 中的 `host` 是否是 V11 IP。
3. 两个 `.cnf` 文件中的 Web 密码是否与 `05_create_web_user.sql` 完全一致。

## 6. 部署 V10 防火墙和 Web 控制台

以下命令全部在 **V10** 执行。

### 6.1 放行 Windows 宿主机访问

先确认 Windows 地址。执行：

```bash
cd ~/mysql-study
grep -n "192.168.197.1" deploy/ropeway-platform-firewall.service
```

如果你的 Windows 宿主机不是 `192.168.197.1`，执行：

```bash
nano deploy/ropeway-platform-firewall.service
```

把文件中的 `192.168.197.1` 全部改成真实 Windows IP，保存退出。IP 相同则跳过编辑。

复制并启用防火墙服务：

```bash
sudo cp deploy/ropeway-platform-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ropeway-platform-firewall.service
systemctl is-active ropeway-platform-firewall.service
```

该服务会放行 Windows 到 V10 的 `22`、`8088`、`9090`、`9093` 端口，规则会插到 KSC 默认链之前，重启后仍自动生效。

### 6.2 安装 Web systemd 服务

复制服务文件：

```bash
sudo cp deploy/ropeway-platform.service /etc/systemd/system/
```

把服务文件里的示例用户 `mysqlops` 和目录 `/home/mysqlops` 替换成当前登录用户和 `$HOME`：

```bash
SERVICE_USER="$(id -un)"
SERVICE_GROUP="$(id -gn)"
sudo sed -i \
  -e "s#/home/mysqlops#$HOME#g" \
  -e "s/^User=mysqlops$/User=${SERVICE_USER}/" \
  -e "s/^Group=mysqlops$/Group=${SERVICE_GROUP}/" \
  /etc/systemd/system/ropeway-platform.service
```

确认替换结果：

```bash
grep -E "^(User|Group|WorkingDirectory|Environment=HOME|ExecStart)" /etc/systemd/system/ropeway-platform.service
```

这里应显示你的真实用户名、主组和项目路径，不能再出现 `mysqlops`。

### 6.3 启动 Web 控制台

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ropeway-platform.service
systemctl is-active ropeway-platform.service
sudo ss -lntp | grep ':8088'
curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:8088/api/dashboard
curl -s http://127.0.0.1:8088/api/dashboard | head -c 300; echo
```

预期：

- `systemctl is-active` 输出 `active`。
- `ss` 能看到 `python3` 监听 `0.0.0.0:8088`。
- `curl` 输出 JSON 数据，并显示 `HTTP 200`。

如果启动失败，执行：

```bash
journalctl -u ropeway-platform.service -n 100 --no-pager
```

常见原因是 `.my-shop-web-local.cnf` 不存在、权限不对、密码不一致或 V11 复制状态暂时异常。

### 6.4 浏览器访问

在 Windows 浏览器打开：

```text
http://192.168.197.128:8088/
```

如果 V10 IP 不同，请使用实际 V10 IP。页面应显示：

- 标题和侧边栏名称为“智能化平台”。
- 左侧有“监控总览、运营订单、物资与库存、物资管理、数据同步、监控告警”六个菜单。
- “监控总览”中复制状态为“正常”，当 V11 复制正常时显示绿色状态。
- “数据同步”页面能看到 `Replica_IO_Running = Yes`、`Replica_SQL_Running = Yes`、`Seconds_Behind_Source = 0`。

如果浏览器仍然显示旧页面，按 `Ctrl+F5` 强制刷新。

## 7. 部署每日自动逻辑备份

以下命令全部在 **V10** 执行。第 3.2 节已经执行过 `11_create_backup_user.sql`，第 5.4 节已经创建 `~/.my-backup.cnf`。

### 7.1 手工测试备份脚本

先进入项目目录并执行：

```bash
cd ~/mysql-study
bash < scripts/backup_shop_core.sh
ls -lh backups/shop_core-*.sql.gz*
tail -n 3 backups/backup.log
```

预期生成类似下面的文件：

```text
backups/shop_core-20261229-111603.sql.gz
backups/shop_core-20261229-111603.sql.gz.sha256
```

`backup.log` 最后一行应包含 `backup ok`。

验证完整性：

```bash
cd ~/mysql-study/backups
sha256sum -c shop_core-*.sql.gz.sha256
```

预期每个文件都显示 `OK`。备份脚本会自动保留最近 7 天的文件。

### 7.2 安装 systemd 定时器

```bash
cd ~/mysql-study
sudo cp deploy/mysql-backup.service /etc/systemd/system/
sudo cp deploy/mysql-backup.timer /etc/systemd/system/

SERVICE_USER="$(id -un)"
SERVICE_GROUP="$(id -gn)"
sudo sed -i \
  -e "s#/home/mysqlops#$HOME#g" \
  -e "s/^User=mysqlops$/User=${SERVICE_USER}/" \
  -e "s/^Group=mysqlops$/Group=${SERVICE_GROUP}/" \
  /etc/systemd/system/mysql-backup.service

sudo systemctl daemon-reload
sudo systemctl enable --now mysql-backup.timer
sudo systemctl start mysql-backup.service
systemctl status mysql-backup.service --no-pager
systemctl list-timers mysql-backup.timer --no-pager
```

说明：

- 自动备份每天 `02:30` 执行。
- `systemctl status` 里显示 `inactive (dead)` 是正常的，因为这是一次性任务；关键是看到 `code=exited, status=0/SUCCESS`。
- 项目的 `mysql-backup.service` 使用 `/bin/bash < 脚本` 启动，是为了兼容银河麒麟 KySec 对脚本直接执行的限制。
- 逻辑备份包含表、触发器、事件和业务数据，但不会导出 `mysql` 系统库中的账号。账号通过第 2、3 节的 SQL 脚本重建。

## 8. 完整验收

### 8.1 V10 验收

在 V10 执行：

```bash
hostname -I
systemctl is-active mysql ropeway-platform ropeway-platform-firewall mysql-backup.timer
sudo mysql --table -e "SELECT COUNT(*) AS orders FROM shop_core.orders; SELECT COUNT(*) AS products FROM shop_core.products;"
curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:8088/api/dashboard
curl -s http://127.0.0.1:8088/api/dashboard | head -c 300; echo
```

预期：MySQL、Web、防火墙和备份定时器均为 `active`；`orders = 50000`、`products = 1000`；Web 接口返回 `HTTP 200`。

### 8.2 V11 验收

在 V11 执行：

```bash
hostname -I
systemctl is-active mysql mysql-repl-firewall-v10.service
sudo mysql --table -e "SELECT @@read_only AS ro, @@super_read_only AS sro; SELECT COUNT(*) AS orders FROM shop_core.orders; SELECT COUNT(*) AS products FROM shop_core.products;"
sudo mysql -e "SHOW REPLICA STATUS\G" | grep -E "Source_Host|Replica_IO_Running|Replica_SQL_Running|Seconds_Behind_Source|Last_IO_Error|Last_SQL_Error"
```

预期：只读为 `1/1`；`orders = 50000`、`products = 1000`；复制 IO/SQL 都是 `Yes`，延迟为 `0`。

### 8.3 浏览器页面截图

下面是使用仓库当前前端和示例数据生成的页面示例，用来核对界面布局。实际数字以你自己环境中的数据为准。

监控总览示例：

![监控总览页面示例](images/web-overview.png)

数据同步示例：

![数据同步页面示例](images/web-replication.png)

监控告警示例（只有完成第 9.1 节后，监控数据才会正常显示）：

![监控告警页面示例](images/web-monitoring.png)

示例中包含已有的主库 exporter 任务 `mysql`。如果新环境只按第 9.1 节部署了从库 exporter，目标列表中可能只显示 `mysql_replica`，这是正常现象。

## 9. 可选监控、告警和半同步

本节不影响第 1～8 节的核心部署。没有安装 Prometheus、Alertmanager 或 `mysqld_exporter` 时，直接跳过第 9 节即可；Web 控制台的业务页面和数据同步页面仍可正常使用。

### 9.1 监控 V11 从库

先确认下面的命令存在：

```bash
command -v prometheus
command -v promtool
command -v prometheus-alertmanager
command -v prometheus-mysqld-exporter
```

如果没有输出，说明监控组件尚未安装，请跳过本节，不要继续复制配置。如果 `command -v prometheus-mysqld-exporter` 输出的路径不是 `/usr/bin/prometheus-mysqld-exporter`，请把后面的 systemd 服务文件里的 `ExecStart` 改成实际路径。

#### 9.1.1 创建 exporter 账号

在 V10 执行：

```bash
sudo mysql
```

把 `CHANGE_ME_EXPORTER_PASSWORD` 替换成你的强密码后执行。默认主机 `192.168.197.128` 是 V10 IP；如果 V10 IP 不同，请同时替换 SQL 中的所有 `192.168.197.128`：

```sql
CREATE USER IF NOT EXISTS 'exporter_replica'@'192.168.197.128'
  IDENTIFIED BY 'CHANGE_ME_EXPORTER_PASSWORD';
ALTER USER 'exporter_replica'@'192.168.197.128'
  IDENTIFIED BY 'CHANGE_ME_EXPORTER_PASSWORD';
GRANT PROCESS, REPLICATION CLIENT, SELECT
  ON *.* TO 'exporter_replica'@'192.168.197.128';
FLUSH PRIVILEGES;
EXIT;
```

这个账号会在 V10 上创建，并随复制同步到 V11；exporter 从 V10 连接 V11 时使用它。

#### 9.1.2 准备 exporter 配置

在 V10 执行：

```bash
cd ~/mysql-study
cp deploy/mysql-replica-exporter.cnf.example ~/mysql-replica.my.cnf
chmod 600 ~/mysql-replica.my.cnf
nano ~/mysql-replica.my.cnf
```

把密码改为刚设置的 exporter 密码，把 `host` 改为真实 V11 IP：

```ini
[client]
user=exporter_replica
password=CHANGE_ME_EXPORTER_PASSWORD
host=192.168.197.129
port=3306
protocol=TCP
```

保存退出。然后安装配置并启动 exporter 服务：

```bash
cd ~/mysql-study
sudo cp ~/mysql-replica.my.cnf /etc/prometheus/mysql-replica.my.cnf
sudo chown root:prometheus /etc/prometheus/mysql-replica.my.cnf
sudo chmod 640 /etc/prometheus/mysql-replica.my.cnf
sudo cp deploy/prometheus-mysqld-exporter-replica.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now prometheus-mysqld-exporter-replica.service
curl -s http://127.0.0.1:9105/metrics | grep -E '^mysql_(up|slave_status)'
```

预期能看到 `mysql_up 1` 和 `mysql_slave_status_*` 指标。

#### 9.1.3 加入 Prometheus 规则和采集任务

在 V10 复制告警规则：

```bash
cd ~/mysql-study
sudo cp deploy/prometheus/mysql-platform-alert.rules.yml /etc/prometheus/mysql-platform-alert.rules.yml
```

编辑 Prometheus 主配置：

```bash
sudo nano /etc/prometheus/prometheus.yml
```

不要删除已有内容。找到已有的 `rule_files:`，在该项下面增加一行，注意前面保留两个空格：

```yaml
  - "/etc/prometheus/mysql-platform-alert.rules.yml"
```

如果文件中原来是 `rule_files: []`，先把这一行改成 `rule_files:`，再在下一行加入上面的内容。

在已有的 `scrape_configs:` 末尾增加从库采集任务，同样注意缩进：

```yaml
  - job_name: 'mysql_replica'
    static_configs:
      - targets: ['localhost:9105']
```

如果环境中已经有主库 exporter（通常监听 `9104` 且任务名是 `mysql`），请保留已有的 `mysql` 任务；新版 `mysqld_exporter` 的指标名称如果与规则不同，以 `promtool check config` 和 Prometheus 页面显示为准。

校验配置：

```bash
sudo promtool check config /etc/prometheus/prometheus.yml
```

只有看到 `SUCCESS` 才继续：

```bash
cd ~/mysql-study
sudo cp deploy/prometheus/alertmanager.yml /etc/prometheus/alertmanager.yml
sudo systemctl restart prometheus-alertmanager
sudo systemctl restart prometheus
```

然后打开：

```text
http://192.168.197.128:9090/targets
http://192.168.197.128:9093/#/alerts
```

### 9.2 可选：启用半同步复制

只有在第 4 节复制正常后才执行。先在 V10 和 V11 分别确认插件状态：

```bash
sudo mysql --table -e "SELECT PLUGIN_NAME, PLUGIN_STATUS FROM information_schema.PLUGINS WHERE PLUGIN_NAME LIKE 'rpl_semi_sync%';"
```

如果某台机器已经显示 `ACTIVE`，那台机器不需要重复执行 `INSTALL PLUGIN`。再确认插件文件存在：

```bash
ls /usr/lib/mysql/plugin/semisync_source.so
ls /usr/lib/mysql/plugin/semisync_replica.so
```

如果文件不存在，说明当前 MySQL 安装包没有包含半同步插件，直接跳过本节。

在 V10 执行 `sudo mysql`，进入 `mysql>` 后粘贴。若提示插件已安装，只需跳过 `INSTALL PLUGIN` 这一行：

```sql
INSTALL PLUGIN rpl_semi_sync_source SONAME 'semisync_source.so';
SET PERSIST rpl_semi_sync_source_timeout = 3000;
SET PERSIST rpl_semi_sync_source_enabled = ON;
EXIT;
```

在 V11 执行 `sudo mysql`，进入 `mysql>` 后粘贴。V11 开启了 `super_read_only`，安装插件前需要临时关闭它，安装完成后立即恢复。若提示插件已安装，跳过 `INSTALL PLUGIN` 这一行：

```sql
SET GLOBAL super_read_only = OFF;
INSTALL PLUGIN rpl_semi_sync_replica SONAME 'semisync_replica.so';
SET GLOBAL rpl_semi_sync_replica_enabled = ON;
SET PERSIST rpl_semi_sync_replica_enabled = ON;
SET GLOBAL super_read_only = ON;
STOP REPLICA;
START REPLICA;
EXIT;
```

等待 5～10 秒后，在 V10 检查半同步客户端数量：

```bash
sudo mysql --table -e "SHOW STATUS LIKE 'Rpl_semi_sync_source_clients';"
```

在 V11 检查半同步从库状态：

```bash
sudo mysql --table -e "SHOW STATUS LIKE 'Rpl_semi_sync_replica_status';"
```

预期客户端数量为 `1`，V11 状态为 `ON`。半同步复制是可选学习项，不是 Web 控制台启动的必要条件。
