# 江倩的作品集

这里收录了我独立开发的新闻审稿台、求职工具，以及我参与设计和验收的马来西亚净滩地图。

**[看产品设计与取舍](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/?role=pm)**　·　**[看工程实现与测试](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/?role=fde)**

| 项目 | 为谁解决什么问题 |
| --- | --- |
| [Newsroom AI · 新闻审稿台](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/case/newsroom.html#pm) | 初稿把「已开 12 家店」写成「明年再开 12 家」。编辑点一下「12」，就能对照原句改标题。 |
| [JobAtlas · 求职工作区](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/case/jobatlas.html#pm) | 面试前，求职者打开这次申请，就能找回投给这家公司的简历，接着写上次的回答。 |
| [Radar Pantai · 净滩地图](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/case/radar-pantai.html#pm) | 志愿者选好海滩，打开「海洋生物」开关，就能在垃圾分布图上查看附近可能出现的物种。 |

## [看同一篇新闻的三种写法](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#write/compare)

「这家老书店周五恢复夜读。」写成快讯，这一句就够了。可我要是想去，还得知道**几点能去，座位怎么约**。

在 Newsroom AI 里选「读者问答」，标题就变成了「周末想去书店夜读，几点能去？」网页版使用示例初稿，你可以自己动手改。

<a href="https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#write/faq">
  <picture>
    <source media="(max-width: 620px) and (prefers-color-scheme: dark)" srcset="story-phone-dark.jpg">
    <source media="(max-width: 620px)" srcset="story-phone-light.jpg">
    <source media="(prefers-color-scheme: dark)" srcset="story-dark.jpg">
    <img src="story-light.jpg" width="100%" alt="同一篇书店夜读来稿，切换为读者问答，标题改成周末想去书店夜读，几点能去？">
  </picture>
</a>

点「绑定到此来源」，以后同一来源的来稿就默认用这种写法。换到家具行那篇，标题变成了「旧木椅什么时候能送修？」

[筛选来稿](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#filter)　·　[点数字查原文](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#figures)　·　[试改一个错标题](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#desk)　·　[看两分钟操作](https://qjia0033-dev.github.io/newsroom-ai-portfolio/walkthrough.mp4)

[粘贴自己的稿子](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#write/paste)　·　[为来稿来源指定写法](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#sources)　·　[添加范文](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#voice)

## 源码与测试

- **新闻审稿台**　[工作台源码](https://github.com/qjia0033-dev/editer)　·　[两个窗口同时审稿的测试](ENGINEERING.md)　·　[新闻审稿案例](https://qjia0033-dev.github.io/newsroom-ai-portfolio/)　·　[案例 PDF](https://qjia0033-dev.github.io/newsroom-ai-portfolio/Newsroom-AI.pdf)
- **求职工作区**　[工作区源码](https://github.com/qjia0033-dev/JobAtlas)　·　[简历诊断与岗位准备流程](https://github.com/qjia0033-dev/JobAtlas/blob/main/docs/workflows.md)
- **本机扩展**　[新闻审稿与面试出题的实现和运行方法](fieldkit/README.md)

[江倩的 GitHub](https://github.com/qjia0033-dev)　·　[作品集首页](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/)
