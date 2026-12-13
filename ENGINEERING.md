# 编辑改了稿，旧窗口还能签发吗？

我用两个浏览器窗口打开同一篇稿子。审稿人读完后，我在另一个窗口把 **12 家** 改成了 **120 家**。

**[试试旧窗口审批 ↗](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#versions)**　·　[看双窗口测试](https://github.com/qjia0033-dev/editer/blob/main/frontend/tests/revisions.cjs#L64-L98)

## 数字对不上，工作台提醒编辑

我还把营收增幅从 **18%** 改成了 **12%**。原稿里有 12 家店，找不到 12% 的增幅。

[![保存改稿后，右侧分别提示标题新增的 120 和正文新增的 12%。点击打开原稿，试改这两个数字。](current-check.png)](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#source)

[打开家具商原文](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#source)，点标题即可修改。每次保存或撤销，工作台都会重新[核对数字和单位](https://github.com/qjia0033-dev/editer/blob/main/backend/app/fact_check.py#L80-L112)。

## 版本对不上，服务器拦下审批

旧窗口还显示 12 家。点「审核通过」后，服务器返回 **409**，稿件仍在待审列表里。

[![旧窗口显示稿件已更新，需重新加载。点击体验这次冲突。](version-conflict.png)](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#versions)

我把读稿时的版本号随审批一起提交。[接收请求时](https://github.com/qjia0033-dev/editer/blob/main/backend/app/agents/runs.py#L232-L259)查一次，[写入决定前](https://github.com/qjia0033-dev/editer/blob/main/backend/app/agents/editorial_graph.py#L317-L337)再查一次。即使改完又撤销，也得重读才能签发。

[重新核对标题](https://qjia0033-dev.github.io/newsroom-ai-portfolio/demo/#desk)　·　[五轮改写结果](https://qjia0033-dev.github.io/newsroom-ai-portfolio/#results)　·　[返回作品集](README.md)
