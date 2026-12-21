"""Score a validated pack in memory using the installed FieldKit retrieval stack."""
import argparse
import json
from pathlib import Path
import sys

from import_data import Invalid, verify

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from retrieval.engine import Document, Index, compare


def evaluate(data):
    index = Index([Document.model_validate(row) for row in data["documents"]])
    totals = dict(correct_first=0, incorrect_first=0, held_with_answer=0,
                  held_without_answer=0, accepted_without_answer=0,
                  duplicate_detected=0, duplicate_missed=0,
                  different_flagged=0, different_excluded=0)
    for q in data["queries"]:
        answer = index.search(q["query"], q["group"], k=3)
        if not q["expected"]:
            name = "held_without_answer" if answer.low_confidence else "accepted_without_answer"
        elif answer.low_confidence:
            name = "held_with_answer"
        else:
            name = "correct_first" if answer.hits[0]["id"] in q["expected"] else "incorrect_first"
        totals[name] += 1
    for pair in data["pairs"]:
        same = compare(pair["a"], pair["b"])["duplicate"]
        if pair["duplicate"]:
            name = "duplicate_detected" if same else "duplicate_missed"
        else:
            name = "different_flagged" if same else "different_excluded"
        totals[name] += 1
    return totals


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name")
    try:
        project, dataset = verify(parser.parse_args().name)
        print(json.dumps({"project": project, **evaluate(dataset)}, indent=2))
    except Invalid as error:
        sys.exit(str(error))
    except OSError:
        sys.exit("无法读取副本，请检查目录和清单")
