# 三节点 MGR/InnoDB Cluster 扩展指南

> 涉及服务器：V10、V11、V12。

本指南在基础两机部署之上，说明如何把 V10、V11、V12 三台 MySQL 8.0 实例组成单主模式 InnoDB Cluster。

默认实验拓扑：

```text
V10：192.168.197.128  主节点 PRIMARY
V11：192.168.197.129  从节点 SECONDARY
V12：192.168.197.130  第三节点 SECONDARY
Windows：192.168.197.1  运行 MySQL Shell
```

所有密码均为占位符，请替换为自己的强密码。

## 1. 前置条件

- 三台 MySQL 均为 8.0.x，且版本一致。
- 三台节点的 `server_id` 分别为 1、2、3，`server_uuid` 互不相同。
- `gtid_mode = ON`、`enforce_gtid_consistency = ON`、`log_bin = 1`、`binlog_format = ROW`、`log_replica_updates = 1`。
- 三台节点的 `report_host` 设置为各自的仅主机 IP。
- 三台节点之间放行 TCP 3306。
- Windows 能通过 MySQL Shell 连接三台节点的 3306。

## 2. 创建集群管理账号

在 V10、V11、V12 分别执行：

```sql
CREATE USER IF NOT EXISTS 'cluster_admin'@'192.168.197.%'
  IDENTIFIED BY 'CHANGE_ME_CLUSTER_PASSWORD';

ALTER USER 'cluster_admin'@'192.168.197.%'
  IDENTIFIED BY 'CHANGE_ME_CLUSTER_PASSWORD';

GRANT ALL PRIVILEGES ON *.* TO 'cluster_admin'@'192.168.197.%' WITH GRANT OPTION;

GRANT BACKUP_ADMIN, CLONE_ADMIN, GROUP_REPLICATION_ADMIN,
      PERSIST_RO_VARIABLES_ADMIN, SYSTEM_VARIABLES_ADMIN
  ON *.* TO 'cluster_admin'@'192.168.197.%';
```

## 3. 配置三台实例

在 Windows PowerShell 中执行：

```powershell
$mysqlsh = "C:\Program Files\MySQL\MySQL Shell 8.0\bin\mysqlsh.exe"

& $mysqlsh --js --no-wizard -e "dba.configureInstance('cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306', {restart:true})"

& $mysqlsh --js --no-wizard -e "dba.configureInstance('cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.129:3306', {restart:true})"

& $mysqlsh --js --no-wizard -e "dba.configureInstance('cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.130:3306', {restart:true})"
```

预期每台实例均显示：

```text
The instance '...:3306' was configured to be used in an InnoDB cluster.
```

## 4. 创建集群

```powershell
& $mysqlsh --js --no-wizard --uri "cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306" -e "dba.createCluster('prodCluster', {multiPrimary:false, gtidSetIsComplete:false, autoRejoinTries:3})"
```

预期：

```text
Cluster successfully created.
```

## 5. 使用 Clone 加入 V11 和 V12

```powershell
& $mysqlsh --js --no-wizard --uri "cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306" -e "dba.getCluster().addInstance('cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.129:3306', {recoveryMethod:'clone', label:'mysql-replica-129', autoRejoinTries:3})"

& $mysqlsh --js --no-wizard --uri "cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306" -e "dba.getCluster().addInstance('cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.130:3306', {recoveryMethod:'clone', label:'mysql-node3-130', autoRejoinTries:3})"
```

## 6. 查看集群状态

```powershell
& $mysqlsh --js --no-wizard --uri "cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306" -e "print(JSON.stringify(dba.getCluster().status(), null, 2))"
```

或查询成员表：

```sql
SELECT MEMBER_HOST, MEMBER_STATE, MEMBER_ROLE
FROM performance_schema.replication_group_members;
```

## 7. Router 读写分离

在 V10 执行：

```bash
sudo mysqlrouter --bootstrap "cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306" --user=mysqlrouter --force --report-host 192.168.197.128

sudo systemctl enable --now mysqlrouter
sudo systemctl restart mysqlrouter
sudo ss -lntp | grep -E ':(6446|6447)'
```

## 8. 实验收尾

如不再保留 V12，先移除节点：

```powershell
& $mysqlsh --js --no-wizard --uri "cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.128:3306" -e "dba.getCluster().removeInstance('cluster_admin:CHANGE_ME_CLUSTER_PASSWORD@192.168.197.130:3306')"
```

然后在 V12 上关闭 MySQL：

```bash
sudo systemctl disable --now mysql
sudo poweroff
```

最终集群为两节点：

```text
192.168.197.128  ONLINE  PRIMARY
192.168.197.129  ONLINE  SECONDARY
```
