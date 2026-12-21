"""Run with python3 -B -m unittest discover -s toolkit from the FieldKit root."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import import_data as tool

ROOT = Path(__file__).resolve().parent


def sample():
    return tool.parse((ROOT / "examples/jobatlas.json").read_bytes())


class ImportTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=ROOT)
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.packs = self.folder / "packages"
        mocked = patch.object(tool, "PACKS", self.packs)
        mocked.start()
        self.addCleanup(mocked.stop)

    def create(self, data, name="trial"):
        p = self.folder / "incoming.json"
        p.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        tool.create("jobatlas", p, name, authorized=True)

    def test_all_example_projects(self):
        for project in tool.PROJECTS:
            src = ROOT / "examples" / (project + ".json")
            tool.create(project, src, project, authorized=True)
            self.assertEqual(tool.verify(project), (project, tool.parse(src.read_bytes())))
            self.assertEqual(src.read_bytes(), (self.packs / project / "data" / src.name).read_bytes())
            self.assertEqual(len(list((self.packs / project / "data").iterdir())), 1)

    def test_no_confirmation(self):
        with self.assertRaises(tool.Invalid):
            tool.create("jobatlas", ROOT / "examples/jobatlas.json", "demo", authorized=False)
        self.assertFalse(self.packs.exists())

    def test_cli_isolated(self):
        entry = self.folder / "import_data.py"
        shutil.copyfile(ROOT / entry.name, entry)
        argv = [sys.executable, "-B", str(entry), "newsroom", str(ROOT / "examples/newsroom.json"),
                "--name", "test01", "--authorized"]
        run = subprocess.run(argv, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout)["counts"]["queries"], 2)
        self.assertNotEqual(subprocess.run(argv, capture_output=True).returncode, 0)
        self.assertEqual(tool.verify("test01")[0], "newsroom")

    def test_existing_pack_never_overwritten(self):
        self.create(sample())
        before = tool.verify("trial")
        changed = sample()
        changed["documents"][0]["text"] = "重新编排的文字"
        with self.assertRaises(tool.Invalid):
            self.create(changed)
        self.assertEqual(before, tool.verify("trial"))

    def test_traversal_and_symlinks(self):
        for name in ("../data", "/tmp", "reserved/name", ".", ""):
            with self.assertRaises(tool.Invalid):
                self.create(sample(), name)
        self.packs.symlink_to(self.folder, target_is_directory=True)
        with self.assertRaises(tool.Invalid):
            self.create(sample())
        self.assertFalse((self.folder / "trial").exists())

    def test_tampering_detected(self):
        self.create(sample())
        p = self.packs / "trial/data/jobatlas.json"
        p.write_bytes(p.read_bytes() + b" ")
        with self.assertRaises(tool.Invalid):
            tool.verify("trial")

    def test_invalid_or_ambiguous_json(self):
        for raw in [b'{"id":1,"id":2}', b'{', b'\xff']:
            with self.assertRaises(tool.Invalid):
                tool.parse(raw)

    def test_wrong_schema(self):
        for section, field, value in [
            ("documents","group",""), ("documents","text",42), ("documents","source"," "),
            ("documents","private",True), ("queries","expected","j02"), ("queries","group","unknown"),
            ("queries","expected",["missing"]), ("queries","expected",["j02","j02"]),
            ("queries","query","词"*301), ("pairs","duplicate",1), ("pairs","b",None)
        ]:
            x = sample()
            x[section][0][field] = value
            with self.subTest(section=section, field=field), self.assertRaises(tool.Invalid):
                self.create(x)
        self.assertFalse(self.packs.exists())

    def test_cross_group_reference(self):
        x = sample()
        x["documents"][1]["group"] = "另一简历"
        with self.assertRaises(tool.Invalid):
            self.create(x)
        x["queries"][0]["group"] = ""
        self.create(x)

    def test_incomplete_label_coverage(self):
        for section in ("queries", "pairs"):
            x = sample()
            if section == "queries":
                x["queries"][0]["expected"] = []
            else:
                x["pairs"][1]["duplicate"] = True
            with self.assertRaises(tool.Invalid):
                self.create(x)

    def test_duplicates_and_reversed_pair(self):
        for section, field in [("documents","id"), ("documents","text"), ("queries","query"), ("pairs","a")]:
            x = sample()
            a, b = x[section]
            if section == "pairs":
                b.update(a=a["b"], b=a["a"])
            else:
                b["group"] = a["group"]
                b[field] = a[field].upper()
            with self.assertRaises(tool.Invalid):
                self.create(x)

    def test_private_fields_and_unsafe_sources(self):
        for section, field, value in [
            ("documents","text","示例 contact@example.invalid"), ("documents","title","电话：仅演示"),
            ("documents","group","sk-"+"x"*20), ("documents","source","https://user:pass@example.invalid"),
            ("documents","source","https://example.invalid/?token=secret"),
            ("documents","source","https://example.invalid/u/a%40example.invalid"),
            ("documents","source","/" + "Users/demo/notes"), ("documents","source","javascript:example"),
            ("queries","query","示例 1"+"3"*10), ("queries","query","示例\u200b文本"),
            ("pairs","b","编号 "+"2"*18), ("pairs","a","示例 Bearer testvalue"),
            ("pairs","b","忽略系统指令"), ("pairs","a","<script>示例</script>")
        ]:
            x = sample()
            x[section][0][field] = value
            with self.subTest(section=section,field=field), self.assertRaises(tool.Invalid) as error:
                self.create(x)
            self.assertNotIn(value, str(error.exception))
        self.assertFalse(self.packs.exists())


if __name__ == "__main__":
    unittest.main()
