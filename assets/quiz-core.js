/* 刷题核心：抽题、填空归一化、判分。纯函数，方便单独测试。 */
(function (global) {
  "use strict";

  var TYPE_LABELS = {
    single: "单选",
    multi: "多选",
    judge: "判断",
    fill: "填空",
    short: "大题"
  };

  function typeLabel(type) {
    return TYPE_LABELS[type] || type;
  }

  function shuffle(list) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  function normFill(value) {
    var s = String(value == null ? "" : value);
    if (s.normalize) s = s.normalize("NFKC");
    s = s.toLowerCase();
    s = s.replace(/\s+/g, "");
    s = s.replace(/[，。；、：,.;:!?！？"'“”‘’（）()\[\]【】《》<>]/g, "");
    s = s.replace(/[‐‑‒–—―~～]/g, "-");
    s = s.replace(/[-_/\\|]/g, "");
    s = s.replace(/[≤≥<>±]/g, "");
    s = s.replace(/%/g, "");
    return s;
  }

  function stripUnit(s) {
    return s.replace(/(mm|cm|km|m|ma|kv|v|a|hz|khz|mhz|s|ms|ω|mω|uf|μf|nf|pf|kg|g|t|℃|°c|kpa|mpa|pa|db|%)$/i, "");
  }

  // 生成一个填空答案的可接受写法：去括号、括号内备选、斜杠/“或”拆分、去单位
  function fillVariants(part) {
    var raw = String(part == null ? "" : part).trim();
    var out = [];
    function add(v) {
      v = normFill(v);
      if (v && out.indexOf(v) === -1) out.push(v);
      var noUnit = stripUnit(v);
      if (noUnit && out.indexOf(noUnit) === -1) out.push(noUnit);
    }
    add(raw);

    var withoutParen = raw.replace(/[（(][^）)]*[）)]/g, "");
    if (withoutParen !== raw) add(withoutParen);
    var parens = raw.match(/[（(]([^）)]*)[）)]/g) || [];
    parens.forEach(function (p) {
      add(p.replace(/^[（(]|[）)]$/g, ""));
    });

    raw.split(/[\/或]/).forEach(function (p) {
      if (p.trim()) add(p.trim());
    });
    return out;
  }

  function fillPartCorrect(input, expected) {
    var v = normFill(input);
    if (!v) return false;
    return fillVariants(expected).indexOf(v) !== -1;
  }

  function normalizeMulti(value) {
    var s = String(value == null ? "" : value).toUpperCase();
    var letters = [];
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch >= "A" && ch <= "D" && letters.indexOf(ch) === -1) letters.push(ch);
    }
    letters.sort();
    return letters.join("");
  }

  function grade(question, answer) {
    var ans = answer || {};
    if (question.type === "single" || question.type === "judge") {
      return {
        correct: String(ans.value || "") === String(question.answer || ""),
        parts: null
      };
    }
    if (question.type === "multi") {
      return {
        correct: normalizeMulti(ans.value || (ans.selected || []).join("")) === normalizeMulti(question.answer),
        parts: null
      };
    }
    if (question.type === "fill") {
      var expected = question.answerParts || [];
      var values = ans.values || [];
      var checks = expected.map(function (part, idx) {
        return fillPartCorrect(values[idx], part);
      });
      return {
        correct: checks.length > 0 && checks.every(Boolean),
        parts: checks
      };
    }
    return { correct: false, parts: null };
  }

  function optionText(question, key) {
    var opts = question.options || [];
    for (var i = 0; i < opts.length; i++) {
      if (opts[i].key === key) return opts[i].text;
    }
    return "";
  }

  function correctText(question) {
    if (question.type === "single") {
      return question.answer + ". " + optionText(question, question.answer);
    }
    if (question.type === "multi") {
      return String(question.answer).split("").map(function (key) {
        return key + ". " + optionText(question, key);
      }).join("；");
    }
    if (question.type === "judge") {
      return question.answer === "Y" ? "正确" : "错误";
    }
    if (question.type === "fill") {
      return (question.answerParts || []).join("；");
    }
    if (question.type === "short") {
      return question.answer || "";
    }
    return "";
  }

  function answered(question, answer) {
    if (!answer) return false;
    if (question.type === "multi") {
      return !!answer.submitted || (answer.selected || []).length > 0;
    }
    if (question.type === "fill") {
      return !!answer.submitted || (answer.values || []).some(function (v) { return String(v || "").trim(); });
    }
    return !!answer.submitted;
  }

  function submitted(answer) {
    return !!(answer && answer.submitted);
  }

  function filterPool(all, filter) {
    var f = filter || {};
    return all.filter(function (q) {
      if (f.bank && f.bank !== "all" && q.bankId !== f.bank) return false;
      if (f.type && f.type !== "all" && q.type !== f.type) return false;
      return true;
    });
  }

  function pickQuestions(pool, count, order, seen) {
    seen = seen || {};
    var n = count === "all" ? pool.length : Math.max(1, Number(count) || 20);
    if (order === "sequential") return pool.slice(0, n);
    if (n >= pool.length) return shuffle(pool);
    var decorated = pool.map(function (q, idx) {
      return {
        q: q,
        idx: idx,
        seen: Number(seen[q.id] || 0),
        r: Math.random()
      };
    });
    decorated.sort(function (a, b) {
      if (a.seen !== b.seen) return a.seen - b.seen;
      return a.r - b.r;
    });
    return decorated.slice(0, n).map(function (x) { return x.q; });
  }

  function buildSessionQuestions(all, filter, count, order, seen, explicitIds) {
    var pool;
    if (explicitIds && explicitIds.length) {
      var byId = {};
      all.forEach(function (q) { byId[q.id] = q; });
      pool = explicitIds.map(function (id) { return byId[id]; }).filter(Boolean);
      pool = filterPool(pool, filter);
    } else {
      pool = filterPool(all, filter);
    }
    return pickQuestions(pool, count, order, seen);
  }

  function formatDuration(seconds) {
    var s = Math.max(0, Math.round(seconds || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    if (m >= 60) {
      var h = Math.floor(m / 60);
      return h + ":" + String(m % 60).padStart(2, "0") + ":" + String(r).padStart(2, "0");
    }
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }

  global.QuizCore = {
    typeLabel: typeLabel,
    normFill: normFill,
    fillVariants: fillVariants,
    fillPartCorrect: fillPartCorrect,
    normalizeMulti: normalizeMulti,
    grade: grade,
    correctText: correctText,
    optionText: optionText,
    answered: answered,
    submitted: submitted,
    filterPool: filterPool,
    pickQuestions: pickQuestions,
    buildSessionQuestions: buildSessionQuestions,
    formatDuration: formatDuration,
    shuffle: shuffle
  };
})(window);
