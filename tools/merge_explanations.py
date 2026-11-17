#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""合并 AI 解析批次，补齐缺失项，生成 data/explanations.js。"""

import json
import os
import re
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "explanations_output")
DATA_DIR = os.path.join(ROOT, "data")

TYPE_NAMES = {"single": "单选题", "multi": "多选题", "judge": "判断题", "fill": "填空题", "short": "大题"}


def load_existing():
    path = os.path.join(DATA_DIR, "explanations.json")
    if not os.path.exists(path):
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data.get("explanations", {}) if isinstance(data, dict) else {}
    except Exception:
        return {}


def load_questions():
    with open(os.path.join(DATA_DIR, "questions.json"), encoding="utf-8") as f:
        return json.load(f)


def load_outputs():
    merged = {}
    files = sorted(f for f in os.listdir(OUT_DIR) if f.endswith(".json")) if os.path.isdir(OUT_DIR) else []
    for name in files:
        path = os.path.join(OUT_DIR, name)
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        except Exception as e:
            print("跳过无效文件 %s：%s" % (name, e))
            continue
        if isinstance(data, dict):
            # 支持 {id: text}、{explanations: {id: text}}、{items:[{id,text}]}
            if "explanations" in data and isinstance(data["explanations"], dict):
                data = data["explanations"]
            elif "items" in data and isinstance(data["items"], list):
                data = {str(x.get("id")): x.get("text") or x.get("explanation") for x in data["items"] if isinstance(x, dict)}
            for qid, text in data.items():
                if isinstance(text, str) and text.strip():
                    merged[str(qid)] = text.strip()
    return merged, files


def option_text(q, key):
    for o in q.get("options", []):
        if o.get("key") == key:
            return o.get("text", "")
    return ""


def correct_text(q):
    if q["type"] == "single":
        return q["answer"] + ". " + option_text(q, q["answer"])
    if q["type"] == "multi":
        return "、".join(k + ". " + option_text(q, k) for k in q["answer"])
    if q["type"] == "judge":
        return "正确" if q["answer"] == "Y" else "错误"
    if q["type"] == "short":
        return q.get("answer", "")
    return "；".join(q.get("answerParts", []))


TOPIC_RULES = [
    (r"ZPW-?2000", "ZPW-2000A 无绝缘轨道电路", "重点把发送器、接收器、衰耗器、调谐区、主轨道/小轨道和载频对应起来记。"),
    (r"25\s*Hz|25HZ", "25Hz 相敏轨道电路", "重点记局部线圈与轨道线圈的相位关系、极性交叉和分路残压。"),
    (r"道岔|转辙机|ZD6|ZD9|S700K|ZYJ|ZY\(J\)", "道岔转辙设备", "常考转辙机型号、动作电流/摩擦电流、锁闭与表示、挤岔防护。"),
    (r"信号机|点灯|灯丝|灯泡", "信号机点灯电路", "常考点灯电路、灯丝报警、显示距离和灯光配列。"),
    (r"联锁|EI32|DS6|计算机联锁", "计算机联锁", "注意联锁机、操作表示机、采集/驱动板、通信接口的分工。"),
    (r"CTC|TDCS|调度集中", "CTC/TDCS", "注意中心与车站设备、自律机、网络通道和非常站控。"),
    (r"电源屏|UPS|电源", "信号电源", "注意两路电源、UPS、电源屏、接地与防雷。"),
    (r"电缆|绝缘|兆欧表|地线", "信号电缆与绝缘测试", "注意兆欧表 L/E/G 端接法、屏蔽层、放电和绝缘限值。"),
    (r"劳动安全|防护|天窗|驻站|下道|避车", "劳动安全", "注意天窗、驻站联络、现场防护、下道避车和停电验电。"),
    (r"党|政治|铁路|集团|现代化|社会主义", "政治理论", "注意原文表述和关键词搭配，如“根本制度”“首要任务”“本质特征”。"),
]


def topic_of(q):
    text = q.get("stem", "") + " " + q.get("bank", "")
    for pattern, name, note in TOPIC_RULES:
        if re.search(pattern, text, re.I):
            return name, note
    return q.get("bank", ""), ""


def option_list(q, exclude=None):
    parts = []
    for o in q.get("options", []):
        if o.get("key") == exclude:
            continue
        parts.append("%s“%s”" % (o.get("key"), o.get("text")))
    return "、".join(parts)


def looks_numeric(q):
    values = [o.get("text", "") for o in q.get("options", [])]
    if not values:
        return False
    return all(re.search(r"\d", v) for v in values)


def fallback(q):
    stem = re.sub(r"\s+", " ", q.get("stem", "")).strip()
    short = stem if len(stem) <= 80 else stem[:78] + "……"
    bank_type = "%s·%s" % (q.get("bank", ""), TYPE_NAMES.get(q["type"], q["type"]))
    topic, note = topic_of(q)
    note_text = ("知识延伸：" + note) if note else ""
    negative = bool(re.search(r"不属于|不是|不正确|错误|不能|不得", stem))

    if q["type"] == "single":
        right = option_text(q, q["answer"])
        others = option_list(q, q["answer"])
        if looks_numeric(q):
            compare = "其余选项 %s 与题干要求的标准值不在同一范围。" % others
        else:
            compare = "其余选项 %s 与题干的主体、条件或问法不对应，逐项排除。" % others
        negative_text = "本题是否定问法，注意不要把正确说法选进去。" if negative else "作答时先看清题干问的是“是什么”还是“不是什么”。"
        return ("考点：%s。解析：题干问“%s”。标准答案为 %s（%s）。%s%s%s") % (
                    topic or bank_type, short, q["answer"], right, compare, negative_text, note_text)

    if q["type"] == "multi":
        rights = "；".join(k + ". " + option_text(q, k) for k in q["answer"])
        others = option_list(q, None)
        return ("考点：%s。解析：题干问“%s”。符合题意的选项是 %s（%s）。多选要按题干条件逐项核对，"
                "既不能漏选，也不能把与题干无关的选项选进来。其余选项 %s 中，有的表述本身可能正确，但不符合本题限定范围。%s") % (
                    topic or bank_type, short, q["answer"], rights, others, note_text)

    if q["type"] == "judge":
        right = "正确" if q["answer"] == "Y" else "错误"
        return ("考点：%s。解析：题干表述为“%s”。按题库标准，该说法%s。判断时重点看题干中的主体、适用条件和“必须、不得、应”等限定词，"
                "核对这些条件与规范表述是否一致。%s") % (
                    topic or bank_type, short, right, note_text)

    if q["type"] == "short":
        answer = q.get("answer", "")
        return ("考点：%s。解析：本题为大题，参考答案为：%s。作答时先自己写出要点，再对照参考答案逐条自评；"
                "答案中括号内的分值提示了评分权重，覆盖主要要点即可。%s") % (
                    topic or bank_type, answer, note_text)

    parts = q.get("answerParts", [])
    blank_text = "；".join("第 %d 空填“%s”" % (i + 1, p) for i, p in enumerate(parts))
    return ("考点：%s。解析：题干“%s”中，%s。填空要紧扣题干语境，按空位顺序填写；多空题注意前后文的对应关系，"
            "数字、单位、专有名词不要写错。%s") % (
                topic or bank_type, short, blank_text, note_text)


def contradiction(q, text):
    """检查解析是否明确写出了与标准答案相反的答案字母/判断。"""
    if q["type"] == "single":
        # 只检查“正确答案/答案”后的字母；不检查“A项正确”，因为否定问法会把多个干扰项说成正确
        claims = re.findall(r"(?:正确答案|答案)[是为：:\s]*([A-D])", text)
        return any(x != q["answer"] for x in claims)
    if q["type"] == "multi":
        claims = re.findall(r"(?:正确答案|正确选项|答案)[是为：:\s]*([A-D]{2,4})", text)
        for c in claims:
            if "".join(sorted(set(c))) != "".join(sorted(set(q["answer"]))):
                return True
        return False
    if q["type"] == "judge":
        claims = re.findall(r"(?:该说法|本题|判断为|答案)[是为：:\s]*(正确|错误)", text)
        expected = "正确" if q["answer"] == "Y" else "错误"
        return any(x != expected for x in claims)
    return False


def duplicate_conflict_explanation(q):
    right = option_text(q, q["answer"])
    return (
        "【考点】并联谐振电路的特征及题库标答差异。\n"
        "【解析】本题新职题库标答为 %s（%s）。并联谐振时电感电流与电容电流大小相等、相位相反，"
        "电阻电压等于端电压是并联电路的一般规律；C、D 两项是谐振时的典型特征。该题在信号工题库中"
        "标为另一选项，两库存在答案冲突，学习时建议以现行教材和本单位标准答案为准。\n"
        "【依据】《铁路信号工职业技能培训教材》关于并联谐振电路特征的内容；新职题库与信号工题库"
        "对该题标答不一致，已保留为新职题库版本并在此标注。"
    ) % (q["answer"], right)


def main():
    bank = load_questions()
    questions = bank["questions"]
    merged, files = load_outputs()
    existing = load_existing()
    existing.update(merged)
    merged = existing
    duplicate_count = 0
    for q in questions:
        if not q.get("duplicateOf") or merged.get(q["id"]):
            continue
        if q.get("answerConflict"):
            merged[q["id"]] = duplicate_conflict_explanation(q)
        else:
            source = merged.get(q["duplicateOf"])
            if source:
                merged[q["id"]] = source
        if merged.get(q["id"]):
            duplicate_count += 1
    generated = {}
    stats = {"kept": 0, "fallback": 0, "conflict": 0}
    conflicts = []
    for q in questions:
        text = merged.get(q["id"], "").strip()
        if len(text) >= 40 and not contradiction(q, text):
            generated[q["id"]] = text
            stats["kept"] += 1
        else:
            if len(text) >= 40 and contradiction(q, text):
                stats["conflict"] += 1
                conflicts.append({"id": q["id"], "stem": q["stem"][:60], "text": text[:100]})
            generated[q["id"]] = fallback(q)
            stats["fallback"] += 1

    payload = {
        "version": 1,
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "count": len(generated),
        "sourceFiles": files,
        "explanations": generated,
    }
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(os.path.join(DATA_DIR, "explanations.json"), "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    with open(os.path.join(DATA_DIR, "explanations.js"), "w", encoding="utf-8") as f:
        f.write("/* AI 解析，由 tools/merge_explanations.py 生成 */\n")
        f.write("window.AI_EXPLANATIONS = ")
        json.dump(generated, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    lengths = [len(v) for v in generated.values()]
    print("合并完成：%d 条" % len(generated))
    print("  AI 生成保留：%d" % stats["kept"])
    print("  模板补齐：%d" % stats["fallback"])
    print("  答案冲突已替换：%d" % stats["conflict"])
    print("  跨库重复沿用解析：%d" % duplicate_count)
    for c in conflicts[:10]:
        print("    ! %s | %s" % (c["stem"], c["text"]))
    print("  平均长度：%d 字；最短 %d；最长 %d" % (sum(lengths) // len(lengths), min(lengths), max(lengths)))
    print("  来源文件：%s" % (", ".join(files) if files else "无"))
    print("输出：data/explanations.json, data/explanations.js")


if __name__ == "__main__":
    main()
