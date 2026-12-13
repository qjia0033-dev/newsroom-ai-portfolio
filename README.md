# Newsroom AI · BMI 编辑部工作台

**江倩　/　FDE 作品集**　　[免登录体验中文工作台](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/)　·　[浏览互动案例](https://qjia0033-dev.github.io/newsroom-ai-portfolio/)　·　[技术实测](ENGINEERING.md)　·　[查看演示稿](https://qjia0033-dev.github.io/newsroom-ai-portfolio/Newsroom-AI.pdf)

打开审稿台，先看「原文」里的开店时间，再切回「核对建议」。你可以采用建议，也可以点击标题自己改。通过后可下载 CSV 或 JSON 文件。

演示使用虚构来稿、预设建议和 AI 示意图，所有修改仅在当前页面生效，不会调用模型或对外发稿。

**“槟城家具商明年再开 12 家店。”这个标题能发吗？**

来稿说，家具商第三季度新开了 12 家店，明年计划继续扩张。12 这个数字有出处，可谁也没说明年要开几家。工作台把原文和初稿摆在一起，让编辑在签发前发现这种错误。

[跟着财经编辑林悦审一次稿](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#exercise)　·　[看她最后用了什么标题](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#headline)

[![在线试用中文审稿台](desk.jpg)](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/)

## 我做了什么

在 Monash FIT5233 课程团队中，我为马来西亚商业媒体 Business Media International（BMI）设计采编方案，搭建 Make.com 原型并主讲客户答辩。课后我独立用 React、FastAPI 和 LangGraph 开发了可运行的工作台。

| 编辑部的问题 | 设计与验证 |
| --- | --- |
| 不同日期的汇率简讯很像，自动过滤可能漏稿 | 模型起草前先列出疑似重复报道，由编辑判断是否继续。[查看方案](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#brief) |
| 范文里的事实可能混入新稿 | 我整理了 6 篇《SME Magazine》署名稿的双语写作笔记。范文只用于参考写法，数字仍回到本篇来稿核对。[查看产品截图](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#workspace) |
| 一个人改了标题，另一个人还在旧窗口签发 | 保存后重新核对标题和正文，拦下对旧版本的审批。[看双窗口实测](ENGINEERING.md) |
| 改写超时后，编辑不想重新选稿 | 本地模拟连续四次超时，人工重试后第五次成功。读稿、查重和检索各执行一次。[回放故障测试](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#replay) |

## 五轮实测里，我改了两次日期规则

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
