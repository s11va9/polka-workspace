# 波尔卡日常运维与升级

[English](operations.md) · [Русский](operations.ru.md) · **简体中文** · [返回波尔卡](../../README.zh-CN.md)

[系统概览](index.zh-CN.md) · [服务器部署](server.zh-CN.md) · [Active Directory](directory.zh-CN.md) · **日常运维** · [备份与恢复](recovery.zh-CN.md)

使用获授权的运维账号，从安装目录运行命令。以下示例针对服务器上的 Compose 项目 `polka`。请将生产凭据和运行状况报告保存在代码仓库之外。

## 每日检查

```sh
docker ps --filter label=com.docker.compose.project=polka --format '{{.Names}} {{.Status}}'
python3 -B scripts/ops/health.py --project polka --check-only
```

正常结果应包含 `"ok": true`。请逐项检查 `faults` 中的信号。服务刚启动时，等待后台进程第一次上报队列指标，再次检查。还需单独验证邮件投递、病毒库更新和备份可用性。

| 信号 | 建议操作 |
| --- | --- |
| `worker`、`outbox_stale` 或 `outbox_backlog` | 检查后台进程、PostgreSQL 和可用磁盘空间。确认队列中最早任务的等待时间正在缩短 |
| `outbox_quarantine` 或 `scheduled_job_failed` | 在受控环境中检查失败作业。重试前确认外部操作是否已经执行成功 |
| `clamav` 或附件一直等待扫描 | 检查扫描服务和病毒库更新。上传无害的测试文件。扫描完成前继续隔离待检文件 |
| `backup_missing`、`backup_invalid` 或 `backup_stale` | 检查独立存储上的签名备份和回执，执行[恢复流程](recovery.zh-CN.md) |
| `probe_unavailable` | 从另一台机器检查宿主机和 Docker 权限。监控数据缺失时无法确认故障已经恢复 |

## 配置应用邮件

编辑服务器上的私有 `.env` 文件。请用获批的中继主机和不含显示名称的发件邮箱替换示例值。只允许安装所有者读取文件。若已存在相应的键，请直接修改原值，避免重复。

```dotenv
SMTP_HOST=smtp.example.org
SMTP_PORT=587
SMTP_FROM=polka@example.org
SMTP_SECURE=0
```

如果中继要求身份验证，请通过安全编辑器同时添加 `SMTP_USER` 和 `SMTP_PASSWORD`。使用字面值，避免空格、引号、`#`、`$` 和反斜杠。端口 587 使用强制 STARTTLS 时设置 `SMTP_SECURE=0`。端口 465 使用隐式 TLS 时设置 `SMTP_SECURE=1`。确认证书包含中继主机名，并且后台进程和 Keycloak 都信任签发机构。在维护窗口内应用配置。

```sh
sh infra/server/up.sh
```

请事先征得试点用户同意，分别测试 Keycloak 账号操作邮件、项目邀请和普通通知。检查发件人、语言、HTTPS 地址和实际收件情况。确认邀请会打开正确的登录流程。收不到邮件时请检查中继、邮箱验证状态、通知偏好和后台进程。未配置中继时请使用站内通知。进入队列并不代表已送达。

## 邮件和文件使用哪种语言

| 内容 | 语言规则 |
| --- | --- |
| 项目邀请 | 优先使用已验证邮箱的收件人偏好，其次使用邀请人的语言，最后使用英语。到期时间使用 UTC。邮件不包含项目名称 |
| 应用通知 | 使用收件人手动选择的语言。自动模式使用该账号最近保存的受支持浏览器语言，缺省为英语。任务标题和讨论内容保留在应用内 |
| Keycloak 账号操作、验证和恢复 | 使用 Keycloak 为用户或登录流程确定的语言。领域默认使用英语。修改波尔卡个人资料不会立即改变身份服务的语言 |
| CSV、JSON 和 Markdown | **文件语言** 默认与当前界面一致。可在开始导出前更改。已有文件保持生成时使用的语言 |
| 值班告警 | 由下方监控配置中的 `language` 决定。便于程序识别的故障代码保持不变 |

打开项目操作菜单并选择 **导出任务…**。CSV 会翻译内置列名和标准值。JSON 保留标识符和原始值，增加 `language`、`labels` 和本地化的 `warnings`。Markdown 保留作者的原文。请查看未支持内容的相关警告。导出适合共享选定数据，完整恢复需要使用[备份](recovery.zh-CN.md)。

## 可选的值班邮件告警

使用 Python 3.11+，在源码树外建立私有目录。目录权限设为 `0700`，`monitor.json` 文件权限设为 `0600`，由运维账号持有。替换示例路径和邮箱，根据实际异地备份计划设置时间阈值。监控使用 **独立的 SMTP 配置**。需要认证时在 `smtp` 下同时添加 `user` 和 `password`。支持 `en`、`ru` 和 `zh-CN`。未设置语言的旧配置继续使用俄语。

```json
{
  "site": "polka-pilot",
  "language": "zh-CN",
  "backup_receipt": "/opt/polka/.local/recovery/offsite.json",
  "max_backup_age_minutes": 15,
  "smtp": {
    "host": "smtp.example.org",
    "port": 587,
    "tls": "starttls",
    "sender": "monitor@example.org",
    "recipient": "oncall@example.org"
  }
}
```

```sh
python3 -B scripts/ops/health.py --monitor-config /var/lib/polka-monitor/monitor.json --check-only
```

该命令只检查服务和备份状态，不发送告警，也不写入告警记录。与值班团队确认收件地址后，可按约定的间隔定时执行去掉 `--check-only` 的命令。请从独立机器监控宿主机，关机的服务器无法发出告警。

## 升级与回滚

1. 安排停机窗口。记录当前版本和镜像 ID，保存配置、扩展 Compose 文件和证书。验证最新的[异机备份](recovery.zh-CN.md)并完成恢复演练。保留上一版本。
2. 在同一安装目录内使用已验证的发行包更新源码，保留原始 `.env` 和 `.local/`。若安装程序检测到旧的 Keycloak 文件数据库，请停止操作。常规升级前需先[离线迁移身份数据](../runbooks/server-install.md)。
3. 同一批次升级应用、后台进程、协作服务与 Keycloak 主题。安装程序会构建镜像，在迁移期间关闭外部入口并执行数据库变更。`0052_profile_language.sql` 为个人资料添加自动语言设置。`0053_delivery_language.sql` 保存浏览器语言代码和导出语言。切勿编辑已执行的迁移文件。

```sh
sh infra/server/up.sh --check &&
sh infra/server/up.sh
```

4. 验证登录、第二重验证、权限隔离、协同编辑、文件扫描、邮件和下载。在另一浏览器中确认保存的语言。如已启用 [AD](directory.zh-CN.md)，请重新验证域账号访问权限。
5. 计划停机时执行 `sh infra/server/stop.sh`，恢复服务时从同一目录执行 `sh infra/server/up.sh`。升级失败后请保持外部入口关闭。只有确认数据库结构兼容后，才可单独回退应用版本。否则应在隔离环境中恢复相互匹配的发行版和数据快照，验证后再切换流量。

---

下一步 → [备份与恢复](recovery.zh-CN.md)
