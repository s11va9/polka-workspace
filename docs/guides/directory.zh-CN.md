# 为波尔卡接入 Active Directory

[English](directory.md) · [Русский](directory.ru.md) · **简体中文** · [返回波尔卡](../../README.zh-CN.md)

[系统概览](index.zh-CN.md) · [服务器部署](server.zh-CN.md) · **Active Directory** · [日常运维](operations.zh-CN.md) · [备份与恢复](recovery.zh-CN.md)

波尔卡通过 OpenID Connect（OIDC）登录。Keycloak 使用 LDAPS 验证域账号并签发令牌。用户首次成功登录时，波尔卡会为其创建本地资料。本指南适用于 **Active Directory 域服务（AD DS）** 和[服务器部署模式](server.zh-CN.md)。用户使用域密码和第二重验证登录。Windows 桌面单点登录、Microsoft Entra ID 以及根据 AD 组自动分配项目权限均需另行集成。

## 1. 限定试点范围

- 先完成服务器安装。保留一个可用的 Keycloak 本地管理员账号和一个独立的波尔卡本地管理员账号。两者的登录名和邮箱均应与试点目录中的账号区分开。变更前分别测试登录。
- 准备一份已验证的[备份](recovery.zh-CN.md)。选定一个小型组织单位（OU）、两名测试用户和一个仅在所需范围内有读取权限的服务账号。将特权账号和服务账号排除在导入范围之外。绑定密码应存入获批的密钥管理系统。
- 检查本地账号和目录账号之间是否有重复的登录名或邮箱，在导入前解决冲突。切勿仅凭显示名称相同就合并账号。
- 确认从 Keycloak 所在网络可以解析域控制器的完整域名并访问 TCP 636。与域管理员核对时钟、证书有效期、主机名、服务器身份验证用途及证书链。参阅 [Microsoft 的 LDAPS 证书要求](https://learn.microsoft.com/en-us/windows-server/identity/ad-ds/configure-ldap-signing-certificates)。

## 2. 配置证书信任

在安装目录中操作。将示例值替换为域控制器的完整域名和事先核实过的 **PEM 格式公共 CA 证书链** 路径。切勿使用私钥、控制器的 PFX 文件或 Caddy 根证书。以下 [OpenSSL 命令](https://docs.openssl.org/3.0/man1/openssl-s_client/) 检查宿主机的连接。第 3 步还要从 Keycloak 验证。

```sh
DIRECTORY_HOST=dc01.example.org
DIRECTORY_CA=/secure/directory-ca.pem
openssl s_client -connect "$DIRECTORY_HOST:636" -servername "$DIRECTORY_HOST" \
  -verify_hostname "$DIRECTORY_HOST" -verify_return_error -CAfile "$DIRECTORY_CA" </dev/null
```

验证成功后再继续。如果 Keycloak 已信任该 CA，请跳过下一条命令。否则，请在维护窗口内使用[可选的 Compose 配置](../../infra/server/compose.directory.yml)，将 PEM 文件以只读方式挂载到 [Keycloak 的信任目录](https://www.keycloak.org/server/keycloak-truststore)。整个 Keycloak 进程都会信任这些 CA，请逐一审核。

如果环境变量或 `.local/server/settings` 中已有 **`POLKA_EXTRA_COMPOSE`**，请把 `keycloak.volumes` 条目合并到现有扩展配置中并保留原路径。安装程序只记录一个扩展文件路径。没有其他扩展时，请在设置上述变量的同一终端中运行以下命令。

```sh
install -m 0644 "$DIRECTORY_CA" .local/server/directory-ca.pem &&
POLKA_EXTRA_COMPOSE="$PWD/infra/server/compose.directory.yml" sh infra/server/up.sh
```

安装程序可能会重新构建镜像并短暂停止服务，随后会保存绝对路径。请保留对应路径下的 PEM 和 Compose 文件。更换 CA 时请重新验证证书，更新文件后通过安装程序重启。为恢复操作单独保存这些文件。

## 3. 配置目录提供程序

通过安装程序提供的 SSH 隧道打开 Keycloak 管理控制台。选择 **polka-dev → User federation → Add LDAP providers**（LDAP 选项）。不要将企业目录添加到 `master`。首次保存前先选好目录类型、编辑模式和导入选项，这些设置会影响默认的属性映射。下表以单域为例，请与域管理员核实实际值。参阅 [Keycloak LDAP 联合身份指南](https://www.keycloak.org/docs/latest/server_admin/index.html#_ldap)。

| 设置 | 试点建议值 |
| --- | --- |
| Vendor / Edit mode | Active Directory / `READ_ONLY` |
| Connection URL | `ldaps://dc01.example.org:636`。使用此地址时关闭 StartTLS |
| Bind type / Bind DN | 通过 LDAPS 使用 `simple` / `CN=Polka Reader,OU=Services,DC=example,DC=org` |
| Bind credential | 在管理员控制台直接输入密码。请勿写入 Git、命令行或截图 |
| Users DN / Search scope | `OU=PolkaPilot,DC=example,DC=org` / One Level，仅查找该 OU 直属用户 |
| Username / RDN / UUID LDAP attributes | `sAMAccountName` / `cn` / `objectGUID` |
| Import Users / Sync Registrations | **开启** / **关闭** |
| Periodic sync | 在确认试点范围和映射之前保持关闭 |

依次执行 **Test connection** 和 **Test authentication**，两项都应成功。保存后检查 **Mappers**。核对 `mail` → 邮箱、`givenName` → 名、`sn` → 姓，并检查 **MSAD User Account Mapper** 对 `userAccountControl` 和 `pwdLastSet` 的处理。请在 AD 中修改域密码。切勿给员工分配 `polka-demo` 领域角色，该角色允许演示账号跳过第二重验证。

**为什么需要开启 Import Users。** 波尔卡要求 OIDC 令牌中的 `sub` 为 UUID。导入后，Keycloak 为用户建立本地身份，密码仍由 AD 验证。查找用户或登录时即可触发导入，因此要先确认范围。请勿通过删除再新建用户来修复映射。身份标识变化后，任务和权限可能仍关联在旧账号上。

## 4. 验证授权与撤权

1. 查找一位测试用户，核对姓名、唯一邮箱和 Keycloak 用户 ID。让用户登录，绑定动态验证码应用，妥善保管恢复代码。用另一浏览器登录时应进入同一份用户资料。
2. 确认用户无法通过直接链接打开受限项目。邀请该用户加入试点项目。邀请要求 `email_verified=true` 且邮箱与邀请地址一致。请按组织流程验证邮箱归属，切勿将整个目录的邮箱统一设为已验证。
3. 在波尔卡内授予必要的最低项目权限，确认该用户只能看到允许的内容。团队和项目成员由波尔卡管理。仅将 AD 组导入 Keycloak 不会授予项目权限。
4. 用第二个账号演练离职流程。在波尔卡和 AD 中停用账号，结束 Keycloak 会话，检查现有权限、邀请和已分配的工作。测试已打开的标签页、重新登录以及访问私有附件。缓存和现有会话可能使 AD 变更延迟生效，请记录实际耗时。
5. 完成验证后，再按需为已确认的范围启用定期同步。监控登录失败、证书到期和用户名或邮箱变更。升级 Keycloak 后重复检查。

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 证书或主机名错误 | 检查 Keycloak 侧的 DNS、证书 SAN、证书链和 PEM 挂载。保持证书校验开启 |
| 连接成功但绑定失败 | 检查服务账号 DN、读取权限、密码轮换和域安全策略 |
| 登录成功但工作区打不开 | 检查领域、`sub` 是否为 UUID、是否仅有一个组织及邮箱是否重复。请勿记录令牌 |
| 找不到邀请 | 核对已验证邮箱，重新登录，再查看邀请状态和邮件队列 |

如需回滚，请用本地管理员登录，停用目录提供程序和同步计划，结束受影响的会话，再测试本地登录。保留用户及其标识。移除可选挂载时，请恢复原有的扩展配置和已保存的 `POLKA_EXTRA_COMPOSE` 值，然后运行 `sh infra/server/up.sh`。挂载仍有效时请勿删除 PEM 文件。

---

下一步 → [日常运维](operations.zh-CN.md)
