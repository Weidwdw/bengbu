#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把题库切成 AI 解析生成批次。"""

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BATCH_SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 50
OUT_DIR = os.path.join(ROOT, "explanations_input")

with open(os.path.join(ROOT, "data", "questions.json"), encoding="utf-8") as f:
    bank = json.load(f)

os.makedirs(OUT_DIR, exist_ok=True)
for name in os.listdir(OUT_DIR):
    if name.endswith(".json"):
        os.remove(os.path.join(OUT_DIR, name))

type_names = {"single": "单选题", "multi": "多选题", "judge": "判断题", "fill": "填空题", "short": "大题"}
bank_priority = {"jieye": 0, "zhengzhi": 1, "signal": 2}
questions = sorted(
    enumerate(bank["questions"]),
    key=lambda pair: (bank_priority.get(pair[1].get("bankId"), 9), pair[0]),
)
questions = [q for _, q in questions]
batches = []
for start in range(0, len(questions), BATCH_SIZE):
    chunk = questions[start:start + BATCH_SIZE]
    items = []
    for q in chunk:
        item = {
            "id": q["id"],
            "type": q["type"],
            "typeName": type_names[q["type"]],
            "bank": q["bank"],
            "stem": q["stem"],
            "answer": q["answer"] if q["type"] != "fill" else "；".join(q["answerParts"]),
            "options": [o["key"] + ". " + o["text"] for o in q.get("options", [])],
        }
        if q["type"] == "fill":
            item["answerParts"] = q["answerParts"]
        items.append(item)
    index = len(batches) + 1
    filename = "batch-%02d.json" % index
    with open(os.path.join(OUT_DIR, filename), "w", encoding="utf-8") as f:
        json.dump({"batch": index, "items": items}, f, ensure_ascii=False, indent=1)
    batches.append({"batch": index, "file": filename, "count": len(items), "firstId": items[0]["id"], "lastId": items[-1]["id"]})

with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump({"total": len(questions), "batchSize": BATCH_SIZE, "batches": batches}, f, ensure_ascii=False, indent=2)

print("created %d batches in %s" % (len(batches), OUT_DIR))
for b in batches:
    print("  %s: %d" % (b["file"], b["count"]))
