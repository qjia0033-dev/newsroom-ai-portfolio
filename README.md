# Newsroom AI · 编辑先选稿，AI 再写初稿

马来西亚商业媒体 BMI 在答辩时提出，来稿送给 AI 之前，编辑需要先筛一遍。

## 10 篇来稿 → 筛出 3 篇 → 只改写 1 篇

**[试用筛选器](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#filter)** · [审稿台](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/) · [计时试用](https://qjia0033-dev.github.io/newsroom-ai-portfolio/trial/) · [作品集](https://qjia0033-dev.github.io/newsroom-ai-portfolio/) · [PDF](https://qjia0033-dev.github.io/newsroom-ai-portfolio/Newsroom-AI.pdf) · [源码](https://github.com/qjia0033-dev/editer)

[![从文章库选一篇交给 AI 模拟改写](filter.jpg)](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#filter)

筛选和预览不触发改写。点开一篇，选「模拟 AI 改写这篇」。演示用虚构来稿和预设初稿。

## 我的实现

我用 Make.com 搭了答辩原型，课后用 React、FastAPI 和 LangGraph 独立开发了工作台。

| 要验证的事 | 结果 |
| --- | --- |
| [哪些稿件会交给 AI](https://github.com/qjia0033-dev/editer/blob/main/backend/tests/test_before_rewrite.py) | 筛选时没有改写请求。启动后，只有选中的稿件进入改写。 |
| [五轮改写](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#results) | 同一组 30 篇真实财经新闻，一次改写就送审的篇数分别为 25、25、30、30、29。 |
| [两人同时审稿](ENGINEERING.md) | 内容一变，旧窗口就不能签发新版。 |

[两轮计时练习](https://qjia0033-dev.github.io/newsroom-ai-portfolio/trial/)只测选稿。暂无客户实测数据。[试用方法](https://github.com/qjia0033-dev/editer/blob/main/docs/bmi/editor-pilot.md) · [离线汇总](https://github.com/qjia0033-dev/editer/blob/main/evaluation/editor_trial.py)

<details>
<summary>工程取舍与五轮测试明细</summary>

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

</details>
