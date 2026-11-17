#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 信号工.docx、2024年铁路信号工新职题库、政治理论题库.xlsx 生成刷题程序题库。

用法：
    python tools/import_bank.py
    python tools/import_bank.py --base "C:\\path\\to\\folder"

默认读取本程序上一级目录里的三个源文件。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import unicodedata
import zipfile
from collections import Counter, OrderedDict
from datetime import datetime
from xml.etree import ElementTree as ET

from docx import Document
from openpyxl import load_workbook

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_BASE = os.path.dirname(ROOT)

BANKS = [
    {"id": "signal", "name": "信号工", "priority": 0, "file": "信号工.docx", "kind": "docx"},
    {"id": "jieye", "name": "新职题库", "priority": 1, "file": "【】2024年铁路信号工新职题库（250915） -4.xlsx", "kind": "xlsx"},
    {"id": "zhengzhi", "name": "政治理论", "priority": 2, "file": "2026年职工政治理论和思想教育题库.xlsx", "kind": "xlsx"},
]

TYPE_NAMES = OrderedDict([
    ("single", "单选题"),
    ("multi", "多选题"),
    ("judge", "判断题"),
    ("fill", "填空题"),
    ("short", "大题"),
])

EXCEL_TYPE_MAP = {
    "单选题": "single",
    "多选题": "multi",
    "判断题": "judge",
    "填空题": "fill",
    "简答题": "short",
    "综合题": "short",
}

NUM_RE = re.compile(r"^\s*(\d+)\s*[.、．]\s*(.*)$")
OPT_RE = re.compile(r"^\s*([A-H])\s*[.、．]\s*(.*)$")
ANS_RE = re.compile(r"^\s*(?:答案|正确答案|参考答案)\s*[:：]\s*(.*)$")
BLANK_RE = re.compile(r"<--NRC-->|[（(]\s*[)）]")

warnings = []
excluded = []


def clean_display(text):
    """只做空白整理，保留中文全角符号。"""
    text = str(text or "")
    text = text.replace("\u00a0", " ").replace("\u3000", " ")
    text = re.sub(r"[ \t\r\n]+", " ", text)
    return text.strip()


def clean_cell(text):
    """Excel 单元格整理：保留换行，供大题参考答案使用。"""
    text = str(text or "")
    text = text.replace("\u00a0", " ").replace("\u3000", " ")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def normalize_key(text):
    """用于去重的题干归一化。"""
    text = unicodedata.normalize("NFKC", str(text or ""))
    text = text.replace("<--NRC-->", "()")
    text = re.sub(r"\s+", "", text)
    text = (text.replace("（", "(").replace("）", ")")
                .replace("，", ",").replace("。", ".").replace("；", ";")
                .replace("：", ":").replace("、", ","))
    text = re.sub(r"[（(]\s*[)）]", "()", text)
    text = re.sub(r"[.、．]?\(\s*\)", "()", text)
    return text.lower()


def stable_id(qtype, stem):
    key = "%s|%s" % (qtype, normalize_key(stem))
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]


def answer_signature(q):
    return json.dumps(q.get("answerParts") or q.get("answer"), ensure_ascii=False, sort_keys=True)


def parse_docx(path):
    """解析 Word 中的 题号/选项/答案 结构。"""
    doc = Document(path)
    paragraphs = [clean_display(p.text) for p in doc.paragraphs if clean_display(p.text)]
    blocks = []
    current = None

    for text in paragraphs:
        m = ANS_RE.match(text)
        if m:
            if current is not None:
                current["answer"] = clean_display(m.group(1))
                blocks.append(current)
                current = None
            else:
                warnings.append("Word：发现没有题干的答案行：%s" % text[:60])
            continue

        m = OPT_RE.match(text)
        if m:
            if current is None:
                warnings.append("Word：发现没有题干的选项行：%s" % text[:60])
            else:
                current["options"].append({"key": m.group(1), "text": clean_display(m.group(2))})
            continue

        m = NUM_RE.match(text)
        if m:
            if current is not None:
                blocks.append(current)
            current = {
                "number": m.group(1),
                "stem": clean_display(m.group(2)),
                "options": [],
                "answer": "",
            }
            continue

        # 题干或选项的续行
        if current is None:
            warnings.append("Word：忽略无法归属的行：%s" % text[:60])
        elif not current["options"]:
            current["stem"] = (current["stem"] + " " + text).strip()
        else:
            current["options"][-1]["text"] = (current["options"][-1]["text"] + " " + text).strip()

    if current is not None:
        blocks.append(current)

    questions = []
    for block in blocks:
        stem = clean_display(block["stem"])
        options = [o for o in block["options"] if o["text"]]
        answer = clean_display(block["answer"]).upper().replace("：", "").replace(":", "").strip()

        # 判断题：Word 里用“正确/错误”两个选项
        if len(options) == 2 and [o["text"] for o in options] == ["正确", "错误"]:
            qtype = "judge"
            ans = {"A": "Y", "B": "N"}.get(answer, "")
            if not ans:
                warnings.append("Word 判断题答案异常：%s => %r" % (stem[:50], block["answer"]))
                continue
            questions.append({
                "type": qtype, "stem": stem, "options": [], "answer": ans,
                "source": {"file": "信号工.docx", "sheet": "", "row": block["number"], "number": block["number"]},
            })
            continue

        # 单选题：正常 4 个选项；个别题多出 E—H 的脏选项，只保留 A—D
        if len(options) > 4:
            warnings.append("Word：题 %s 有 %d 个选项，截取 A—D" % (block["number"], len(options)))
            options = options[:4]
        if len(options) < 2:
            warnings.append("Word：题 %s 选项不足，已跳过：%s" % (block["number"], stem[:50]))
            continue
        letters = [o["key"] for o in options]
        if answer not in letters:
            warnings.append("Word：题 %s 答案 %r 不在选项中，已跳过" % (block["number"], answer))
            continue
        questions.append({
            "type": "single", "stem": stem, "options": options, "answer": answer,
            "source": {"file": "信号工.docx", "sheet": "", "row": block["number"], "number": block["number"]},
        })
    return questions


def find_header(rows):
    for idx, row in enumerate(rows[:8]):
        vals = [clean_display(v) for v in row[:2]]
        if vals and vals[0] == "序号" and len(vals) > 1 and vals[1] == "试题类型":
            return idx
    return None


def read_xlsx_rows(path):
    wb = load_workbook(path, data_only=True, read_only=True)
    try:
        ws = wb.worksheets[0]
        return ws.title, [list(r) for r in ws.iter_rows(values_only=True)]
    finally:
        wb.close()


def build_header_map(rows, header):
    mapping = {}
    for index, value in enumerate(rows[header]):
        key = clean_display(value)
        if key and key not in mapping:
            mapping[key] = index
    return mapping


def parse_excel(path, filename, bank_id):
    sheet_name, rows = read_xlsx_rows(path)
    header = find_header(rows)
    if header is None:
        raise RuntimeError("找不到表头：%s" % filename)
    hmap = build_header_map(rows, header)

    def hcol(*names, default=None):
        for name in names:
            if name in hmap:
                return hmap[name]
        return default

    number_col = hcol("序号", default=0)
    type_col = hcol("试题类型", default=1)
    stem_col = hcol("试题内容", default=2)
    answer_col = hcol("标准答案", default=11)
    ref_col = hcol("出处条文")
    expl_col = hcol("试题解析")

    option_cols = []
    for key in "ABCDEFGH":
        col = hcol("供选项" + key, "选项" + key)
        if col is not None:
            option_cols.append((key, col))

    questions = []
    skipped_types = Counter()
    for idx, row in enumerate(rows[header + 1:], start=header + 2):
        cells = [clean_cell(v) for v in row]

        def cell_at(col):
            return cells[col] if col is not None and 0 <= col < len(cells) else ""

        number = cell_at(number_col)
        stem = cell_at(stem_col)
        if not number or not stem:
            continue
        raw_type = cell_at(type_col)
        qtype = EXCEL_TYPE_MAP.get(raw_type)
        if qtype is None:
            skipped_types[raw_type or "(空)"] += 1
            excluded.append({
                "file": filename, "row": idx, "number": number,
                "type": raw_type, "stem": stem[:80],
            })
            continue

        if qtype == "short":
            stem = re.sub(r"^\s*\[(?:简答|综合)题\]\s*", "", stem)

        options = []
        if qtype in ("single", "multi"):
            for key, col in option_cols:
                text = cell_at(col)
                if text:
                    options.append({"key": key, "text": text})
            # 个别题目最后一个选项为空，去掉尾部空选项
            if qtype == "single" and len(options) < 2:
                warnings.append("%s 第 %s 行选项不足，已跳过：%s" % (filename, idx, stem[:50]))
                continue

        standard = cell_at(answer_col)
        if qtype == "short":
            # 大题的参考答案以“标准答案”列优先；没有时取选项列最长的一段
            candidates = [standard] + [o["text"] for o in options]
            candidates = [c for c in candidates if c]
            answer = max(candidates, key=len) if candidates else ""
        else:
            answer = standard
        answer = clean_cell(answer)

        source_ref = clean_cell(cell_at(ref_col))
        source_explanation = clean_cell(cell_at(expl_col))

        q = {
            "type": qtype,
            "stem": stem,
            "options": options,
            "answer": answer,
            "source": {"file": filename, "sheet": sheet_name, "row": str(idx), "number": number},
        }
        if source_ref:
            q["sourceRef"] = source_ref
        if source_explanation:
            q["sourceExplanation"] = source_explanation

        if qtype == "judge":
            ans = answer.upper()
            if ans not in ("Y", "N", "正确", "错误", "对", "错"):
                warnings.append("%s 判断题答案异常：%s => %r" % (filename, stem[:50], answer))
                continue
            q["answer"] = "Y" if ans in ("Y", "正确", "对") else "N"
            q["options"] = []
        elif qtype == "single":
            ans = answer.upper()
            if ans not in [o["key"] for o in options]:
                warnings.append("%s 单选题答案 %r 不在选项中：%s" % (filename, answer, stem[:50]))
                continue
            q["answer"] = ans
        elif qtype == "multi":
            ans = "".join(sorted(re.findall(r"[A-D]", answer.upper())))
            option_keys = [o["key"] for o in options]
            if not ans or any(ch not in option_keys for ch in ans):
                warnings.append("%s 多选题答案异常：%s => %r" % (filename, stem[:50], answer))
                continue
            q["answer"] = ans
        elif qtype == "fill":
            q["answer"] = answer
            if not answer:
                warnings.append("%s 填空题答案为空，已跳过：%s" % (filename, stem[:50]))
                continue
        elif qtype == "short":
            q["options"] = []
            q["answer"] = answer
            if not answer:
                warnings.append("%s 大题参考答案为空，已跳过：%s" % (filename, stem[:50]))
                continue

        questions.append(q)

    if skipped_types:
        warnings.append("%s：跳过未识别题型 %s" % (filename, dict(skipped_types)))
    return questions


def split_fill(stem, answer):
    """把填空题拆成 text/blank 段，并按空拆分答案。"""
    original = stem
    # （ <--NRC--> ）这种包在括号里的占位，先去括号
    stem = re.sub(r"[（(]\s*<--NRC-->\s*[)）]", "<--NRC-->", stem)
    n_nrc = len(re.findall(r"<--NRC-->", original))
    # 统一占位写法
    stem = stem.replace("<--NRC-->", "（ ）")
    segments = []
    cursor = 0
    part = 0
    for m in re.finditer(r"（\s*）", stem):
        if m.start() > cursor:
            segments.append({"kind": "text", "text": stem[cursor:m.start()]})
        segments.append({"kind": "blank", "part": part})
        part += 1
        cursor = m.end()
    if cursor < len(stem):
        segments.append({"kind": "text", "text": stem[cursor:]})
    if part == 0:
        segments.append({"kind": "text", "text": stem})
        segments.append({"kind": "blank", "part": 0})
        part = 1

    raw = answer.strip()
    if n_nrc:
        parts = [p.strip() for p in re.split(r"[|｜]", raw) if p.strip()]
    else:
        parts = [p.strip() for p in re.split(r"[;；]", raw) if p.strip()]
    if not parts:
        parts = [raw]
    if len(parts) != part:
        warnings.append("填空题空数与答案项数不一致：%d 空 / %d 项；题干：%s；答案：%r" % (part, len(parts), original[:60], answer))
        # 保底：只保留一个空，避免出现无答案的输入框
        if len(parts) == 1:
            segments = [{"kind": "text", "text": re.sub(r"[（(]\s*[)）]", "（ ）", original)}]
            segments.append({"kind": "blank", "part": 0})
            part = 1
    return segments, parts, part


def build_question(raw, bank):
    qtype = raw["type"]
    stem = clean_display(raw["stem"])
    q = {
        "id": "",
        "bankId": bank["id"],
        "bank": bank["name"],
        "type": qtype,
        "stem": stem,
        "source": raw["source"],
    }
    if qtype in ("single", "multi"):
        q["options"] = raw["options"]
        q["answer"] = raw["answer"]
    elif qtype == "judge":
        q["options"] = []
        q["answer"] = raw["answer"]
    elif qtype == "fill":
        segments, parts, blank_count = split_fill(stem, raw["answer"])
        q["segments"] = segments
        q["answerParts"] = parts
        q["blankCount"] = blank_count
        # 展示用题干：把空位留成（ ）
        q["stem"] = re.sub(r"[（(]\s*[)）]", "（ ）", segments_to_plain(segments))
    elif qtype == "short":
        q["options"] = []
        q["answer"] = raw["answer"]
        q["images"] = []
    if raw.get("sourceRef"):
        q["sourceRef"] = raw["sourceRef"]
    if raw.get("sourceExplanation"):
        q["sourceExplanation"] = raw["sourceExplanation"]
    q["id"] = stable_id(qtype, q["stem"] if qtype != "fill" else raw["stem"])
    return q


def segments_to_plain(segments):
    out = []
    for seg in segments:
        if seg["kind"] == "text":
            out.append(seg["text"])
        else:
            out.append("（ ）")
    return "".join(out)


def dedupe_and_finalize(questions):
    kept = []
    index = {}
    duplicate_groups = []
    answer_conflicts = []

    for q in questions:
        key = (q["bankId"], q["type"], normalize_key(q["stem"] if q["type"] != "fill" else q["stem"]))
        if key not in index:
            q["sources"] = [q["source"]]
            index[key] = q
            kept.append(q)
            continue

        existing = index[key]
        existing["sources"].append(q["source"])
        duplicate_groups.append({
            "type": q["type"],
            "stem": q["stem"],
            "keptFrom": existing["bank"],
            "droppedFrom": q["bank"],
            "keptAnswer": answer_signature(existing),
            "droppedAnswer": answer_signature(q),
        })
        if answer_signature(existing) != answer_signature(q):
            existing["answerConflict"] = True
            answer_conflicts.append({
                "type": q["type"],
                "stem": q["stem"],
                "keptFrom": existing["bank"],
                "keptAnswer": answer_signature(existing),
                "droppedFrom": q["bank"],
                "droppedAnswer": answer_signature(q),
            })
    return kept, duplicate_groups, answer_conflicts


def validate(questions):
    problems = []
    seen_ids = set()
    seen_keys = set()
    for q in questions:
        qid = q["id"]
        if qid in seen_ids:
            problems.append("重复 ID：%s" % qid)
        seen_ids.add(qid)
        key = (q["bankId"], q["type"], normalize_key(q["stem"]))
        if key in seen_keys:
            problems.append("重复题干：%s" % q["stem"][:60])
        seen_keys.add(key)

        if q["type"] == "single":
            if q["answer"] not in [o["key"] for o in q.get("options", [])]:
                problems.append("单选答案不在选项：%s" % q["stem"][:50])
            if len(q.get("options", [])) < 2:
                problems.append("单选项不足：%s" % q["stem"][:50])
        elif q["type"] == "multi":
            keys = [o["key"] for o in q.get("options", [])]
            if not q["answer"] or any(ch not in keys for ch in q["answer"]):
                problems.append("多选答案非法：%s" % q["stem"][:50])
        elif q["type"] == "judge":
            if q["answer"] not in ("Y", "N"):
                problems.append("判断答案非法：%s" % q["stem"][:50])
        elif q["type"] == "fill":
            if not q.get("answerParts"):
                problems.append("填空无答案：%s" % q["stem"][:50])
            blanks = sum(1 for s in q.get("segments", []) if s["kind"] == "blank")
            if blanks != len(q.get("answerParts", [])):
                problems.append("填空空数不一致：%s" % q["stem"][:50])
        elif q["type"] == "short":
            if not q.get("answer"):
                problems.append("大题无参考答案：%s" % q["stem"][:50])
            if q.get("options"):
                problems.append("大题不应有选项：%s" % q["stem"][:50])
    return problems


def write_outputs(questions, report):
    data_dir = os.path.join(ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    bank = {
        "version": 2,
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "title": "铁路信号 · 政治理论刷题",
        "total": len(questions),
        "banks": [
            {"id": b["id"], "name": b["name"], "count": sum(1 for q in questions if q["bankId"] == b["id"])}
            for b in BANKS
        ],
        "typeNames": dict(TYPE_NAMES),
        "counts": report["counts"],
        "questions": questions,
    }
    with open(os.path.join(data_dir, "questions.json"), "w", encoding="utf-8") as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)
    with open(os.path.join(data_dir, "questions.js"), "w", encoding="utf-8") as f:
        f.write("/* 由 tools/import_bank.py 自动生成，请勿手动修改 */\n")
        f.write("window.QUIZ_BANK = ")
        json.dump(bank, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    with open(os.path.join(data_dir, "import-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    return bank


XS_NS = {
    "xdr": "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def extract_question_images(xlsx_path, q, image_dir):
    """从新职题库 Excel 的 drawing 锚点提取大题配图。"""
    if q.get("type") != "short":
        return []
    source = q.get("source") or {}
    if source.get("file") != "【】2024年铁路信号工新职题库（250915） -4.xlsx":
        return []
    try:
        row0 = int(source.get("row")) - 1
    except (TypeError, ValueError):
        return []

    try:
        z = zipfile.ZipFile(xlsx_path)
    except Exception as e:
        warnings.append("无法读取图片：%s" % e)
        return []

    try:
        names = set(z.namelist())
        drawing_path = "xl/drawings/drawing1.xml"
        rels_path = "xl/drawings/_rels/drawing1.xml.rels"
        if drawing_path not in names:
            return []
        rels = {}
        if rels_path in names:
            rels_root = ET.fromstring(z.read(rels_path))
            for rel in rels_root:
                rels[rel.attrib.get("Id")] = rel.attrib.get("Target", "")
        root = ET.fromstring(z.read(drawing_path))
        found = []
        for anchor in root.findall("xdr:twoCellAnchor", XS_NS):
            from_el = anchor.find("xdr:from", XS_NS)
            if from_el is None:
                continue
            row_el = from_el.find("xdr:row", XS_NS)
            if row_el is None or int(row_el.text) != row0:
                continue
            blip = anchor.find(".//a:blip", XS_NS)
            if blip is None:
                continue
            rid = blip.attrib.get("{%s}embed" % XS_NS["r"])
            target = rels.get(rid, "")
            if not target:
                continue
            media_path = os.path.normpath(os.path.join("xl/drawings", target)).replace("\\", "/")
            if media_path.startswith("../"):
                media_path = media_path[3:]
            if media_path not in names:
                continue
            ext = os.path.splitext(media_path)[1].lower() or ".png"
            found.append((media_path, ext))

        images = []
        for index, (media_path, ext) in enumerate(found, start=1):
            filename = "%s-%d%s" % (q["id"], index, ext)
            with open(os.path.join(image_dir, filename), "wb") as f:
                f.write(z.read(media_path))
            images.append("data/images/" + filename)
        return images
    finally:
        z.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default=DEFAULT_BASE, help="三个源文件所在目录")
    args = parser.parse_args()

    all_raw = []
    source_stats = []
    seen_files = []

    for bank in BANKS:
        path = os.path.join(args.base, bank["file"])
        if not os.path.exists(path):
            raise SystemExit("找不到源文件：%s" % path)
        seen_files.append(path)
        before = len(all_raw)
        if bank["kind"] == "docx":
            raw = parse_docx(path)
        else:
            raw = parse_excel(path, bank["file"], bank["id"])
        for item in raw:
            item["_bank"] = bank
            all_raw.append(item)
        source_stats.append({
            "bank": bank["name"],
            "file": bank["file"],
            "parsed": len(raw),
            "total": len(all_raw) - before,
        })

    questions = [build_question(item, item["_bank"]) for item in all_raw]
    # 去掉内部字段
    for q in questions:
        q.pop("_bank", None)

    kept, duplicate_groups, answer_conflicts = dedupe_and_finalize(questions)

    # 新职题库与信号工题库重复的题不再丢弃：在新职题库里保留一份，
    # 用独立 ID 并记录 duplicateOf，解析可沿用信号工同题解析。
    signal_by_key = {}
    for q in kept:
        if q["bankId"] == "signal":
            signal_by_key[(q["type"], normalize_key(q["stem"]))] = q
    cross_duplicates = []
    cross_answer_conflicts = []
    for q in kept:
        if q["bankId"] != "jieye":
            continue
        same = signal_by_key.get((q["type"], normalize_key(q["stem"])))
        if not same:
            continue
        q["duplicateOf"] = same["id"]
        q["id"] = stable_id("dup-" + q["type"], q["stem"])
        cross_duplicates.append({
            "type": q["type"],
            "stem": q["stem"],
            "keptFrom": same["bank"],
            "keptId": same["id"],
            "addedTo": q["bank"],
            "addedId": q["id"],
            "answer": answer_signature(q),
        })
        if answer_signature(same) != answer_signature(q):
            q["answerConflict"] = True
            cross_answer_conflicts.append({
                "type": q["type"],
                "stem": q["stem"],
                "keptFrom": same["bank"],
                "keptAnswer": answer_signature(same),
                "addedTo": q["bank"],
                "addedAnswer": answer_signature(q),
            })

    # 保底：同一题干在不同题型下不去重，但同一 ID 冲突时追加后缀
    used = set()
    for q in kept:
        base = q["id"]
        n = 1
        while q["id"] in used:
            q["id"] = "%s-%d" % (base, n)
            n += 1
        used.add(q["id"])

    # 提取新职题库中综合题的配图
    image_dir = os.path.join(ROOT, "data", "images")
    os.makedirs(image_dir, exist_ok=True)
    if os.path.isdir(image_dir):
        for name in os.listdir(image_dir):
            path = os.path.join(image_dir, name)
            if os.path.isfile(path):
                try:
                    os.remove(path)
                except OSError:
                    pass
    xlsx_path = os.path.join(args.base, "【】2024年铁路信号工新职题库（250915） -4.xlsx")
    image_count = 0
    for q in kept:
        if q["type"] == "short":
            q["images"] = extract_question_images(xlsx_path, q, image_dir)
            image_count += len(q["images"])

    problems = validate(kept)
    counts = OrderedDict()
    for q in kept:
        counts.setdefault(q["bank"], OrderedDict())
        counts[q["bank"]][q["type"]] = counts[q["bank"]].get(q["type"], 0) + 1

    by_type = Counter(q["type"] for q in kept)
    report = {
        "version": 2,
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "base": os.path.abspath(args.base),
        "files": seen_files,
        "sourceStats": source_stats,
        "totalRaw": len(all_raw) + len(excluded),
        "totalUsable": len(all_raw),
        "totalAfterDedup": len(kept),
        "droppedDuplicates": len(questions) - len(kept),
        "excludedSubjective": len(excluded),
        "excludedExamples": excluded[:20],
        "imageCount": image_count,
        "counts": counts,
        "typeCounts": {TYPE_NAMES[k]: by_type.get(k, 0) for k in TYPE_NAMES},
        "duplicateGroups": duplicate_groups,
        "answerConflicts": answer_conflicts,
        "retainedCrossBankDuplicates": len(cross_duplicates),
        "crossDuplicateGroups": cross_duplicates,
        "crossAnswerConflicts": cross_answer_conflicts,
        "warnings": warnings,
        "validationProblems": problems,
    }

    bank = write_outputs(kept, report)

    print("题库生成完成：%d 题" % len(kept))
    for b in bank["banks"]:
        print("  %s：%d" % (b["name"], b["count"]))
    print("题型：")
    for name, n in report["typeCounts"].items():
        print("  %s：%d" % (name, n))
    print("原始 %d，同库去重 %d，保留跨库重复 %d，大题配图 %d 张" % (
        report["totalRaw"], len(duplicate_groups), len(cross_duplicates), image_count))
    print("答案冲突：%d" % (len(answer_conflicts) + len(cross_answer_conflicts)))
    for c in answer_conflicts:
        print("  ! %s | 保留 %s=%s / 丢弃 %s=%s" % (
            c["stem"][:50], c["keptFrom"], c["keptAnswer"], c["droppedFrom"], c["droppedAnswer"]))
    if problems:
        print("校验问题 %d：" % len(problems))
        for p in problems[:30]:
            print("  -", p)
        raise SystemExit(1)
    print("校验通过。")


if __name__ == "__main__":
    main()
