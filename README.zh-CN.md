<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <a href="README.ru.md">Русский</a> &nbsp;·&nbsp; <strong>简体中文</strong>
</p>

<p align="center">
  <img src="docs/brand/polka.zh-CN.jpg" width="100%" alt="波尔卡旁的看板、日历和甘特图">
</p>

<h1 align="center">波尔卡 · 自托管团队项目管理工具</h1>

<p align="center">在日历中调整截止日期，看板、列表和甘特图同步更新。<br>在自有服务器上，团队共用同一张任务卡。</p>

<p align="center">
  <a href="CHANGELOG.md"><img src="docs/brand/release.svg" height="28" alt="v0.1.0-beta.1"></a>
  <a href="#demo"><img src="docs/brand/compose.svg" height="28" alt="Docker Compose"></a>
  <a href="#tour"><img src="docs/brand/interface.svg" height="28" alt="英语、俄语和简体中文"></a>
  <a href="LICENSE"><img src="docs/brand/license.zh-CN.svg" height="28" alt="内部使用许可"></a>
</p>

<p align="center">
  <a href="https://github.com/s11va9/polka-workspace/stargazers"><img src="https://img.shields.io/github/stars/s11va9/polka-workspace?style=for-the-badge&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZD0ibTEyIDIgMy4xIDYuNCA3IDEtNS4xIDUgMS4yIDctNi4yLTMuMy02LjIgMy4zIDEuMi03LTUuMS01IDctMVoiIGZpbGw9IiNmZmRhODYiLz48L3N2Zz4%3D&amp;label=%E6%98%9F%E6%A0%87&amp;labelColor=25383d&amp;color=83591f" height="28" alt="星标 · GitHub"></a>
  <a href="https://github.com/s11va9/polka-workspace/releases"><img src="https://img.shields.io/badge/dynamic/xml?url=https%3A%2F%2Fimg.shields.io%2Fgithub%2Fdownloads%2Fs11va9%2Fpolka-workspace%2Fpolka-source.tar.gz.svg%3FdisplayAssetName%3Dfalse%26label%3Dx&amp;query=concat%28substring%28%270%27%2C1%2Cnumber%28%2F%2A%2F%40aria-label%3D%27x%3A+no+releases+found%27%29%29%2Csubstring-after%28%2F%2A%5Bnot%28%40aria-label%3D%27x%3A+no+releases+found%27%29%5D%2F%40aria-label%2C%27x%3A+%27%29%29&amp;label=%E4%B8%8B%E8%BD%BD%E9%87%8F&amp;labelColor=25383d&amp;color=176353&amp;style=for-the-badge&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZD0iTTEyIDN2MTJtLTUtNSA1IDUgNS01TTQgMTZ2NGgxNnYtNCIgc3Ryb2tlPSIjOWZlNmM4IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS13aWR0aD0iMi4zIiBmaWxsPSJub25lIi8%2BPC9zdmc%2B" height="28" alt="下载量 · polka-source.tar.gz"></a>
</p>

<p align="center">
  <a href="#demo"><strong>运行演示</strong></a> &nbsp;&nbsp; <a href="docs/guides/pulse.zh-CN.md">界面截图</a> &nbsp;&nbsp; <a href="docs/guides/server.zh-CN.md">部署</a> &nbsp;&nbsp; <a href="docs/guides/index.zh-CN.md">使用文档</a> &nbsp;&nbsp; <a href="CHANGELOG.md">版本说明</a>
</p>

> **Beta 1 · 适合企业内部试用**  
> 你可以用两个演示账号体验协作，也可以从空白环境开始部署。波尔卡（Polka）会按浏览器的语言偏好顺序匹配支持的语言，均不匹配时使用英语。在**我的个人资料 → 界面语言**中选择简体中文、英语或俄语，设置会同步到所有设备。选择**跟随浏览器**即可恢复自动选择。

<a name="demo"></a>

## 运行本地演示

在 Linux 电脑上将源码解压到独立目录。请安装 Docker Engine 和 Compose 插件，并确保当前账号可以访问系统的 Docker 套接字。首次构建需要联网。在源码根目录运行以下命令。

```sh
POLKA_DEMO_LANGUAGE=zh-CN sh scripts/dev/bootstrap.sh
```

首次启动时，示例项目会使用指定的语言。再次运行会保留已有的名称和任务。你可以单独更改界面语言。

打开 [localhost:4173](http://localhost:4173)，使用 **`alice`** 登录。在本地 `.env` 文件中查找 `POLKA_DEMO_PASSWORD` 对应的密码。请勿分享此文件。演示账号共用密码，请仅在本机运行演示环境。

<details>
<summary><strong>检查环境、查看服务状态或停止演示</strong></summary>

```sh
# 只检查运行条件，不启动服务
sh scripts/dev/bootstrap.sh --check

# 查看服务状态
sh scripts/compose.sh ps

# 停止演示并保留数据
sh scripts/compose.sh stop
```

再次运行启动命令即可继续使用。如果无法登录，请确认浏览器地址是 `http://localhost:4173`。准备向团队开放时，请先阅读[服务器部署指南](docs/guides/server.zh-CN.md)。

</details>

<a name="tour"></a>

## 体验任务交接

1. 打开项目 **波尔卡上线**，找到 **测试协作**。将任务指派给 **鲍勃**，并把截止日期设为明天。
2. 在另一个浏览器配置文件中，用同一个演示密码登录 **`bob`**。进入**我的工作**，选择**在看板上显示**。波尔卡会高亮显示对应的卡片。
3. 打开**日历**，选中明天的日期，将任务的截止日期移到另一天。回到艾丽丝的浏览器窗口，打开卡片，确认日期已更新。

| 想完成的操作 | 入口 |
| --- | --- |
| 查看各项目中分配给自己的任务 | **我的工作** |
| 移动卡片或按编号查找任务 | **看板**或**列表** |
| 查看截止日期和任务依赖关系 | **日历**或**甘特图** |
| 对比预估工时和实际工时 | **工时** |
| 与同事一起编辑项目笔记 | **文档** |

## 在企业内部试用

请使用**独立的全新安装目录**。单服务器部署方案提供 HTTPS 和 Keycloak 身份认证，不会创建演示账号。创建首位管理员后，用第二个账号检查成员权限。导入业务数据之前，请验证邮件投递、附件扫描以及从异机备份恢复数据的流程。

[系统概览](docs/guides/index.zh-CN.md) · [服务器部署](docs/guides/server.zh-CN.md) · [Active Directory](docs/guides/directory.zh-CN.md) · [邮件、备份与升级](docs/guides/operations.zh-CN.md)

## 许可与反馈

**个人使用和企业内部使用均免费**，可以根据内部需要修改软件。营利性企业也可使用波尔卡管理自身业务。根据[内部使用许可协议（1.0 版）](LICENSE)，只有权利人有权将软件商业化。销售修改版、向第三方提供托管服务、分发软件或就波尔卡相关服务收费，均需另行取得书面许可。第三方组件适用[各自的许可条款](THIRD_PARTY_NOTICES.md)。

[提出建议](CONTRIBUTING.md) · [私下报告安全问题](SECURITY.md) · [构建源码包](docs/runbooks/source-release.md)

**共同创作者** · OpenAI 的编程智能体 [Codex](https://openai.com/codex/) 参与了开发、测试和文档编写。
