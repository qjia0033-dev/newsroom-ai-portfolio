# 样本来源和标注规则

这批固定数据用于开发、复测和演示。检索只读取 documents，queries 和 pairs 是核对答案用的。没有客户原稿、真实求职资料或个人身份信息。

| 文件 | 文档 | 有依据的问题 | 无依据的问题 | 模拟重复对 | 模拟不同对 |
|---|---:|---:|---:|---:|---:|
| [新闻](newsroom.json) | 14 | 16 | 5 | 6 | 8 |
| [求职](jobatlas.json) | 35 | 42 | 14 | 6 | 6 |

## 新闻

- n01 至 n06 来自原项目公开的 [SME Magazine 范文索引](https://github.com/qjia0033-dev/editer/blob/731b3588181f4a1119d7e6cade7c81f992471152/backend/app/resources/bmi-style-sources.json)。仅保留中文写作观察和原刊链接。依次对应第 81 期第 25–27、46–47 页，第 76 期第 22 页，第 72 期第 4–5 页，以及马来西亚版 2020 年 9 月第 30–33、22–25 页。没有收录整篇文章。写法不能作为新来稿的事实来源。
- n07 至 n14 是从 [编辑操作手册](https://github.com/qjia0033-dev/editer/blob/731b3588181f4a1119d7e6cade7c81f992471152/docs/bmi/user-manual.md)整理的操作规则。与范文分组，不能当作额外的刊物样本。
- 查重前 13 对沿用 [模拟新闻](https://github.com/qjia0033-dev/editer/blob/731b3588181f4a1119d7e6cade7c81f992471152/evaluation/tests/fixtures/synthetic_corpus.jsonl)及[原标注](https://github.com/qjia0033-dev/editer/blob/731b3588181f4a1119d7e6cade7c81f992471152/evaluation/tests/fixtures/synthetic_labels.json)的 dup 顺序。剔除 unsure，将各语言稿件压缩为中文短句。第 14 对专测日期不同但汇价相同的简讯。同一事件换种说法算重复。同一企业的利润公告与开厂消息分开。

## 求职

按 [原有 4 份](https://github.com/qjia0033-dev/JobAtlas/blob/8531c15485c3a9a54ff1ece1d488b24ea08ac081/eval/cases.json)和[新增 3 份](https://github.com/qjia0033-dev/JobAtlas/blob/8531c15485c3a9a54ff1ece1d488b24ea08ac081/eval/transfer.json)模拟简历顺序编号。每份取 5 段原经历、8 条岗位要求，保留原有 factId 对应关系。分组限定为同份简历。原标注为 null 的要求没有可引用经历。补充的 12 对模拟申请用于测试查重，按同一公司、同一招募批次、同一岗位编号判断，状态或简历版本变化仍归同一申请。它们没有加入原版 56 条匹配评测。

## 谁做了什么，如何复查

原产品仓库提供范文索引和岗位标注。本次扩展整理了来源、编号和分组，编写新闻问答、补充模拟查重对。新增标注属于开发样本，未经过编辑或招聘人员独立复标。不要把回归结果当成用户使用效果。

1. 从文档 source 核对摘要。每个问题的 expected 列出能直接作答的文档编号。空数组表示资料不足。group 留空时不限分组。标题相近但不能提供所问事实也应留空。
2. 安装检索服务依赖后，在 FieldKit 根目录运行 `python -m retrieval.evaluate`。该命令更新[对照报告](../retrieval/REPORT.md)和[逐项记录](../retrieval/results.json)。
3. 复查时先分开看误选、遗漏和无依据仍给结果，再看查重误报与漏报。调参用过的样本应保留作回归，下轮另收集独立问题做盲测。
