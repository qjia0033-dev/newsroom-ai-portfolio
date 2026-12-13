# Newsroom AI · BMI 编辑部工作台

[试用筛选器](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#filter) · [打开审稿台](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/) · [选稿计时](https://qjia0033-dev.github.io/newsroom-ai-portfolio/trial/) · [工程源码](https://github.com/qjia0033-dev/editer) · [作品集](https://qjia0033-dev.github.io/newsroom-ai-portfolio/) · [PDF](https://qjia0033-dev.github.io/newsroom-ai-portfolio/Newsroom-AI.pdf)

在 Monash 的项目答辩中，我向马来西亚商业媒体 Business Media International（BMI）演示了 Make.com 采编原型。客户提到，编辑还需要一个筛选器。课后我用 React、FastAPI 和 LangGraph 独立开发了现在这版工作台。

**选稿。** 演示中有 10 篇虚构来稿。选「槟城商业通讯」和「未改写」后还剩 3 篇。点开一篇，送到审稿台，就能对照原文改标题。

**[五轮改写](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#results)。** 本地用真实模型重复处理同一组 30 篇稿件，一次改写就送审的篇数依次为 25、25、30、30、29。

**[双窗口审批](ENGINEERING.md)。** 编辑改稿后，审稿人从旧窗口提交的审批会被拦下。重新加载并核对当前版本后才能继续。

[![文章库按来源和改写状态筛出三篇来稿](filter.jpg)](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#filter)

演示无需登录，改写建议为预设样例，刷新后重置。多人审批只在工程版中验证，线上演示不连接模型或发布服务。

## 编辑选稿需要多久

[两轮计时试用](https://qjia0033-dev.github.io/newsroom-ai-portfolio/trial/)每轮提供 12 篇虚构来稿，随机安排逐篇查找和使用筛选器的顺序。网页在本机显示用时、漏选和误选。试用者可以下载匿名结果，网页不会上传。

目前没有经确认的编辑试用记录。模型送审速度不能推算编辑节省的工时。[试用方法与上线首周检查](https://github.com/qjia0033-dev/editer/blob/main/docs/bmi/editor-pilot.md) · [离线汇总脚本](https://github.com/qjia0033-dev/editer/blob/main/evaluation/editor_trial.py)

## 工程取舍

| 编辑部的问题 | 设计与验证 |
| --- | --- |
| 不同日期的汇率简讯很像，自动过滤可能漏稿 | 模型起草前先列出疑似重复报道，由编辑判断是否继续。[查看方案](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#brief) |
| 范文里的事实可能混入新稿 | 我整理了 6 篇《SME Magazine》署名稿的双语写作笔记。范文只用于参考写法，数字仍回到本篇来稿核对。[查看产品截图](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#workspace) |
| 一个人改了标题，另一个人还在旧窗口签发 | 保存后重新核对标题和正文，拦下对旧版本的审批。[看双窗口实测](ENGINEERING.md) |
| 改写超时后，编辑不想重新选稿 | 本地模拟连续四次超时，人工重试后第五次成功。读稿、查重和检索各执行一次。[回放故障测试](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#replay) |

## 五轮改写测试

2026 年 11 月 13 日，我用 DeepSeek 在本机处理英文财经新闻。每轮 30 篇，三路并发。首次送审指只调用一次改写模型就进入人工审核队列。

| 轮次 | 首次送审 | 最终送审 | 送审耗时中位数 | 观察 |
| --- | ---: | ---: | ---: | --- |
| 初测 | 25 | 30 | 7.0 秒 | 5 篇需要再次改写 |
| 记录退回原因 | 25 | 30 | 8.0 秒 | 5 篇的电头日期都被误判为新增数字 |
| 加入发布日期 | 30 | 30 | 7.0 秒 | 漏写提醒增至 28 篇 |
| 仅在核对新增数字时使用日期 | 30 | 30 | 6.5 秒 | 漏写提醒降至 1 篇 |
| 后续运行 | 29 | 30 | 7.0 秒 | 1 篇因摘要式措辞重写 |

[切换五轮数据](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#results) · [五轮原始汇总](https://github.com/qjia0033-dev/editer/tree/main/evaluation/results) · [试点方案](https://github.com/qjia0033-dev/editer/blob/main/docs/bmi/editor-pilot.md)

计时止于进入人工审核队列。WordPress 使用模拟接口，编辑工时、事实准确率和客户采用情况尚未实测。网页中的来稿为虚构示例，交互无需登录或模型密钥。
