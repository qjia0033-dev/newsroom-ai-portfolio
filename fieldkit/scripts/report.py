"""Check two comparable runs and calculate the report without calling a model."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROJECTS = ("newsroom", "jobatlas")


def read(mode):
    data = json.loads((ROOT / "artifacts" / f"{mode}.json").read_text())
    if set(data) != set(PROJECTS):
        raise ValueError(f"Unexpected project set in {mode}")
    for project, rows in data.items():
        if len(rows) != 3:
            raise ValueError(f"Expected three test inputs for {project}")
        for row in rows:
            trace = row["trace"]
            if (row["payload"]["project"] != project or not row["target"]
                    or trace["output_format"] != mode or trace["mode"] != "live"
                    or trace["model"] != "qwen2.5:1.5b"
                    or trace["status"] not in {"review", "manual"}):
                raise ValueError(f"Unexpected input or execution mode for {project}")
    return data


def check_pairs(a, b):
    for project in PROJECTS:
        for i, (x, y) in enumerate(zip(a[project], b[project], strict=True), 1):
            if (x["payload"] != y["payload"] or x["target"] != y["target"]
                    or any(x["trace"][k] != y["trace"][k]
                           for k in ("prompt_version", "model", "hits", "mode"))):
                raise ValueError(f"Unpaired input or retrieval results for {project} #{i}")


def summary(name, rows):
    traces = [r["trace"] for r in rows]
    n = len(rows)
    ms = sorted(r["ms"] for r in rows)
    called = sum(bool(t["attempts"]) for t in traces)
    valid = sum(t["generation_valid"] is True for t in traces)
    relevant = sum(bool(set(r["target"]) & set(r["trace"]["citations"])) for r in rows)
    ready = sum(t["status"] == "review" for t in traces)
    duration = f"{ms[math.ceil(n * .5) - 1]} / {ms[math.ceil(n * .95) - 1]}"
    tokens = " / ".join(str(sum(t[k] for t in traces)) for k in ("input_tokens", "output_tokens"))
    return (f"|{name}|{n}|{called}|{valid}/{called}|{relevant}/{called}|"
            f"{ready}|{n - ready}|{duration}|{tokens}|")


def report():
    a, b = read("json_object"), read("json_schema")
    check_pairs(a, b)
    lines = [
        "# 同一批输入，改用受约束的模型输出", "",
        "在本机用 Ollama 调用 Qwen2.5 1.5B。新闻和求职各取前三条有标注答案的问题，配相同的模拟来稿或情境。"
        "先要求输出 JSON，再要求按给定字段填写，并限制可引用的编号。输入、检索及生成记录见 "
        "[第一轮](../artifacts/json_object.json) 与 [第二轮](../artifacts/json_schema.json)。", "",
        "|任务|输入|调用模型|格式及编号通过|含目标引用|待人审|异常转人工|P50 / P95 毫秒|输入 / 输出 token|",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for name, records in (("普通 JSON", a), ("限定字段和编号", b)):
        for project in PROJECTS:
            lines.append(summary(f"{project} · {name}", records[project]))
        lines.append(summary(f"合计 · {name}", [r for p in PROJECTS for r in records[p]]))
    lines.extend([
        "", "从提交到首次停下供人处理，包含数据库写入与检索，不含人工时间。延迟按最近秩计算，样本很小，P95 就是最慢一次。"
        "模型在本机运行，没有按量支付外部接口费用，未折算硬件与电费。", "",
        "格式通过只说明字段有效且编号存在。含目标引用指至少引用了一项预期资料，多引无关资料也可能命中。"
        "没有直接批准任何草稿。未统计编辑节时、真实用户采用率或客户收入。", "",
        "## 第二轮仍需复核的输出", "",
    ])
    count = len(lines)
    for project in PROJECTS:
        for i, row in enumerate(b[project], 1):
            trace = row["trace"]
            if trace["status"] == "manual" or set(trace["citations"]) != set(row["target"]):
                actual = ", ".join(trace["citations"]) or "没有引用"
                lines.append(f"- {project} 第 {i} 条。{trace['reason']}。预期 {', '.join(row['target'])}，实际 {actual}。"
                             f"输入为「{row['payload']['context'].rstrip('。')}」。模型草稿为「{trace['draft'].rstrip('。')}」。")
    if len(lines) == count:
        lines.append("本轮未发现转人工或引用集合与标注不一致的样例，事实仍需人工核对。")
    lines.extend([
        "", "## 怎样判断能不能交付", "",
        "新闻要逐处比对时间、主体、数字。范文只提供写法，不能提供事实。求职问题要读完引用经历，检查它是否真的支持问题。"
        "审核页可以勾选来源并改正文，下载记录同时保留机器原稿和人工定稿。", "",
        "用 `python3 scripts/report.py` 可对两份记录重新统计，无需调用模型。要重新生成，请先按[运行手册](operations.md)"
        "准备本机模型 `qwen2.5:1.5b` 和配置，在工作台根目录执行 `sh scripts/compare.sh`。脚本使用隔离检查库，更新两份记录及本报告。"
        "不同硬件或模型构建可能产生不同结果。"
    ])
    (ROOT / "docs/evaluation.md").write_text("\n".join(lines) + "\n")
    print(*lines[6:12], sep="\n")


if __name__ == "__main__":
    report()
