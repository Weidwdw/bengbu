#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""题库与 AI 解析完整性校验。"""

import json
import os
import re
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")

TYPE_NAMES = {"single": "单选题", "multi": "多选题", "judge": "判断题", "fill": "填空题", "short": "大题"}


def main():
    with open(os.path.join(DATA, "questions.json"), encoding="utf-8") as f:
        bank = json.load(f)
    with open(os.path.join(DATA, "explanations.json"), encoding="utf-8") as f:
        explanations = json.load(f).get("explanations", {})

    questions = bank["questions"]
    problems = []
    ids = set()
    keys = set()

    def norm(s):
        s = re.sub(r"\s+", "", s)
        s = (s.replace("（", "(").replace("）", ")").replace("，", ",")
               .replace("。", ".").replace("；", ";").replace("：", ":"))
        s = re.sub(r"[（(]\s*[)）]", "()", s)
        return s.replace("<--NRC-->", "()").lower()

    for q in questions:
        if q["id"] in ids:
            problems.append("重复 ID：%s" % q["id"])
        ids.add(q["id"])
        key = (q["bankId"], q["type"], norm(q["stem"]))
        if key in keys:
            problems.append("重复题干：%s" % q["stem"][:50])
        keys.add(key)
        if not q.get("stem"):
            problems.append("空题干：%s" % q["id"])
        if not explanations.get(q["id"]):
            problems.append("缺少解析：%s" % q["id"])
        elif len(explanations[q["id"]]) < 40:
            problems.append("解析过短：%s（%d 字）" % (q["id"], len(explanations[q["id"]])))

        if q["type"] in ("single", "multi"):
            keys_opt = [o["key"] for o in q.get("options", [])]
            if len(keys_opt) < 2:
                problems.append("选项不足：%s" % q["id"])
            if len(set(keys_opt)) != len(keys_opt):
                problems.append("选项重复：%s" % q["id"])
            for o in q.get("options", []):
                if not o.get("text"):
                    problems.append("空选项：%s" % q["id"])
            if q["type"] == "single" and q["answer"] not in keys_opt:
                problems.append("单选答案越界：%s" % q["id"])
            if q["type"] == "multi":
                if not q["answer"] or any(ch not in keys_opt for ch in q["answer"]):
                    problems.append("多选答案越界：%s" % q["id"])
        elif q["type"] == "judge":
            if q["answer"] not in ("Y", "N"):
                problems.append("判断答案非法：%s" % q["id"])
        elif q["type"] == "fill":
            blanks = sum(1 for s in q.get("segments", []) if s["kind"] == "blank")
            if not q.get("answerParts"):
                problems.append("填空无答案：%s" % q["id"])
            if blanks != len(q.get("answerParts", [])):
                problems.append("空数不一致：%s" % q["id"])
        elif q["type"] == "short":
            if not q.get("answer"):
                problems.append("大题无参考答案：%s" % q["id"])
            if q.get("options"):
                problems.append("大题不应有选项：%s" % q["id"])
            for img in q.get("images", []):
                if not os.path.exists(os.path.join(ROOT, img)):
                    problems.append("大题配图缺失：%s (%s)" % (q["id"], img))

    counts = Counter(q["type"] for q in questions)
    print("题库：%d 题" % len(questions))
    for t in ("single", "multi", "judge", "fill", "short"):
        print("  %s：%d" % (TYPE_NAMES[t], counts[t]))
    for b in bank["banks"]:
        print("  %s：%d" % (b["name"], b["count"]))
    print("解析：%d / %d 条，平均 %d 字" % (
        sum(1 for q in questions if explanations.get(q["id"])),
        len(questions),
        sum(len(explanations.get(q["id"], "")) for q in questions) // max(1, len(questions)),
    ))

    if problems:
        print("问题：%d" % len(problems))
        for p in problems[:40]:
            print("  - " + p)
        sys.exit(1)
    print("校验通过。")


if __name__ == "__main__":
    main()
