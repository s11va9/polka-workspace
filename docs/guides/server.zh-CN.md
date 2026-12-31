# 在私有服务器上部署波尔卡

[English](server.md) · [Русский](server.ru.md) · **简体中文** · [返回波尔卡](../../README.zh-CN.md)

[系统概览](index.zh-CN.md) · **服务器部署** · [Active Directory](directory.zh-CN.md) · [日常运维](operations.zh-CN.md) · [备份与恢复](recovery.zh-CN.md)

本指南面向全新的单机部署。安装会启用 HTTPS，为 Keycloak 使用单独的数据库，且不会创建演示账号。个人试用可从[本地演示](../../README.zh-CN.md#demo)开始。已有服务器请使用[升级流程](operations.zh-CN.md)并保留原配置、数据卷和密钥。

## 1. 准备专用主机

| 要求 | 试点建议 |
| --- | --- |
| 服务器 | 具有固定 IPv4 地址的 Linux，例如 Debian 12 或 Ubuntu 24.04。可从 4 核 CPU、8 GB 内存和 60 GB SSD 起步，为镜像、附件和备份额外预留空间。实际容量应根据工作负载测算 |
| 工具 | Docker Engine、支持 [`!override`](https://docs.docker.com/reference/compose-file/merge/) 的 [Compose 插件](https://docs.docker.com/compose/install/linux/)、Python 3、`iproute2`、OpenSSL 和 SSH 客户端。操作账号需要 Docker 权限 |
| 网络 | 允许构建下载及病毒库更新所需的出站流量。仅向目标用户开放 HTTPS，仅向管理员开放 SSH。请勿向公网开放数据库、存储和 Keycloak 管理端口 |
| 源码 | 使用干净的发行目录。演示环境的 `.env`、`.local` 和 Docker 数据卷应与服务器隔离。服务器安装程序使用保留的 Compose 项目名 `polka` |

请从可信渠道获取发行版。使用压缩包时，请先与可信渠道提供的校验值核对，再解压。如果已取得源码目录，请进入根目录，跳过解压步骤。

```sh
sha256sum -c polka-source.tar.gz.sha256 &&
mkdir polka-install &&
tar -xzf polka-source.tar.gz -C polka-install &&
cd polka-install/polka
```

## 2. 检查环境并启动安装

以下检查不会启动服务。请先解决所有报错。选择服务器实际拥有且试点设备能够访问的 IPv4 地址。

```sh
sh infra/server/up.sh --check &&
ip -4 -o addr show
```

将 `192.0.2.10` 替换为 **服务器的实际 IPv4 地址**。HTTPS 默认端口为 443。若要使用 8445，请在首次执行时将 `8445` 添加到第二条命令末尾。

```sh
SERVER_IP=192.0.2.10
sh infra/server/up.sh "$SERVER_IP"
```

安装程序在 `.env` 中生成凭据，构建镜像，初始化存储，执行数据库迁移并启动服务。地址和端口会保存到 `.local/server/settings`。即使安装失败也要保护好这两个文件。若启动中断，请先排除故障，再使用同一地址重试。切勿为重试而删除数据卷。

输出的最后几行会显示 HTTPS 地址、证书路径和 SSH 隧道命令。检查证书指纹和服务状态。

```sh
openssl x509 -in .local/server/polka-root.crt -noout -subject -dates -fingerprint -sha256
docker ps --filter label=com.docker.compose.project=polka --format '{{.Names}} {{.Status}}'
```

Caddy 使用自建的本地 CA 为站点签发证书。通过可信渠道向管理员核对 SHA-256 指纹，使用组织批准的设备管理流程分发 **公共证书** `.local/server/polka-root.crt`，不要复制私钥。从第二台电脑访问安装程序输出的完整 HTTPS 地址。如果仍有证书警告，请先解决问题。

## 3. 创建首位应用管理员

请替换示例中的三个值，使用已核实归属的邮箱。以下命令会创建初始组织，并为该验证邮箱预留首位波尔卡管理员角色。密码稍后设置。

```sh
sh infra/server/superuser.sh --email admin@example.org --name "Pilot Admin" --organization "Example Studio"
```

1. 在自己的电脑上打开安装程序提供的 SSH 隧道。下例使用 Keycloak 的默认管理端口，请替换 SSH 用户名和服务器地址。如果更改过端口，两端都要使用实际端口。

```sh
ssh -N -L 127.0.0.1:8180:127.0.0.1:8180 admin@192.0.2.10
```

2. 保持隧道连接，在本机打开 `http://127.0.0.1:8180/admin/master/console/#/polka-dev`。通过获准的方式从服务器私有 `.env` 文件读取 `KC_BOOTSTRAP_ADMIN_USERNAME` 和 `KC_BOOTSTRAP_ADMIN_PASSWORD`。这组凭据应与波尔卡账号分开保管。
3. 选择 **polka-dev**。出于兼容性考虑，服务器保留此领域名称。新领域没有演示用户。在 **Users → Add user** 中填写唯一的用户名和上面使用的邮箱。只有核实邮箱归属后才能开启 **Email verified**。
4. 在 **Credentials → Set password** 中设置临时密码，通过安全渠道交付。在波尔卡 HTTPS 页面登录，更换密码，绑定动态验证码应用，妥善保管恢复代码。确认界面中出现 **管理**。使用完毕后关闭 SSH 隧道。
5. 退出登录后用旧临时密码尝试一次，登录应当失败。如果系统跳过了密码更换或第二重验证设置，请暂停上线，核对领域中的必需操作和身份验证流程。

## 4. 验收安装结果

- 创建第二个普通账号或开展 [AD 试点](directory.zh-CN.md)。确认该用户无法打开无关项目。邀请其加入示例项目并分配一条任务，检查任务是否出现在 **我的工作** 中。
- 在两个浏览器中编辑同一份文档。上传无害的测试附件，等待病毒扫描完成。确认项目之外的用户无法下载文件。
- 完成[邮件和监控检查](operations.zh-CN.md)以及[从异机备份恢复的演练](recovery.zh-CN.md)。记录结果后再迁移真实业务数据。

**请保护本地文件**，包括 `.env`、`.local/server/`、备份、日志、证书和密钥，以及额外的 Compose 配置。切勿将未经筛选的 `docker compose config` 或 `docker inspect` 输出粘贴到问题报告中。

---

下一步 → [Active Directory](directory.zh-CN.md)
