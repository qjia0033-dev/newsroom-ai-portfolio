# FieldKit · 新闻审稿与面试出题

模拟来稿写的是 2025 年税前利润。模型给出的草稿引用了正确的参考文章，却把年份写成 2024 年。工作台发现这个数字在来稿里找不到，把任务转给编辑。

这是我做这套本机工作台的原因。新闻稿需要逐个核对事实，面试题也需要回到简历原句。系统先找资料，再生成草稿。审核人能修改正文和引用，也能退回。只有通过并完成归档的任务才可导出。

| 业务案例 | 演示时要做的判断 | 操作指南 |
|---|---|---|
| [Newsroom AI](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/engineering/newsroom.html) | 12 亿元投资获批了，能否写成资金已到账？ | [对照来稿审核](docs/newsroom.md) |
| [JobAtlas](https://qjia0033-dev.github.io/newsroom-ai-portfolio/projects/engineering/jobatlas.html) | 求职者做过历史销售统计，简历能否支持销售预测的追问？ | [逐句核对经历](docs/jobatlas.md) |

新闻项目从课程团队的 Make.com 演示开始，我在课后独立开发了审稿工作台。求职项目包括[简历诊断与岗位准备流程](https://github.com/qjia0033-dev/JobAtlas/blob/main/docs/workflows.md)，公开版在浏览器里独立运行。这里的 FieldKit 是单独开发的检索、生成与审核扩展，使用公开资料和模拟输入，不自动读取个人简历，也不向媒体或招聘网站提交内容。

[新闻审稿录屏](../projects/engineering/newsroom.mp4)　·　[面试出题录屏](../projects/engineering/jobatlas.mp4)

## 先看证据

- [本机模型对照](docs/evaluation.md)使用相同的 6 条输入。限定输出字段与可选引用后，格式及编号通过的从 1 条变成 6 条。仍有 1 条因出现没有依据的数字转给人工处理，正是开头的例子。
- [检索与查重](retrieval/REPORT.md)使用 [49 份资料、77 个检索问题和 26 对查重样本](data/README.md)。既检查能否找到对应材料，也检查没有答案时能否停下来。
- [BGE-M3 离线对照](retrieval/EMBEDDINGS.md)中，58 条有依据的问题首项都找对了。未设分数下限时，19 条没有依据的问题也都给出了候选。该模型只用于离线实验。
- [验收方法](docs/acceptance.md)说明怎样核对审批、引用、导出和重复请求。[恢复测试](docs/restart.md)演示连续超时后更换进程，检查已经完成的步骤有没有重跑。

以上是开发样本和本地功能测试。尚未衡量编辑查错时间、求职者面试表现或真实用户采用率。

## 在电脑上试一次

在包含 `compose.yaml` 的目录执行以下命令。需要 Python 3.10 以上、运行中的 Docker 和支持 `--wait` 的 Compose。若没有 `ui/dist`，还需要 Node.js 22.12 以上及 npm。首次构建需要联网拉取镜像和依赖。

```sh
sh scripts/start.sh
```

1. 打开终端显示的地址，默认是 [本机工作台](http://127.0.0.1:18741/)。用负责人账号 `lead` 登录，密码见本机 `.env` 的 `LEAD_PASSWORD`。
2. 选项目，点“填入示例”后提交。核对原文、修改草稿并勾选依据，点“审核通过”后导出 JSON。
3. 初次安装默认使用预设草稿，不需要模型账号。可切换到“模拟超时”，再从任务记录继续。要使用本机模型、切换角色或查看监控，请读[运行手册](docs/operations.md)。

## 任务经过哪些步骤

```mermaid
flowchart LR
  U[React 操作页] --> W[Nginx]
  W --> A[FastAPI 登录与权限]
  A --> G[LangGraph 工作流]
  G --> R[查重与本地检索]
  G --> M[预设草稿或配置的模型]
  G --> P[(PostgreSQL 任务和审计)]
  G --> H[人工核对正文与引用]
  H -->|批准| J[归档与 JSON 导出]
  H -->|拒绝| X[结束]
```

[工作流](api/core.py) · [权限与接口](api/main.py) · [模型适配](api/provider.py) · [检索](retrieval/engine.py) · [操作界面](ui/main.jsx) · [自动验收](tests/test_pipeline.py) · [独立资料导入工具](toolkit/README.md)
