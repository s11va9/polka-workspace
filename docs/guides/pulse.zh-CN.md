# 波尔卡 · 跟着团队上线 API 监控服务

[English](pulse.md) · [Русский](pulse.ru.md) · **简体中文** · [系统概览](index.zh-CN.md) · [返回波尔卡](../../README.zh-CN.md)

六名成员计划在 2027 年 9 月 28 日上线 Pulse，从三个地区监控 50 个 HTTP 端点。团队需要确保同一次故障只触发一次告警。下面以任务 **PLS-110** 为例，看看团队如何从看板一路跟进到手机上的讨论。

截图采用波尔卡的英文界面，项目和成员均为虚构。本地演示环境使用另一组示例任务。点击任意图片即可查看原图。

## 看板 · 九月迭代

看板将 22 个任务分为四列。在 **In progress** 列顶部找到“Alert on high p95 latency”，查看负责人、截止日期和检查清单进度。

[![Pulse 项目看板，按进度分为四列](../screenshots/pulse-board.jpg)](../screenshots/pulse-board.jpg)

## 任务卡片 · 何时发送告警

打开 **PLS-110**。Leo 和 Tao 已经确认了最低样本量和告警合并规则。接下来要重放一次延迟突增的过程，验证服务恢复后能否正确关闭事件。

[![PLS-110 的负责人、截止日期和已完成两项的三项检查清单](../screenshots/pulse-card.jpg)](../screenshots/pulse-card.jpg)

## 列表 · 核对工作量

在表格中比较各项任务的优先级、预估工时和截止日期。点击任务名称旁的看板图标，即可在本次迭代中找到对应的卡片。

[![任务列表中的负责人、优先级、日期和预估工时](../screenshots/pulse-list.jpg)](../screenshots/pulse-list.jpg)

## 甘特图 · 哪些任务会影响上线

沿着绿色依赖链，从部署各地区的探测节点一直看到上线。团队需要先拿到 24 小时稳定性测试的结果，才能在 9 月 27 日批准候选版本。

[![甘特图用四种颜色区分四条任务依赖链](../screenshots/pulse-gantt.jpg)](../screenshots/pulse-gantt.jpg)

## 日历 · 九月的截止日期

选择 **Deadlines only** 后，告警规则任务只在截止日 9 月 20 日显示一次。团队计划于 28 日启动试点，30 日汇总反馈。

[![深色模式下的 2027 年 9 月日历，仅显示截止日期](../screenshots/pulse-calendar.jpg)](../screenshots/pulse-calendar.jpg)

## 文档 · 确定上线标准

团队在文档中约定检查覆盖率、告警规则和恢复条件。上线当天先接入 10 个端点，确认三个地区都按时上报后，再增加至 50 个。

[![文档编辑器中的 Pulse 上线标准和四步发布计划](../screenshots/pulse-documents.jpg)](../screenshots/pulse-documents.jpg)

## 成员 · 谁在参与项目

找到负责 PLS-110 的工程师，看看谁在线。姓名下方的职位说明成员的分工，项目角色则决定他们在波尔卡中的权限。

[![六名项目成员的职位、角色和在线状态](../screenshots/pulse-members.jpg)](../screenshots/pulse-members.jpg)

## 手机 · 在任务中讨论

如果五分钟内只有 42 个样本，该怎么办？测试和工程团队在 **PLS-110** 的讨论中决定跳过这个时间窗口，并为这种情况补充测试。

[![手机深色界面中关于样本数量不足的讨论](../screenshots/pulse-discussion-mobile.jpg)](../screenshots/pulse-discussion-mobile.jpg)
