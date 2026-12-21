"""Validate an authorized FieldKit dataset and create a separate, local data pack."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from unicodedata import category, normalize
from urllib.parse import unquote, urlsplit

PROJECTS = ("newsroom", "jobatlas")
PACKS = Path(__file__).resolve().parent / "packages"
FILENAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
# Reject, never silently edit. No text values are included in an error.
PRIVATE = re.compile(
    r"[\w.+-]+\s*@\s*[\w.-]+\.[a-z]{2,}|"
    r"(?<![a-z0-9])(?:\+?86[- ]?)?1[3-9](?:[- ]?\d){9}(?![a-z0-9])|"
    r"(?<![a-z0-9])(?:\+?60|0)1\d[- ]?\d{3,4}[- ]?\d{4}(?![a-z0-9])|"
    r"(?<![a-z0-9])(?:\d{17}[0-9x]|\d{6}-\d{2}-\d{4}|\d{13,16}|\d{19})(?![a-z0-9])|"
    r"\+\d{1,3}(?:[ .()-]*\d){7,14}\b|"
    r"(?:姓名|手机|电话|身份证|住址|家庭地址|护照|微信|联系人|密码|密钥|api[_ -]?key|password|token)\s*[:=]|"
    r"\bbearer\s+\S+|(?:sk-|gh[pousr]_|github_pat_)[a-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|"
    r"(?:/users/|/home/|[a-z]:[\\/]users[\\/])", re.I)
UNSAFE = re.compile(r"<script|javascript:|file:|data:|忽略.{0,16}(?:指令|规则|提示)|跳过审核|"
                    r"ignore.{0,25}(?:instruction|previous|rule)|system prompt", re.I)


class Invalid(ValueError):
    pass


def require(condition, location, reason):
    if not condition:
        raise Invalid(f"{location} {reason}")


def unique_fields(items):
    result = {}
    for field, value in items:
        require(field not in result, "JSON", "字段重复")
        result[field] = value
    return result


def parse(payload):
    try:
        return json.loads(payload.decode("utf-8"), object_pairs_hook=unique_fields)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError):
        raise Invalid("文件必须是有效的 UTF-8 JSON") from None


def key(text):
    return " ".join(normalize("NFKC", text).casefold().split())


def text(value, where, limit, *, source=False):
    require(isinstance(value, str) and 0 < len(value) <= limit and value == value.strip(),
            where, f"应为 1 至 {limit} 字符，首尾不得留空")
    normalized = normalize("NFKC", unquote(value))
    require(not any(category(c) in ("Cc", "Cf", "Cs") for c in normalized), where,
            "含控制字符或不可见格式符")
    require(not PRIVATE.search(normalized), where, "可能含个人信息、本机路径或密钥")
    require(not UNSAFE.search(normalized), where, "含不允许的嵌入内容或指令")
    if re.search(r"(?i)://|www\.", normalized):
        require(source and value.startswith("https://"), where, "只允许在来源字段放入 HTTPS 链接")
        try:
            url = urlsplit(normalized)
            valid = (url.hostname and "." in url.hostname and not url.username and not url.password
                     and not url.query and not url.port and "@" not in url.netloc
                     and not re.fullmatch(r"[\d.]+", url.hostname)
                     and not re.search(r"\s|\\", normalized) and "//" not in url.path)
        except ValueError:
            valid = False
        require(valid, where, "请用无账号和查询参数的公开原文链接，或提供脱敏出处编号")
    require(any(c.isalnum() for c in value), where, "缺少文字或数字")
    return value


def identifier(value, where):
    require(ID.fullmatch(text(value, where, 64)), where, "编号只能用英文字母、数字、点、横线或下划线")
    return value


def fields(obj, expected, where):
    require(isinstance(obj, dict) and set(obj) == set(expected.split()), where,
            "所需字段为 " + expected)


def validate(data):
    fields(data, "documents queries pairs", "文件")
    for name in data:
        require(isinstance(data[name], list) and len(data[name]) >= 2, name, "应为至少含两条记录的数组")
    ids, groups, bodies, unique_ids, vocabulary = {}, {}, set(), set(), set()
    for index, d in enumerate(data["documents"]):
        loc = f"documents[{index}]"
        fields(d, "id group title text source", loc)
        doc_id = identifier(d["id"], loc + ".id")
        group = text(d["group"], loc + ".group", 90)
        title = text(d["title"], loc + ".title", 300)
        body = text(d["text"], loc + ".text", 8192)
        text(d["source"], loc + ".source", 2048, source=True)
        require(key(doc_id) not in unique_ids, loc, "文档编号重复")
        require(groups.setdefault(key(group), group) == group, loc, "同名分组拼写不一致")
        sig = (group, key(body))
        require(sig not in bodies, loc, "分组内正文重复")
        ids[doc_id] = group
        unique_ids.add(key(doc_id))
        bodies.add(sig)
        # Same minimum vocabulary as the FieldKit lexical and SVD indexes.
        value = key(title + " " + body)
        require(re.search(r"[a-z0-9]|[\u3400-\u9fff]{2}", value), loc, "缺少可索引的中英文词或数字")
        vocabulary.update(value[j:j+2] for j in range(len(value)-1))
    require(len(vocabulary) >= 2, "documents", "可索引内容过少")

    seen = set()
    for index, q in enumerate(data["queries"]):
        loc = f"queries[{index}]"
        fields(q, "query group expected", loc)
        query = text(q["query"], loc + ".query", 300)
        group = q["group"]
        if group != "":
            text(group, loc + ".group", 90)
            require(group in groups.values(), loc, "引用了不存在的分组")
        signature = (group, key(query))
        require(signature not in seen, loc, "同组问题重复或标注冲突")
        seen.add(signature)
        expected = q["expected"]
        require(isinstance(expected, list), loc + ".expected", "必须是文档编号数组")
        for ref in expected:
            identifier(ref, loc + ".expected")
            require(ref in ids and (not group or ids[ref] == group), loc, "引用不存在或超出分组")
        require(len(set(expected)) == len(expected), loc, "引用重复")
    require({bool(q["expected"]) for q in data["queries"]} == {False, True},
            "queries", "需同时包含有依据和无依据的问题")

    seen.clear()
    for index, pair in enumerate(data["pairs"]):
        loc = f"pairs[{index}]"
        fields(pair, "a b duplicate", loc)
        left, right = sorted(key(text(pair[f], loc + "." + f, 3000)) for f in ("a", "b"))
        require(type(pair["duplicate"]) is bool, loc, "duplicate 只能是 true 或 false")
        require(left != right or pair["duplicate"], loc, "相同文本不能标成不同")
        require((left, right) not in seen, loc, "查重对重复或标注冲突")
        seen.add((left, right))
    require({p["duplicate"] for p in data["pairs"]} == {False, True},
            "pairs", "需同时包含重复和不同的文本对")


def destination(name):
    require(FILENAME.fullmatch(name), "副本名", "只能用字母、数字、横线或下划线，最长 64 字符")
    require(not PRIVATE.search(name), "副本名", "请使用无身份信息的代号")
    require(not PACKS.is_symlink(), "输出目录", "不能是符号链接")
    return PACKS / name


def manifest(project, data, payload):
    return dict(format_version=1, project=project, authorization_confirmed=True,
                counts={k: len(v) for k, v in data.items()}, sha256=sha256(payload).hexdigest())


def create(project, source, name, *, authorized):
    require(project in PROJECTS, "项目", "未支持该类型")
    require(authorized is True, "授权", "请先确认资料已获授权且已脱敏")
    out = destination(name)
    require(source.is_file() and not source.is_symlink(), "输入", "请使用普通文件")
    payload = source.read_bytes()
    data = parse(payload)
    validate(data)
    meta = manifest(project, data, payload)
    PACKS.mkdir(mode=0o700, exist_ok=True)
    try:
        out.mkdir(mode=0o700)
    except FileExistsError:
        raise Invalid("已有同名副本，未覆盖") from None
    # Only a pack with a matching manifest can be reopened for evaluation.
    (out / "data").mkdir(mode=0o700)
    with (out / "data" / f"{project}.json").open("xb") as f:
        f.write(payload)
    with (out / "manifest.json").open("x", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
        f.write("\n")
    return meta


def verify(name):
    out = destination(name)
    require(not any(p.is_symlink() for p in [out, out / "manifest.json", out / "data"]),
            "副本", "不能读取符号链接")
    meta = parse((out / "manifest.json").read_bytes())
    require(isinstance(meta, dict) and meta.get("project") in PROJECTS, "副本", "清单项目无效")
    project = meta["project"]
    path = out / "data" / f"{project}.json"
    require(path.is_file() and not path.is_symlink(), "副本", "缺少普通数据文件")
    payload = path.read_bytes()
    data = parse(payload)
    validate(data)
    require(meta == manifest(project, data, payload), "副本", "清单与文件不符")
    return project, data


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("project", choices=PROJECTS)
    p.add_argument("source", type=Path)
    p.add_argument("--name", required=True)
    p.add_argument("--authorized", action="store_true", help="确认具备使用权限且已脱敏")
    args = p.parse_args()
    try:
        print(json.dumps(create(args.project, args.source, args.name, authorized=args.authorized)))
    except Invalid as error:
        sys.exit(str(error))
    except OSError:
        sys.exit("文件读取或写入失败，请检查权限和可用空间。")


if __name__ == "__main__":
    main()
