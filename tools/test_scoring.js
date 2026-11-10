#!/usr/bin/env node
/* 判分与抽题单元测试：node tools/test_scoring.js */
"use strict";

global.window = global;
require("../assets/quiz-core.js");
const C = global.QuizCore;

let passed = 0;
const failures = [];

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed += 1;
  } else {
    failures.push(name + "：期望 " + JSON.stringify(expected) + "，实际 " + JSON.stringify(actual));
  }
}

// 填空归一化
check("全半角/空格", C.normFill(" Ａ Ｂ "), "ab");
check("中文标点", C.normFill("1，2。3；4"), "1234");
check("比较符号", C.normFill("≤1mm"), "1mm");
check("单位变体1", C.fillPartCorrect("1mm", "≤1mm"), true);
check("单位变体2", C.fillPartCorrect("1", "≤1mm"), true);
check("单位变体3", C.fillPartCorrect("0.5", "0.5MΩ"), true);
check("多值顿号", C.fillPartCorrect("2000,2600", "2000、2600"), true);
check("多值空格", C.fillPartCorrect("2000 2600", "2000、2600"), true);
check("括号备选1", C.fillPartCorrect("发送", "发送（接收）"), true);
check("括号备选2", C.fillPartCorrect("接收", "发送（接收）"), true);
check("错误答案", C.fillPartCorrect("2MΩ", "1MΩ"), false);
check("空答案", C.fillPartCorrect("", "1MΩ"), false);

// 单选
const single = { type: "single", answer: "B", options: [{ key: "A", text: "甲" }, { key: "B", text: "乙" }, { key: "C", text: "丙" }, { key: "D", text: "丁" }] };
check("单选正确", C.grade(single, { value: "B" }).correct, true);
check("单选错误", C.grade(single, { value: "A" }).correct, false);
check("单选答案文本", C.correctText(single), "B. 乙");

// 多选
const multi = { type: "multi", answer: "ABC", options: [{ key: "A", text: "甲" }, { key: "B", text: "乙" }, { key: "C", text: "丙" }, { key: "D", text: "丁" }] };
check("多选全对", C.grade(multi, { value: "CBA" }).correct, true);
check("多选漏选", C.grade(multi, { value: "AB" }).correct, false);
check("多选多选", C.grade(multi, { value: "ABCD" }).correct, false);

// 判断
const judge = { type: "judge", answer: "N" };
check("判断正确", C.grade(judge, { value: "N" }).correct, true);
check("判断错误", C.grade(judge, { value: "Y" }).correct, false);
check("判断答案文本", C.correctText(judge), "错误");

// 多空填空
const fill = { type: "fill", answerParts: ["局部", "轨道"], segments: [] };
const fillResult = C.grade(fill, { values: ["局部", "轨道"] });
check("多空全对", fillResult.correct, true);
check("多空逐空", fillResult.parts, [true, true]);
check("多空错一空", C.grade(fill, { values: ["局部", "电压"] }).correct, false);
check("多空缺一空", C.grade(fill, { values: ["局部"] }).correct, false);

// 抽题
const pool = Array.from({ length: 100 }, (_, i) => ({ id: "q" + i }));
const picked = C.pickQuestions(pool, 20, "random", {});
check("随机题量", picked.length, 20);
check("随机不重复", new Set(picked.map((q) => q.id)).size, 20);
const sequential = C.pickQuestions(pool, 5, "sequential", {});
check("顺序抽题", sequential.map((q) => q.id), ["q0", "q1", "q2", "q3", "q4"]);

// 时长
check("时长格式", C.formatDuration(65), "01:05");
check("时长小时", C.formatDuration(3661), "1:01:01");

// 大题
check("大题类型名", C.typeLabel("short"), "大题");
const shortQ = { type: "short", answer: "定位：1DQJ落下……" };
check("大题参考答案", C.correctText(shortQ), "定位：1DQJ落下……");

console.log("通过：" + passed);
if (failures.length) {
  console.error("失败：" + failures.length);
  failures.forEach((f) => console.error("  - " + f));
  process.exit(1);
}
console.log("全部判分测试通过。");
