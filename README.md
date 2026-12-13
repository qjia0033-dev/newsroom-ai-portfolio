# Newsroom AI · BMI 编辑部工作台

Newsroom AI 把来稿和改写后的稿件放在一起，方便编辑对照原文改稿、核对数字，再决定通过还是退回。工作台支持中英文。

[试用工作台](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/) · [源码](https://github.com/qjia0033-dev/editer) · [项目介绍](https://qjia0033-dev.github.io/newsroom-ai-portfolio/) · [技术实测](ENGINEERING.md) · [PDF](https://qjia0033-dev.github.io/newsroom-ai-portfolio/Newsroom-AI.pdf)

线上演示用的是虚构来稿和预设建议，无需登录，也不调用模型。你可以改标题、审稿，最后把通过的稿件导出为 CSV 或 JSON。刷新后会恢复到初始状态。

[![点击试用中文审稿台](desk.jpg)](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/)

## 项目背景

在 Monash 的 FIT5233 项目答辩中，我向马来西亚商业媒体 Business Media International（BMI）演示了用 Make.com 搭的采编原型。客户提到，编辑还需要一个筛选器。

课程结束后，我用 React、FastAPI 和 LangGraph 独立开发了现在这版工作台，在「文章库」里加了筛选器。编辑可以按来源、处理状态和是否已改写来筛选稿件。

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

[切换五轮数据](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#results)　·　[查看试点方案](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#delivery)

计时止于进入人工审核队列。WordPress 使用模拟接口，编辑工时、事实准确率和客户采用情况尚未实测。网页中的来稿为虚构示例，交互无需登录或模型密钥。
