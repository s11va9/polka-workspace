# 备份波尔卡并演练恢复

[English](recovery.md) · [Русский](recovery.ru.md) · **简体中文** · [返回波尔卡](../../README.zh-CN.md)

[系统概览](index.zh-CN.md) · [服务器部署](server.zh-CN.md) · [Active Directory](directory.zh-CN.md) · [日常运维](operations.zh-CN.md) · **备份与恢复**

服务器使用 **冷备份**，备份期间会短暂停止应用服务。请先确定维护窗口、可接受的数据丢失时间范围（RPO）和恢复服务的最长时间（RTO）。正式导入数据前，请在独立机器上测量这两项指标。示例中的 15 分钟只用于检查备份新鲜度，实际恢复能力应以演练结果为准。

## 需要保存的内容

- 当前服务器模式的本地备份包含应用数据库和身份数据库的转储、MinIO 和 Keycloak 数据、服务配置和校验值。整个目录均为机密数据。缺少 `manifest.json` 的备份尚未完成，不可用于恢复。
- 另外保存对应版本源码、`.env`、`.local/server/`、Caddy 状态和证书、扩展 Compose 文件以及内部 CA 配置。保留用户与原身份标识的关联。项目任务导出文件无法恢复这些组件。
- 将带签名的加密副本保存在源服务器之外，限制删除历史版本的权限。解密密钥应与源服务器和备份介质分开存放。提前安排密钥轮换和第二位获授权的操作人员。

## 1. 检查并创建本地备份

在运行中的源服务器上进入对应发行版的安装目录。记下一条无敏感内容的测试任务的编号和值、一次文档编辑和一个已知安全附件的校验值。以下命令只检查先决条件，不会停止服务。

```sh
python3 scripts/backup/recovery.py backup polka --preflight-only
```

检查通过后再继续。通知用户，等待编辑保存完成，停止其他独立写入进程。保持常规服务运行，由备份脚本负责停启。下一条命令将 **中断服务**，并在结束时尝试恢复服务。

```sh
umask 077
python3 scripts/backup/recovery.py backup polka --allow-live-stop
```

将输出中 `bundle` 字段的完整目录路径赋给变量 `BUNDLE`。确认 `source_resumed` 为 `true`，再进行以下两项检查。若任一检查失败，请先排查源服务器。

```sh
python3 scripts/backup/recovery.py verify-bundle "${BUNDLE:?}"
python3 -B scripts/ops/health.py --project polka --check-only
```

重新登录并核对记录过的任务。切勿通过修改清单来消除完整性错误。将失败的备份保存在受保护的目录中，以便诊断。

## 2. 将受保护的副本传到异地

恢复主机应使用兼容的 Linux 环境，并准备 Python 3、`age`、OpenSSH、`util-linux` 和 Docker Compose。脚本使用匹配的发行版和精确的镜像 ID。请统一替换以下命令中的路径和备份年龄限制。若必填变量为空，`${BUNDLE:?}` 一类的表达式会阻止命令继续执行。

1. 在接收端准备 `age` 密钥。将私钥文件保存在 `/etc/polka/polka.agekey`，权限设为 `0600`。只将公开的接收者地址传给源服务器，在源端设为 `POLKA_RECIPIENT`。
2. 源端使用独立的 OpenSSH Ed25519 签名密钥，路径为 `/etc/polka/polka-sign`，权限设为 `0600`。通过独立可信渠道将公钥传给接收端，并单独核对指纹。
3. 挂载独立且受保护的存储。在该存储上为运维账号建立权限为 `0700` 的 `/mnt/backup/polka` 目录。确认它与源服务器磁盘物理独立。以下命令会将所需镜像与数据一起打包，加密归档并签署索引。

```sh
python3 scripts/backup/offsite.py publish polka "${BUNDLE:?}" \
  --destination /mnt/backup/polka --recipient "${POLKA_RECIPIENT:?}" \
  --signing-key /etc/polka/polka-sign --max-age-minutes 15
```

记录 `archive` 路径并确认 `verified`。源端监控可以检查 `.local/recovery/offsite.json`。在接收端对最新签名副本进行以下验证，无需解密。

```sh
python3 scripts/backup/offsite.py verify polka /mnt/backup/polka --latest \
  --trusted-key /etc/polka/polka-sign.pub --max-age-minutes 15
```

将 `ARCHIVE` 设为恢复主机上挂载的具体归档目录。请使用干净的恢复机器。以下命令会验证并解密选定的归档，然后加载保存的镜像。

```sh
python3 scripts/backup/offsite.py receive polka "${ARCHIVE:?}" \
  --trusted-key /etc/polka/polka-sign.pub --identity /etc/polka/polka.agekey \
  --max-age-minutes 15
```

## 3. 在隔离环境中恢复

将接收命令输出的 `bundle` 路径赋给 `RESTORE_BUNDLE`。选用尚未使用过且以 `polka-restore-` 开头的 Compose 项目名，并指定空闲的 `172.29.N.0/24` 子网（N 为 1 到 254）。切勿指定原始安装环境。若已有容器或数据卷，请立即停止。

```sh
python3 scripts/backup/recovery.py restore "${RESTORE_BUNDLE:?}" polka-restore-drill \
  --subnet 172.29.32.0/24
```

恢复环境不对外发布端口。后台进程保持关闭，邮件和作业队列处于暂停状态。脚本不会载入演示数据或升级数据库。输出中的进程启动时间只是恢复总耗时的一部分。请使用返回的私有 Compose 路径，在隔离网络内通过受控客户端验证。保持与生产邮件和目录服务的网络隔离。

## 4. 切换前记录演练结果

- 验证本地账号登录及第二重验证、任务编号与内容、重新连接后的文档和附件校验值。确认无权限的账号仍然无法读取数据。
- 将最后一条已恢复的测试记录与原时间戳对比。测量直至所有验证完成的总用时。记录差异、负责人、版本和演练日期，不要记录密钥。
- 启用另一副本前，先阻止源站点继续写入。单独规划 HTTPS、DNS、目录访问、SMTP 和积压作业。启动后台进程前先核对待投递邮件。脚本不会自动切换流量。

对于部分恢复的目标，请保持隔离以便诊断。重试时使用新目标。另请参阅[备份脚本](../../scripts/backup/recovery.py)、[异地传输脚本](../../scripts/backup/offsite.py)和[监控配置](operations.zh-CN.md)。

---

下一步 → [系统概览](index.zh-CN.md)
