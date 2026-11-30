/* 刷题程序主逻辑：极简刷题、错题本、收藏、主题、字号、备份。 */
(function () {
  "use strict";

  var BANK = window.QUIZ_BANK;
  var CORE = window.QuizCore;
  var ALL = (BANK && BANK.questions) || [];
  var BY_ID = Object.create(null);
  ALL.forEach(function (q) { BY_ID[q.id] = q; });
  var SEARCH_INDEX = ALL.map(function (q, index) {
    return { q: q, index: index, stem: searchKey(q.stem), all: buildSearchText(q) };
  });
  var explanationState = "idle";
  var explanationLoadPromise = null;
  var EXPLANATION_VERSION = "2026-11-17-1";

  var STORAGE_KEY = "quiz.app.v2";
  var THEME_ORDER = ["light", "dark", "eye"];
  var THEME_NAMES = { light: "白天", dark: "夜间", eye: "护眼" };
  var THEME_CHARS = { light: "日", dark: "夜", eye: "护" };
  var THEME_BG = { light: "#f4f5f7", dark: "#101317", eye: "#e9eddf" };
  var FONT_ORDER = ["sm", "md", "lg", "xl"];
  var FONT_NAMES = { sm: "小", md: "标准", lg: "大", xl: "特大" };
  var TYPES = ["single", "multi", "judge", "fill", "short"];
  var DEFAULT_FILTER = { bank: "all", type: "all", count: 20, order: "random", mode: "practice" };
  var AUTO_NEXT_DELAY = 220;

  var app = document.getElementById("app");
  var overlayRoot = document.getElementById("overlayRoot");
  var toastRoot = document.getElementById("toastRoot");

  var state = loadState();
  var ui = {
    start: Object.assign({}, DEFAULT_FILTER, state.filter || {}),
    wrong: { bank: "all", type: "all" },
    fav: { bank: "all", type: "all" },
    search: { q: "", bank: "all", type: "all" },
    currentWrongIds: [],
    currentFavIds: []
  };
  var pendingConfirm = null;
  var autoNextTimer = null;
  var deferredInstallPrompt = null;
  var lastRoute = "";

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  /* ---------------- 基础工具 ---------------- */

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function defaultState() {
    return {
      version: 2,
      settings: { theme: "light", font: "md", autoNext: true, autoNextTouched: false, shuffleOptions: false },
      session: null,
      wrong: {},
      favorites: [],
      stats: { date: todayKey(), answered: 0, correct: 0 },
      seen: {},
      filter: Object.assign({}, DEFAULT_FILTER)
    };
  }

  function normalizeState(raw) {
    var base = defaultState();
    var data = raw && raw.data ? raw.data : raw;
    if (!data || typeof data !== "object") return base;

    if (data.settings) {
      if (THEME_ORDER.indexOf(data.settings.theme) !== -1) base.settings.theme = data.settings.theme;
      if (FONT_ORDER.indexOf(data.settings.font) !== -1) base.settings.font = data.settings.font;
      if (data.settings.autoNextTouched) {
        base.settings.autoNext = !!data.settings.autoNext;
        base.settings.autoNextTouched = true;
      }
      base.settings.shuffleOptions = !!data.settings.shuffleOptions;
    }

    if (data.stats && typeof data.stats === "object") {
      base.stats.date = data.stats.date || todayKey();
      base.stats.answered = Math.max(0, Number(data.stats.answered) || 0);
      base.stats.correct = Math.max(0, Number(data.stats.correct) || 0);
    }
    if (base.stats.date !== todayKey()) {
      base.stats.date = todayKey();
      base.stats.answered = 0;
      base.stats.correct = 0;
    }

    if (data.wrong && typeof data.wrong === "object") {
      Object.keys(data.wrong).forEach(function (id) {
        if (!BY_ID[id]) return;
        var rec = data.wrong[id] || {};
        base.wrong[id] = {
          count: Math.max(1, Number(rec.count) || 1),
          lastAt: Number(rec.lastAt) || Date.now(),
          lastAnswer: String(rec.lastAnswer || "")
        };
      });
    }

    if (Array.isArray(data.favorites)) {
      data.favorites.forEach(function (id) {
        if (BY_ID[id] && base.favorites.indexOf(id) === -1) base.favorites.push(id);
      });
    }

    if (data.seen && typeof data.seen === "object") {
      Object.keys(data.seen).forEach(function (id) {
        if (BY_ID[id]) base.seen[id] = Number(data.seen[id]) || 0;
      });
    }

    if (data.filter && typeof data.filter === "object") {
      if (data.filter.bank === "all" || BANK.banks.some(function (b) { return b.id === data.filter.bank; })) {
        base.filter.bank = data.filter.bank;
      }
      if (data.filter.type === "all" || TYPES.indexOf(data.filter.type) !== -1) {
        base.filter.type = data.filter.type;
      }
      if (data.filter.count === "all" || Number(data.filter.count) > 0) {
        base.filter.count = data.filter.count === "all" ? "all" : Number(data.filter.count);
      }
      if (data.filter.order === "sequential") base.filter.order = "sequential";
      if (data.filter.mode === "study") base.filter.mode = "study";
    }

    if (data.session && Array.isArray(data.session.ids)) {
      var ids = data.session.ids.filter(function (id) { return !!BY_ID[id]; });
      if (ids.length) {
        var answers = {};
        Object.keys(data.session.answers || {}).forEach(function (id) {
          if (ids.indexOf(id) !== -1 && data.session.answers[id] && typeof data.session.answers[id] === "object") {
            answers[id] = data.session.answers[id];
          }
        });
        base.session = {
          id: String(data.session.id || ("s" + Date.now())),
          mode: data.session.mode === "study" ? "study" : "practice",
          ids: ids,
          index: clamp(Number(data.session.index) || 0, 0, ids.length - 1),
          answers: answers,
          startedAt: Number(data.session.startedAt) || Date.now(),
          finishedAt: Number(data.session.finishedAt) || null,
          filter: Object.assign({}, DEFAULT_FILTER, data.session.filter || {})
        };
      }
    }
    return base;
  }

  function loadState() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return normalizeState(raw);
    } catch (e) {
      return defaultState();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // 本地存储不可用时，程序仍然可以在当前页面使用
    }
  }

  function ensureToday() {
    if (state.stats.date !== todayKey()) {
      state.stats.date = todayKey();
      state.stats.answered = 0;
      state.stats.correct = 0;
      save();
    }
  }

  function toast(message) {
    if (!toastRoot) return;
    var el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(function () {
      el.style.opacity = "0";
      el.style.transition = "opacity .18s ease";
      setTimeout(function () { el.remove(); }, 200);
    }, 1900);
  }

  function accuracyText(answered, correct) {
    if (!answered) return "—";
    return Math.round((correct / answered) * 100) + "%";
  }

  /* ---------------- 搜题 ---------------- */

  function searchKey(text) {
    return String(text == null ? "" : text).toLowerCase().replace(/\s+/g, "");
  }

  function buildSearchText(q) {
    var parts = [q.stem || ""];
    (q.options || []).forEach(function (o) { parts.push(o.text || ""); });
    if (q.type === "fill") parts.push((q.answerParts || []).join(" "));
    else parts.push(q.answer || "");
    return searchKey(parts.join(" "));
  }

  function queryTokens() {
    return String(ui.search.q || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map(searchKey)
      .filter(Boolean);
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlightText(text, tokens) {
    if (!tokens || !tokens.length) return esc(text);
    var pattern = new RegExp("(" + tokens.map(escapeRegExp).join("|") + ")", "gi");
    var source = String(text == null ? "" : text);
    var out = "";
    var last = 0;
    var match;
    while ((match = pattern.exec(source))) {
      out += esc(source.slice(last, match.index)) + "<mark>" + esc(match[0]) + "</mark>";
      last = match.index + match[0].length;
      if (match.index === pattern.lastIndex) pattern.lastIndex += 1;
    }
    return out + esc(source.slice(last));
  }

  function truncateText(text, max) {
    var s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    return s.length > max ? s.slice(0, max) + "……" : s;
  }

  function getSearchResults() {
    var tokens = queryTokens();
    var filter = ui.search;
    if (!tokens.length) return { items: [], total: 0, tokens: tokens };
    var items = [];
    SEARCH_INDEX.forEach(function (entry) {
      var q = entry.q;
      if (filter.bank !== "all" && q.bankId !== filter.bank) return;
      if (filter.type !== "all" && q.type !== filter.type) return;
      if (!tokens.every(function (t) { return entry.all.indexOf(t) !== -1; })) return;
      var inStem = tokens.every(function (t) { return entry.stem.indexOf(t) !== -1; });
      items.push({ q: q, rank: inStem ? 2 : 1, index: entry.index });
    });
    items.sort(function (a, b) {
      return b.rank - a.rank || a.index - b.index;
    });
    return { items: items.slice(0, 80), total: items.length, tokens: tokens };
  }

  function searchSummaryHtml(total, tokens) {
    if (!tokens.length) return "输入关键词，搜索 " + ALL.length + " 道题";
    if (!total) return "没有找到相关题目";
    return "共 " + total + " 条" + (total > 80 ? "，显示前 80 条" : "");
  }

  function searchResultItemHtml(q, tokens) {
    var fav = state.favorites.indexOf(q.id) !== -1;
    return '<div class="list-item search-item">' +
      '<div class="list-meta"><span class="tag">' + CORE.typeLabel(q.type) + '</span><span class="tag tag-plain">' + esc(q.bank) + "</span></div>" +
      '<div class="list-stem">' + highlightText(q.stem, tokens) + "</div>" +
      '<div class="list-answer">' + answerLabel(q) + "：<b>" + esc(truncateText(CORE.correctText(q), 110)) + "</b></div>" +
      '<div class="list-actions">' +
        '<button class="btn btn-text" type="button" data-action="search-view" data-id="' + q.id + '">查看</button>' +
        '<button class="btn btn-text" type="button" data-action="search-practice" data-id="' + q.id + '">练这题</button>' +
        '<button class="btn btn-text" type="button" data-action="search-fav" data-id="' + q.id + '">' + (fav ? "★ 已收藏" : "☆ 收藏") + "</button>" +
      "</div>" +
      "</div>";
  }

  function searchResultsHtml() {
    var result = getSearchResults();
    if (!result.tokens.length) {
      return '<div class="empty">输入题干、选项或答案里的关键词开始搜索。</div>';
    }
    if (!result.items.length) {
      return '<div class="empty">没有找到相关题目，换个关键词试试。</div>';
    }
    return '<div class="list">' + result.items.map(function (item) {
      return searchResultItemHtml(item.q, result.tokens);
    }).join("") + "</div>";
  }

  function renderSearch() {
    var result = getSearchResults();
    var bankOptions = '<option value="all"' + (ui.search.bank === "all" ? " selected" : "") + ">全部题库</option>" +
      BANK.banks.map(function (b) {
        return '<option value="' + b.id + '"' + (ui.search.bank === b.id ? " selected" : "") + ">" + esc(b.name) + "</option>";
      }).join("");
    var typeOptions = '<option value="all"' + (ui.search.type === "all" ? " selected" : "") + ">全部题型</option>" +
      TYPES.map(function (t) {
        return '<option value="' + t + '"' + (ui.search.type === t ? " selected" : "") + ">" + CORE.typeLabel(t) + "</option>";
      }).join("");

    return '<div class="practice search-page">' +
      '<div class="practice-bar">' +
        '<button class="icon-btn" type="button" data-action="home" aria-label="返回">←</button>' +
        '<div class="progress-wrap"><span class="progress-text">搜题</span></div>' +
        '<div class="bar-actions">' +
          '<button class="icon-btn" type="button" data-action="font-sheet" title="字号">Aa</button>' +
          '<button class="icon-btn" type="button" data-action="cycle-theme" title="切换主题" data-theme-quick>' + (THEME_CHARS[state.settings.theme] || "日") + "</button>" +
        "</div>" +
      "</div>" +
      '<div class="search-box"><span class="search-box-icon" aria-hidden="true">搜</span>' +
        '<input class="search-input" id="searchInput" type="search" value="' + esc(ui.search.q) + '" placeholder="搜题干、选项、答案" autocomplete="off" />' +
      "</div>" +
      '<div class="filter-row">' +
        '<select class="select" data-list-filter data-list="search" data-key="bank">' + bankOptions + "</select>" +
        '<select class="select" data-list-filter data-list="search" data-key="type">' + typeOptions + "</select>" +
      "</div>" +
      '<div class="search-summary" id="searchSummary">' + searchSummaryHtml(result.total, result.tokens) + "</div>" +
      '<div id="searchResults">' + searchResultsHtml() + "</div>" +
      "</div>";
  }

  function updateSearchResultsOnly() {
    var box = document.getElementById("searchResults");
    var summary = document.getElementById("searchSummary");
    var result = getSearchResults();
    if (box) box.innerHTML = searchResultsHtml();
    if (summary) summary.textContent = searchSummaryHtml(result.total, result.tokens);
  }

  function bindSearchInput() {
    var input = document.getElementById("searchInput");
    if (!input) return;
    input.addEventListener("input", function () {
      ui.search.q = input.value;
      updateSearchResultsOnly();
    });
  }

  function toggleFavoriteId(id) {
    var q = BY_ID[id];
    if (!q) return;
    var idx = state.favorites.indexOf(id);
    if (idx === -1) {
      state.favorites.push(id);
      toast("已收藏");
    } else {
      state.favorites.splice(idx, 1);
      toast("已取消收藏");
    }
    save();
    if (getRoute() === "search") render();
    if (overlayRoot.querySelector(".search-detail")) openSearchDetail(id);
  }

  function openSearchDetail(id) {
    var q = BY_ID[id];
    if (!q) return;
    var body = questionImagesHtml(q);
    if (q.type === "single" || q.type === "multi") {
      body += '<div class="options">' + (q.options || []).map(function (o) {
        var correct = String(q.answer).indexOf(o.key) !== -1;
        return '<div class="option' + (correct ? " correct" : "") + '">' +
          '<span class="option-key">' + o.key + "</span>" +
          '<span class="option-text">' + esc(o.text) + "</span>" +
          (correct ? '<span class="option-mark good">✓</span>' : "") +
          "</div>";
      }).join("") + "</div>";
      body += '<div class="feedback"><div class="answer-line">' + answerLabel(q) + "：<b>" + esc(CORE.correctText(q)) + "</b></div></div>";
    } else if (q.type === "judge") {
      body += '<div class="feedback"><div class="answer-line">' + answerLabel(q) + "：<b>" + esc(CORE.correctText(q)) + "</b></div></div>";
    } else {
      body += '<div class="reference"><div class="reference-label">' + answerLabel(q) + '</div><div class="reference-body">' + esc(CORE.correctText(q)) + "</div></div>";
    }
    body += explanationHtml(q, true);
    var fav = state.favorites.indexOf(q.id) !== -1;

    openOverlay(
      '<div class="sheet-head"><div><h2>题目详情</h2><div class="sheet-sub">' + CORE.typeLabel(q.type) + " · " + esc(q.bank) + "</div></div>" +
      '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
      '<h2 class="q-stem">' + highlightText(q.stem, queryTokens()) + "</h2>" +
      body +
      '<div class="sheet-foot search-detail-actions">' +
        '<button class="btn btn-primary" type="button" data-action="search-practice" data-id="' + q.id + '">练这题</button>' +
        '<button class="btn btn-ghost" type="button" data-action="search-fav" data-id="' + q.id + '">' + (fav ? "★ 已收藏" : "☆ 收藏") + "</button>" +
        '<button class="btn btn-text" type="button" data-close>关闭</button>' +
      "</div>",
      "search-detail"
    );
  }

  function getExplanation(q) {
    var source = window.AI_EXPLANATIONS || {};
    var v = source[q.id];
    if (!v) return "";
    if (typeof v === "string") return v;
    return v.text || "";
  }

  function explanationStatusText() {
    if (explanationState === "offline") return "离线模式：未加载 AI 解析，联网后会自动加载。";
    if (explanationState === "loading" || explanationState === "idle") return "AI 解析正在加载……";
    if (explanationState === "error") return "AI 解析加载失败，联网后重试。";
    return "本题暂无详细解析。";
  }

  function canLoadExplanations() {
    return location.protocol === "file:" || navigator.onLine !== false;
  }

  function refreshExplanations() {
    var route = getRoute();
    var active = document.activeElement;
    var typing = active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
    if (typing) return;
    if (route === "practice" || route === "wrong" || route === "favorites" || route === "settings") {
      render();
    }
  }

  function loadExplanations() {
    if (window.AI_EXPLANATIONS) {
      explanationState = "loaded";
      return Promise.resolve();
    }
    if (explanationState === "loading") return explanationLoadPromise;
    if (!canLoadExplanations()) {
      explanationState = "offline";
      refreshExplanations();
      return Promise.resolve();
    }

    explanationState = "loading";
    explanationLoadPromise = new Promise(function (resolve) {
      var script = document.createElement("script");
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        explanationState = "error";
        script.remove();
        refreshExplanations();
        resolve();
      }, 15000);
      script.src = "data/explanations.js?v=" + encodeURIComponent(String(BANK.generatedAt || BANK.total || "1") + "-" + EXPLANATION_VERSION);
      script.async = true;
      script.onload = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        explanationState = window.AI_EXPLANATIONS ? "loaded" : "error";
        refreshExplanations();
        resolve();
      };
      script.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        explanationState = "error";
        script.remove();
        refreshExplanations();
        resolve();
      };
      document.head.appendChild(script);
    });
    return explanationLoadPromise;
  }

  function explanationHtml(q, open) {
    var text = getExplanation(q);
    if (!text) {
      text = explanationStatusText() + "\n正确答案：" + correctDisplayText(q);
    }
    if (getRoute() === "practice" && state.settings.shuffleOptions && (q.type === "single" || q.type === "multi")) {
      text = "选项已打乱：解析中的 A/B/C/D 按原题顺序，选项旁“原X”可对照。\n\n" + text;
    }
    return '<details class="explain"' + (open ? " open" : "") + ">" +
      "<summary>AI 解析 <span class=\"ai-badge\">AI</span></summary>" +
      '<div class="explain-body">' + esc(text) + "</div>" +
      "</details>";
  }

  /* ---------------- 主题 / 字号 ---------------- */

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_BG[theme] || THEME_BG.light);
    var quick = document.querySelector("[data-theme-quick]");
    if (quick) quick.textContent = THEME_CHARS[theme] || "日";
    syncThemeCards(theme);
  }

  function setTheme(theme) {
    if (THEME_ORDER.indexOf(theme) === -1) return;
    state.settings.theme = theme;
    save();
    applyTheme(theme);
  }

  function cycleTheme() {
    var idx = THEME_ORDER.indexOf(state.settings.theme);
    var next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    setTheme(next);
    toast("已切换：" + THEME_NAMES[next]);
  }

  function syncThemeCards(theme) {
    document.querySelectorAll("[data-theme-value]").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-theme-value") === theme);
    });
  }

  function applyFont(font) {
    document.documentElement.dataset.font = font;
    syncFontCards(font);
  }

  function setFont(font) {
    if (FONT_ORDER.indexOf(font) === -1) return;
    state.settings.font = font;
    save();
    applyFont(font);
  }

  function syncFontCards(font) {
    document.querySelectorAll("[data-font-value]").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-font-value") === font);
    });
  }

  function themeCardsHtml() {
    return THEME_ORDER.map(function (theme) {
      var active = state.settings.theme === theme ? " active" : "";
      return '<button class="theme-card' + active + '" type="button" data-theme-value="' + theme + '">' +
        '<span class="theme-swatch">' + THEME_CHARS[theme] + "</span>" +
        '<span class="theme-name">' + THEME_NAMES[theme] + "</span>" +
        "</button>";
    }).join("");
  }

  function fontCardsHtml() {
    return FONT_ORDER.map(function (font) {
      var active = state.settings.font === font ? " active" : "";
      var sizes = { sm: "13px", md: "16px", lg: "19px", xl: "22px" };
      return '<button class="font-card' + active + '" type="button" data-font-value="' + font + '">' +
        '<b style="font-size:' + sizes[font] + '">Aa</b>' +
        "<span>" + FONT_NAMES[font] + "</span>" +
        "</button>";
    }).join("");
  }

  /* ---------------- 浮层 ---------------- */

  function openOverlay(html, className) {
    clearTimeout(autoNextTimer);
    overlayRoot.innerHTML = '<div class="overlay"><div class="sheet ' + (className || "") + '" role="dialog" aria-modal="true">' + html + "</div></div>";
    document.body.classList.add("overlay-open");
    var overlay = overlayRoot.firstElementChild;
    if (overlay) {
      overlay.addEventListener("click", function (e) {
        if (e.target === overlay) closeOverlay();
      });
    }
  }

  function closeOverlay() {
    overlayRoot.innerHTML = "";
    document.body.classList.remove("overlay-open");
    pendingConfirm = null;
  }

  function openConfirm(title, message, onOk, okText, danger) {
    pendingConfirm = onOk;
    openOverlay(
      '<div class="sheet-head"><div><h2>' + esc(title) + '</h2></div>' +
      '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
      '<p class="muted" style="margin:10px 0 0;line-height:1.8">' + esc(message) + "</p>" +
      '<div class="sheet-foot">' +
      '<button class="btn ' + (danger ? "btn-danger" : "btn-primary") + ' btn-lg btn-block" type="button" data-confirm-ok>' + esc(okText || "确认") + "</button>" +
      '<button class="btn btn-text btn-block" type="button" data-close>取消</button>' +
      "</div>",
      "confirm-sheet"
    );
  }

  /* ---------------- PWA / 安装到桌面 ---------------- */

  function isStandaloneMode() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true;
  }

  function isIOSDevice() {
    var ua = navigator.userAgent || "";
    return /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function isAndroidDevice() {
    return /Android/i.test(navigator.userAgent || "");
  }

  function isWeChatBrowser() {
    return /MicroMessenger/i.test(navigator.userAgent || "");
  }

  function isIOSSafari() {
    var ua = navigator.userAgent || "";
    if (isWeChatBrowser()) return false;
    if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)) return false;
    return /Safari/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function shouldShowInstallButton() {
    if (isStandaloneMode()) return false;
    return !!deferredInstallPrompt || isIOSDevice() || isAndroidDevice();
  }

  function installButtonHtml() {
    if (!shouldShowInstallButton()) return "";
    return '<button class="icon-btn" type="button" data-action="install-app" title="安装到桌面" aria-label="安装到桌面">装</button>';
  }

  function installButtonLabel() {
    if (isStandaloneMode()) return "已安装";
    if (deferredInstallPrompt) return "安装";
    if (isIOSDevice() || isAndroidDevice()) return "查看步骤";
    return "查看说明";
  }

  function installStatusText() {
    if (isStandaloneMode()) return "已从桌面图标打开";
    if (isIOSDevice()) return "用 Safari 分享 → 添加到主屏幕";
    if (isAndroidDevice()) return "用 Chrome/Edge 安装，支持离线";
    return "手机浏览器支持；电脑可用 Chrome/Edge 安装";
  }

  function showInstallHelp() {
    if (isStandaloneMode()) {
      openOverlay(
        '<div class="sheet-head"><div><h2>已经安装</h2><div class="sheet-sub">当前是桌面独立窗口</div></div>' +
        '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
        '<p class="muted" style="line-height:1.8">可以直接从主屏幕图标打开，不需要浏览器地址栏。</p>' +
        '<div class="sheet-foot"><button class="btn btn-ghost btn-block" type="button" data-close>关闭</button></div>',
        "install-sheet"
      );
      return;
    }

    var steps = "";
    if (isIOSDevice()) {
      if (isWeChatBrowser()) {
        steps = '<ol class="install-steps"><li>点右上角 <b>···</b>。</li><li>选择“在 Safari 中打开”。</li><li>在 Safari 中点分享按钮，选择“添加到主屏幕”。</li></ol>';
      } else if (!isIOSSafari()) {
        steps = '<p class="muted" style="line-height:1.8">当前不是 Safari。请用 iPhone 自带的 <b>Safari</b> 打开本页，再添加到主屏幕。</p>';
      } else {
        steps = '<ol class="install-steps"><li>点 Safari 底部工具栏的<b>分享</b>按钮（方框向上箭头）。</li><li>向下找到并选择<b>“添加到主屏幕”</b>。</li><li>点右上角<b>“添加”</b>，之后从桌面图标打开。</li></ol>';
      }
    } else if (isAndroidDevice()) {
      steps = '<ol class="install-steps"><li>用 <b>Chrome 或 Edge</b> 打开本页。</li><li>点浏览器右上角菜单，选择<b>“安装应用”</b>或<b>“添加到主屏幕”</b>。</li><li>确认安装后，从桌面图标打开。</li></ol>' +
        (isWeChatBrowser() ? '<p class="muted small">微信内置浏览器不能直接安装，请先在浏览器中打开。</p>' : "");
    } else {
      steps = '<p class="muted" style="line-height:1.8">手机请用 Safari（iPhone）或 Chrome/Edge（Android）打开。电脑 Chrome/Edge 可点地址栏右侧的安装图标。</p>';
    }

    openOverlay(
      '<div class="sheet-head"><div><h2>安装到桌面</h2><div class="sheet-sub">安装后可离线刷题</div></div>' +
      '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
      steps +
      '<div class="sheet-foot"><button class="btn btn-ghost btn-block" type="button" data-close>知道了</button></div>',
      "install-sheet"
    );
  }

  async function installApp() {
    if (isStandaloneMode()) {
      showInstallHelp();
      return;
    }
    if (deferredInstallPrompt) {
      var prompt = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        prompt.prompt();
        await prompt.userChoice;
      } catch (error) {
        showInstallHelp();
      }
      if (getRoute() === "home" || getRoute() === "settings") render();
      return;
    }
    showInstallHelp();
  }

  /* ---------------- 首页 ---------------- */

  function bankTypeText(bankName) {
    var counts = (BANK.counts && BANK.counts[bankName]) || {};
    return TYPES.filter(function (t) { return counts[t]; }).map(function (t) {
      return CORE.typeLabel(t) + " " + counts[t];
    }).join(" · ");
  }

  function currentSessionSummary() {
    var s = state.session;
    if (!s) return null;
    if (s.finishedAt) {
      var total = s.ids.length;
      var correct = s.ids.filter(function (id) {
        var a = s.answers[id];
        return a && a.submitted && a.correct;
      }).length;
      return {
        finished: true,
        text: "上次练习 · 对 " + correct + " / " + total,
        sub: "查看结果"
      };
    }
    return {
      finished: false,
      text: "继续上次 · 第 " + (s.index + 1) + " / " + s.ids.length + " 题",
      sub: "继续答题"
    };
  }

  function renderHome() {
    var wrongCount = Object.keys(state.wrong).length;
    var favCount = state.favorites.length;
    var today = state.stats;
    var summary = currentSessionSummary();
    var resumeHtml = "";
    if (summary) {
      resumeHtml = '<button class="resume-btn" type="button" data-action="resume">' +
        "<span>" + esc(summary.text) + "</span><b>" + esc(summary.sub) + "</b></button>";
    }

    return '<div class="home">' +
      '<header class="home-head">' +
        '<div class="brand"><h1>刷题</h1><div class="brand-meta">' + BANK.total + " 题 · " + TYPES.length + " 种题型</div></div>" +
        '<div class="head-actions">' +
          installButtonHtml() +
          '<button class="icon-btn" type="button" data-action="font-sheet" title="字号">Aa</button>' +
          '<button class="icon-btn" type="button" data-action="cycle-theme" title="切换主题" data-theme-quick>' + (THEME_CHARS[state.settings.theme] || "日") + "</button>" +
          '<button class="icon-btn" type="button" data-action="settings" title="设置">设</button>' +
        "</div>" +
      "</header>" +
      '<button class="search-entry" type="button" data-action="search">' +
        '<span class="search-entry-icon" aria-hidden="true">搜</span>' +
        '<span class="search-entry-text">搜题干、选项、答案</span>' +
      "</button>" +
      '<section class="stats">' +
        '<div class="stat"><span>今日题数</span><strong>' + today.answered + "</strong></div>" +
        '<div class="stat"><span>今日正确率</span><strong class="' + (today.answered && today.correct / today.answered >= 0.6 ? "good" : "") + '">' + accuracyText(today.answered, today.correct) + "</strong></div>" +
        '<div class="stat"><span>错题</span><strong class="' + (wrongCount ? "bad" : "") + '">' + wrongCount + "</strong></div>" +
        '<div class="stat"><span>收藏</span><strong>' + favCount + "</strong></div>" +
      "</section>" +
      '<div class="start-area">' +
        '<button class="start-main" type="button" data-action="start-sheet">开始练习</button>' +
        resumeHtml +
      "</div>" +
      '<div class="entry-grid">' +
        '<button class="entry" type="button" data-action="wrong"><span class="entry-label">错题本</span><span class="entry-count">' + wrongCount + "</span></button>" +
        '<button class="entry" type="button" data-action="favorites"><span class="entry-label">收藏</span><span class="entry-count">' + favCount + "</span></button>" +
      "</div>" +
      '<section class="bank-panel">' +
        '<div class="panel-title"><h2>题库</h2><span>选择后开始</span></div>' +
        BANK.banks.map(function (b) {
          return '<button class="bank-row" type="button" data-bank="' + b.id + '">' +
            '<span><span class="bank-name">' + esc(b.name) + '</span><span class="bank-sub">' + esc(bankTypeText(b.name)) + "</span></span>" +
            '<span class="bank-count">' + b.count + "</span>" +
            "</button>";
        }).join("") +
      "</section>" +
      '<div class="home-note">题库 ' + BANK.total + " 题 · AI 解析 · 记录只保存在本机</div>" +
      "</div>";
  }

  /* ---------------- 开始练习面板 ---------------- */

  function typeCount(bank, type) {
    return CORE.filterPool(ALL, { bank: bank, type: type }).length;
  }

  function selectedAvailable() {
    return typeCount(ui.start.bank, ui.start.type);
  }

  function chipHtml(group, value, label, active, disabled, extra) {
    return '<button class="chip' + (active ? " active" : "") + '" type="button" data-chip="' + group + '" data-value="' + value + '"' +
      (disabled ? " disabled" : "") + ">" + label + (extra ? "<small>" + extra + "</small>" : "") + "</button>";
  }

  function startSheetHtml() {
    var cfg = ui.start;
    var available = selectedAvailable();

    var typeOptions = TYPES.filter(function (t) {
      return typeCount(cfg.bank, t) > 0;
    });
    if (cfg.type !== "all" && typeOptions.indexOf(cfg.type) === -1) cfg.type = "all";

    var bankChips = chipHtml("bank", "all", "全部", cfg.bank === "all", false, BANK.total) +
      BANK.banks.map(function (b) {
        return chipHtml("bank", b.id, b.name, cfg.bank === b.id, false, b.count);
      }).join("");

    var typeChips = chipHtml("type", "all", "全部", cfg.type === "all", false, available) +
      typeOptions.map(function (t) {
        return chipHtml("type", t, CORE.typeLabel(t), cfg.type === t, false, typeCount(cfg.bank, t));
      }).join("");

    var countOptions = ["10", "20", "50", "100", "all"];
    var countChips = countOptions.map(function (v) {
      var label = v === "all" ? "全部" : v + " 题";
      var active = String(cfg.count) === String(v);
      return chipHtml("count", v, label, active, false, "");
    }).join("");

    var n = cfg.count === "all" ? available : Math.min(Number(cfg.count) || 20, available);
    var startLabel = cfg.mode === "study" ? "开始背题 · " + n + " 题" : "开始练习 · " + n + " 题";

    return '<div class="sheet-head"><div><h2>开始练习</h2>' +
      '<div class="sheet-sub">可选 ' + available + " 题</div></div>" +
      '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
      '<div class="field"><div class="field-label"><b>题库</b></div><div class="chips">' + bankChips + "</div></div>" +
      '<div class="field"><div class="field-label"><b>题型</b></div><div class="chips">' + typeChips + "</div></div>" +
      '<div class="field"><div class="field-label"><b>题量</b></div><div class="chips">' + countChips + "</div></div>" +
      '<div class="field"><div class="field-label"><b>顺序</b></div><div class="chips">' +
        chipHtml("order", "random", "随机", cfg.order === "random", false, "") +
        chipHtml("order", "sequential", "顺序", cfg.order === "sequential", false, "") +
      "</div></div>" +
      '<div class="field"><div class="field-label"><b>模式</b></div><div class="chips">' +
        chipHtml("mode", "practice", "练习", cfg.mode === "practice", false, "") +
        chipHtml("mode", "study", "背题", cfg.mode === "study", false, "") +
      "</div></div>" +
      '<div class="sheet-foot">' +
        '<button class="btn btn-primary btn-lg btn-block" type="button" data-action="start-confirm"' + (available ? "" : " disabled") + ">" + esc(startLabel) + "</button>" +
        '<div class="sheet-hint">练习立即判分，背题直接看答案</div>' +
      "</div>";
  }

  function openStartSheet(bankId) {
    ui.start = Object.assign({}, DEFAULT_FILTER, state.filter || {});
    if (bankId) ui.start.bank = bankId;
    if (ui.start.bank !== "all") {
      var bank = BANK.banks.filter(function (b) { return b.id === ui.start.bank; })[0];
      if (!bank) ui.start.bank = "all";
    }
    if (ui.start.type !== "all" && typeCount(ui.start.bank, ui.start.type) === 0) {
      ui.start.type = "all";
    }
    showStartSheet();
  }

  function showStartSheet() {
    var sheet = overlayRoot.querySelector(".sheet");
    var scrollTop = sheet ? sheet.scrollTop : 0;
    openOverlay(startSheetHtml(), "start-sheet");
    requestAnimationFrame(function () {
      var next = overlayRoot.querySelector(".sheet");
      if (next) next.scrollTop = scrollTop;
    });
  }

  function startFromSheet() {
    var cfg = Object.assign({}, ui.start);
    if (!selectedAvailable()) {
      toast("没有符合条件的题目");
      return;
    }
    var run = function () {
      createSession(cfg);
    };
    if (state.session && !state.session.finishedAt) {
      openConfirm("开始新的练习？", "当前还有一套未完成，开始新的会放弃当前进度。", run, "开始新的");
      return;
    }
    run();
  }

  function createSession(cfg, explicitIds) {
    var ids = CORE.buildSessionQuestions(ALL, { bank: cfg.bank, type: cfg.type }, cfg.count, cfg.order, state.seen, explicitIds)
      .map(function (q) { return q.id; });
    if (!ids.length) {
      toast("没有抽到题目");
      return;
    }
    state.session = {
      id: "s" + Date.now(),
      mode: cfg.mode === "study" ? "study" : "practice",
      ids: ids,
      index: 0,
      answers: {},
      startedAt: Date.now(),
      finishedAt: null,
      filter: Object.assign({}, cfg)
    };
    state.filter = Object.assign({}, cfg);
    save();
    closeOverlay();
    navigate("practice");
  }

  function startFromIds(ids, mode, filter) {
    if (!ids.length) {
      toast("没有可用的题目");
      return;
    }
    var cfg = Object.assign({}, DEFAULT_FILTER, filter || {}, {
      count: "all",
      order: "random",
      mode: mode || "practice",
      bank: "all",
      type: "all"
    });
    var run = function () {
      createSession(cfg, ids);
    };
    if (state.session && !state.session.finishedAt) {
      openConfirm("开始新的练习？", "当前还有一套未完成，开始新的会放弃当前进度。", run, "开始新的");
      return;
    }
    run();
  }

  /* ---------------- 练习页 ---------------- */

  function currentQuestion() {
    var s = state.session;
    if (!s) return null;
    return BY_ID[s.ids[s.index]] || null;
  }

  function currentAnswer() {
    var s = state.session;
    var q = currentQuestion();
    if (!s || !q) return null;
    return s.answers[q.id] || null;
  }

  function markSeen(q) {
    state.seen[q.id] = Date.now();
    save();
  }

  function answeredCount(s) {
    return s.ids.filter(function (id) {
      return CORE.answered(BY_ID[id], s.answers[id]);
    }).length;
  }

  function displayKeyFor(q, key) {
    if (getRoute() !== "practice") return key;
    var found = displayedOptions(q).filter(function (item) { return item.origKey === key; })[0];
    return found ? found.displayKey : key;
  }

  function correctDisplayText(q) {
    if (getRoute() !== "practice" || (q.type !== "single" && q.type !== "multi")) {
      return CORE.correctText(q);
    }
    if (q.type === "single") {
      var label = displayKeyFor(q, q.answer);
      return label + ". " + CORE.optionText(q, q.answer) + (label !== q.answer ? "（原" + q.answer + "）" : "");
    }
    return String(q.answer).split("").map(function (key) {
      var label = displayKeyFor(q, key);
      return label + ". " + CORE.optionText(q, key) + (label !== key ? "（原" + key + "）" : "");
    }).join("；");
  }

  function userAnswerText(q, a) {
    if (!a) return "";
    if (q.type === "fill") {
      return (a.values || []).map(function (v) { return String(v || "").trim() || "—"; }).join("；");
    }
    if (q.type === "judge") return a.value === "Y" ? "正确" : a.value === "N" ? "错误" : "";
    if (q.type === "multi") {
      if (getRoute() === "practice") {
        return String(a.value || "").split("").map(function (key) { return displayKeyFor(q, key); }).join("");
      }
      return a.value || "";
    }
    if (q.type === "single") {
      if (!a.value) return "";
      var label = displayKeyFor(q, a.value);
      return label + ". " + CORE.optionText(q, a.value) + (label !== a.value ? "（原" + a.value + "）" : "");
    }
    if (q.type === "short") return a.selfLabel ? "自评：" + a.selfLabel : "未自评";
    return "";
  }

  function answerLabel(q) {
    return q.type === "short" ? "参考答案" : "正确答案";
  }

  function afterAnswer(q, answer) {
    if (state.session && state.session.mode === "study") return;
    ensureToday();
    state.stats.answered += 1;
    if (answer.correct) {
      state.stats.correct += 1;
      if (state.wrong[q.id]) delete state.wrong[q.id];
    } else {
      var rec = state.wrong[q.id] || { count: 0 };
      state.wrong[q.id] = {
        count: rec.count + 1,
        lastAt: Date.now(),
        lastAnswer: userAnswerText(q, answer)
      };
    }
    save();
  }

  function optionSeed(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function displayedOptions(q) {
    var opts = (q.options || []).slice();
    var canShuffle = state.settings.shuffleOptions &&
      (q.type === "single" || q.type === "multi") && opts.length > 1;
    if (!canShuffle) {
      return opts.map(function (opt) {
        return { opt: opt, displayKey: opt.key, origKey: opt.key };
      });
    }
    var seed = optionSeed(String((state.session && state.session.id) || "preview") + "|" + q.id);
    for (var i = opts.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      var j = seed % (i + 1);
      var tmp = opts[i];
      opts[i] = opts[j];
      opts[j] = tmp;
    }
    return opts.map(function (opt, index) {
      return {
        opt: opt,
        displayKey: "ABCDEFGH"[index] || String(index + 1),
        origKey: opt.key
      };
    });
  }

  function displayedKeyMap(q) {
    var map = {};
    displayedOptions(q).forEach(function (item, index) {
      map[item.displayKey] = item.origKey;
      map[String(index + 1)] = item.origKey;
    });
    return map;
  }

  function singleOptionsHtml(q, a, showAnswer) {
    var selected = a && a.value;
    return '<div class="options js-options">' + displayedOptions(q).map(function (item) {
      var opt = item.opt;
      var cls = "option";
      var mark = "";
      if (showAnswer) {
        if (opt.key === q.answer) {
          cls += " correct";
          mark = '<span class="option-mark good">✓</span>';
        } else if (selected === opt.key) {
          cls += " wrong";
          mark = '<span class="option-mark bad">✗</span>';
        }
      } else if (selected === opt.key) {
        cls += " selected";
      }
      return '<button class="' + cls + '" type="button" data-opt="' + opt.key + '"' + (showAnswer ? " disabled" : "") + ">" +
        '<span class="option-key">' + item.displayKey + "</span>" +
        (item.displayKey !== item.origKey ? '<span class="option-orig">原' + item.origKey + "</span>" : "") +
        '<span class="option-text">' + esc(opt.text) + "</span>" + mark +
        "</button>";
    }).join("") + "</div>";
  }

  function judgeOptionsHtml(q, a, showAnswer) {
    var selected = a && a.value;
    return '<div class="judge-grid">' + [{ key: "Y", text: "正确" }, { key: "N", text: "错误" }].map(function (opt) {
      var cls = "judge-btn";
      if (showAnswer) {
        if (opt.key === q.answer) cls += " correct";
        else if (selected === opt.key) cls += " wrong";
      } else if (selected === opt.key) {
        cls += " selected";
      }
      return '<button class="' + cls + '" type="button" data-opt="' + opt.key + '"' + (showAnswer ? " disabled" : "") + ">" + opt.text + "</button>";
    }).join("") + "</div>";
  }

  function multiOptionsHtml(q, a, showAnswer) {
    var selected = (a && (a.selected || String(a.value || "").split(""))) || [];
    return '<div class="options js-options">' + displayedOptions(q).map(function (item) {
      var opt = item.opt;
      var cls = "option";
      var mark = "";
      if (showAnswer) {
        if (String(q.answer).indexOf(opt.key) !== -1) {
          cls += " correct";
          mark = '<span class="option-mark good">✓</span>';
        } else if (selected.indexOf(opt.key) !== -1) {
          cls += " wrong";
          mark = '<span class="option-mark bad">✗</span>';
        }
      } else if (selected.indexOf(opt.key) !== -1) {
        cls += " selected";
      }
      return '<button class="' + cls + '" type="button" data-opt="' + opt.key + '"' + (showAnswer ? " disabled" : "") + ">" +
        '<span class="option-key">' + item.displayKey + "</span>" +
        (item.displayKey !== item.origKey ? '<span class="option-orig">原' + item.origKey + "</span>" : "") +
        '<span class="option-text">' + esc(opt.text) + "</span>" + mark +
        "</button>";
    }).join("") + "</div>";
  }

  function fillStemHtml(q, a, isStudy) {
    var values = (a && a.values) || [];
    var submitted = CORE.submitted(a);
    var html = '<div class="fill-stem">';
    (q.segments || []).forEach(function (seg) {
      if (seg.kind === "text") {
        html += esc(seg.text);
        return;
      }
      var i = seg.part;
      if (isStudy) {
        html += '<span class="blank-readonly">' + esc((q.answerParts || [])[i] || "") + "</span>";
      } else if (submitted) {
        var ok = a.parts ? !!a.parts[i] : false;
        html += '<span class="blank-readonly' + (ok ? "" : " bad") + '">' + esc(values[i] || "—") + "</span>";
      } else {
        html += '<input class="blank-input" type="text" data-part="' + i + '" value="' + esc(values[i] || "") + '" autocomplete="off" spellcheck="false" />';
      }
    });
    html += "</div>";
    return html;
  }

  function questionImagesHtml(q) {
    if (!q.images || !q.images.length) return "";
    return '<div class="q-images">' + q.images.map(function (src) {
      return '<img src="' + esc(src) + '" alt="题目配图" loading="lazy" />';
    }).join("") + "</div>";
  }

  function shortBodyHtml(q, a, isStudy) {
    var revealed = isStudy || !!(a && (a.revealed || a.submitted));
    var html = questionImagesHtml(q);
    if (!revealed) {
      html += '<div class="short-hint">先自己作答，再查看参考答案。</div>' +
        '<div class="short-actions"><button class="btn btn-primary" type="button" data-action="show-reference">查看参考答案</button></div>';
      return html;
    }
    html += '<div class="reference"><div class="reference-label">参考答案</div>' +
      '<div class="reference-body">' + esc(q.answer) + "</div></div>";
    if (isStudy || CORE.submitted(a)) return html;
    html += '<div class="short-actions"><span class="muted small">对照参考答案自评：</span>' +
      '<button class="btn btn-soft" type="button" data-action="short-correct">我答对了</button>' +
      '<button class="btn btn-ghost" type="button" data-action="short-wrong">我答错了</button></div>';
    return html;
  }

  function feedbackHtml(q, a, isStudy) {
    if (q.type === "short") {
      if (isStudy || !a || !a.submitted) return "";
      return '<div class="feedback ' + (a.correct ? "ok" : "no") + '">' +
        '<div class="feedback-line">' + (a.correct ? "已记为答对" : "已记为答错") + "</div>" +
        '<div class="answer-line">本题按自评计入统计；答错会进入错题本。</div>' +
        "</div>";
    }
    if (isStudy) {
      return '<div class="feedback"><div class="feedback-line">正确答案</div><div class="answer-line"><b>' + esc(correctDisplayText(q)) + "</b></div></div>";
    }
    if (!a || !a.submitted) return "";
    if (q.type === "fill") {
      var parts = a.parts || [];
      var partLine = parts.map(function (ok, i) {
        return "第 " + (i + 1) + " 空 " + (ok ? "✓" : "✗");
      }).join(" · ");
      return '<div class="feedback ' + (a.correct ? "ok" : "no") + '">' +
        '<div class="feedback-line">' + (a.correct ? "回答正确" : "回答错误") + "</div>" +
        (partLine ? '<div class="answer-line">' + partLine + "</div>" : "") +
        '<div class="answer-line">正确答案：<b>' + esc(correctDisplayText(q)) + "</b></div>" +
        (!a.correct ? '<div class="answer-line">你的答案：' + esc(userAnswerText(q, a)) + "</div>" : "") +
        "</div>";
    }
    return '<div class="feedback ' + (a.correct ? "ok" : "no") + '">' +
      '<div class="feedback-line">' + (a.correct ? "回答正确" : "回答错误") + "</div>" +
      (!a.correct ? '<div class="answer-line">正确答案：<b>' + esc(correctDisplayText(q)) + "</b></div>" : "") +
      (!a.correct && userAnswerText(q, a) ? '<div class="answer-line">你的答案：' + esc(userAnswerText(q, a)) + "</div>" : "") +
      "</div>";
  }

  function renderPractice() {
    var s = state.session;
    var q = currentQuestion();
    if (!s || !q) {
      history.replaceState(null, "", "#/home");
      render();
      return "";
    }
    markSeen(q);
    var a = currentAnswer();
    var isStudy = s.mode === "study";
    var showAnswer = isStudy || CORE.submitted(a);
    var showExplain = isStudy || !!(a && a.submitted);
    var fav = state.favorites.indexOf(q.id) !== -1;
    var pct = s.ids.length ? Math.round(((s.index + 1) / s.ids.length) * 100) : 0;

    var body = "";
    if (q.type === "single") body = singleOptionsHtml(q, a, showAnswer);
    else if (q.type === "judge") body = judgeOptionsHtml(q, a, showAnswer);
    else if (q.type === "multi") body = multiOptionsHtml(q, a, showAnswer);
    else if (q.type === "short") body = shortBodyHtml(q, a, isStudy);

    var actions = "";
    if (q.type === "multi" && !showAnswer) {
      var selected = (a && a.selected) || [];
      actions = '<div class="answer-actions"><button class="btn btn-primary" type="button" data-action="submit-multi"' + (selected.length ? "" : " disabled") + ">提交</button><span class=\"muted small\">可多选</span></div>";
    } else if (q.type === "fill" && !showAnswer) {
      actions = '<div class="answer-actions"><button class="btn btn-primary" type="button" data-action="check-fill">检查</button><span class="muted small">填完点检查</span></div>';
    }

    var questionTitle = q.type === "fill" ? fillStemHtml(q, a, isStudy) :
      '<h2 class="q-stem">' + esc(q.stem) + "</h2>";

    return '<div class="practice">' +
      '<div class="practice-bar">' +
        '<button class="icon-btn" type="button" data-action="back-home" aria-label="返回">←</button>' +
        '<div class="progress-wrap"><div class="progress-track"><div class="progress-bar" style="width:' + pct + '%"></div></div>' +
        '<span class="progress-text">' + (s.index + 1) + " / " + s.ids.length + "</span></div>" +
        '<div class="bar-actions">' +
          '<button class="icon-btn" type="button" data-action="font-sheet" title="字号">Aa</button>' +
          '<button class="icon-btn" type="button" data-action="cycle-theme" title="切换主题" data-theme-quick>' + (THEME_CHARS[state.settings.theme] || "日") + "</button>" +
          '<button class="icon-btn" type="button" data-action="sheet" title="答题卡">▦</button>' +
        "</div>" +
      "</div>" +
      '<section class="q-card">' +
        '<div class="q-meta"><span class="tag">' + CORE.typeLabel(q.type) + '</span><span class="tag tag-plain">' + esc(q.bank) + '</span>' +
        '<span class="q-index">第 ' + (s.index + 1) + " 题</span></div>" +
        questionTitle +
        body + actions +
        feedbackHtml(q, a, isStudy) +
        (showExplain ? explanationHtml(q, true) : "") +
      "</section>" +
      '<div class="q-actions">' +
        '<button class="btn btn-ghost" type="button" data-action="prev"' + (s.index === 0 ? " disabled" : "") + ">上一题</button>" +
        '<button class="btn btn-ghost btn-fav" type="button" data-action="fav">' + (fav ? "★ 已藏" : "☆ 收藏") + "</button>" +
        '<button class="btn btn-primary btn-next" type="button" data-action="next">' + (s.index === s.ids.length - 1 ? "完成" : "下一题") + "</button>" +
      "</div>" +
      "</div>";
  }

  function submitChoice(value) {
    var s = state.session;
    var q = currentQuestion();
    var a = currentAnswer();
    if (!s || !q) return;
    if (CORE.submitted(a) || s.mode === "study") return;
    var res = CORE.grade(q, { value: value });
    s.answers[q.id] = { value: value, submitted: true, correct: res.correct };
    afterAnswer(q, s.answers[q.id]);
    render();
    if (res.correct && state.settings.autoNext && s.index < s.ids.length - 1) {
      clearTimeout(autoNextTimer);
      autoNextTimer = setTimeout(function () { nextQuestion(); }, AUTO_NEXT_DELAY);
    }
  }

  function revealShortReference() {
    var s = state.session;
    var q = currentQuestion();
    var a = currentAnswer();
    if (!s || !q || q.type !== "short" || s.mode === "study" || CORE.submitted(a)) return;
    s.answers[q.id] = Object.assign({}, a || {}, { revealed: true });
    save();
    render();
  }

  function selfAssessShort(correct) {
    var s = state.session;
    var q = currentQuestion();
    var a = currentAnswer();
    if (!s || !q || q.type !== "short" || s.mode === "study" || CORE.submitted(a)) return;
    s.answers[q.id] = {
      revealed: true,
      submitted: true,
      correct: !!correct,
      value: correct ? "Y" : "N",
      selfLabel: correct ? "答对" : "答错"
    };
    afterAnswer(q, s.answers[q.id]);
    render();
  }

  function toggleMulti(key) {
    var s = state.session;
    var q = currentQuestion();
    var a = currentAnswer();
    if (!s || !q || q.type !== "multi" || s.mode === "study" || CORE.submitted(a)) return;
    var selected = (a && a.selected) ? a.selected.slice() : [];
    var idx = selected.indexOf(key);
    if (idx === -1) selected.push(key); else selected.splice(idx, 1);
    s.answers[q.id] = { selected: selected, submitted: false };
    save();
    render();
  }

  function submitMulti() {
    var s = state.session;
    var q = currentQuestion();
    var a = currentAnswer();
    if (!s || !q || q.type !== "multi" || s.mode === "study" || CORE.submitted(a)) return;
    var selected = (a && a.selected) || [];
    if (!selected.length) { toast("请先选择答案"); return; }
    var value = selected.slice().sort().join("");
    var res = CORE.grade(q, { value: value });
    s.answers[q.id] = { selected: selected, value: value, submitted: true, correct: res.correct };
    afterAnswer(q, s.answers[q.id]);
    render();
  }

  function checkFill() {
    var s = state.session;
    var q = currentQuestion();
    var a = currentAnswer();
    if (!s || !q || q.type !== "fill" || s.mode === "study" || CORE.submitted(a)) return;
    var inputs = document.querySelectorAll(".blank-input[data-part]");
    var values = [];
    inputs.forEach(function (inp) {
      values[Number(inp.dataset.part)] = inp.value;
    });
    if (!values.some(function (v) { return String(v || "").trim(); })) {
      toast("请先填写答案");
      return;
    }
    var res = CORE.grade(q, { values: values });
    s.answers[q.id] = { values: values, submitted: true, correct: res.correct, parts: res.parts };
    afterAnswer(q, s.answers[q.id]);
    render();
  }

  function prevQuestion() {
    var s = state.session;
    if (!s || s.index <= 0) return;
    s.index -= 1;
    save();
    render();
  }

  function nextQuestion() {
    var s = state.session;
    if (!s) return;
    if (s.index < s.ids.length - 1) {
      s.index += 1;
      save();
      render();
    } else {
      finishSession();
    }
  }

  function finishSession() {
    var s = state.session;
    if (!s) return;
    var graded = s.ids.filter(function (id) { return CORE.submitted(s.answers[id]); }).length;
    if (s.mode === "practice" && graded === 0) {
      openConfirm("还没有作答", "现在结束会显示 0 分，确定结束吗？", doFinish, "结束");
      return;
    }
    doFinish();
  }

  function doFinish() {
    var s = state.session;
    if (!s) return;
    s.finishedAt = Date.now();
    save();
    closeOverlay();
    navigate("result");
  }

  function toggleFavoriteCurrent() {
    var q = currentQuestion();
    if (!q) return;
    var idx = state.favorites.indexOf(q.id);
    if (idx === -1) {
      state.favorites.push(q.id);
      toast("已收藏");
    } else {
      state.favorites.splice(idx, 1);
      toast("已取消收藏");
    }
    save();
    render();
  }

  /* ---------------- 答题卡 ---------------- */

  function openAnswerSheet() {
    var s = state.session;
    if (!s) return;
    var answered = answeredCount(s);
    var cells = s.ids.map(function (id, i) {
      var q = BY_ID[id];
      var a = s.answers[id];
      var cls = "answer-cell";
      if (CORE.submitted(a)) cls += a.correct ? " correct" : " wrong";
      else if (a && CORE.answered(q, a)) cls += " answered";
      if (i === s.index) cls += " current";
      var star = state.favorites.indexOf(id) !== -1 ? '<span class="cell-star">★</span>' : "";
      return '<button class="' + cls + '" type="button" data-jump="' + i + '">' + (i + 1) + star + "</button>";
    }).join("");

    openOverlay(
      '<div class="sheet-head"><div><h2>答题卡</h2><div class="sheet-sub">已答 ' + answered + " / " + s.ids.length + "</div></div>" +
      '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
      '<div class="answer-grid">' + cells + "</div>" +
      '<div class="legend"><span><i class="correct"></i>答对</span><span><i class="wrong"></i>答错</span><span><i class="current"></i>当前</span><span>★ 收藏</span></div>' +
      '<div class="sheet-foot"><button class="btn btn-ghost btn-block" type="button" data-close>关闭</button></div>',
      "answer-sheet"
    );
  }

  function jumpTo(index) {
    var s = state.session;
    if (!s) return;
    var i = Number(index);
    if (i < 0 || i >= s.ids.length) return;
    s.index = i;
    save();
    closeOverlay();
    if (getRoute() !== "practice") {
      navigate("practice");
    } else {
      render();
    }
  }

  /* ---------------- 结果 ---------------- */

  function sessionWrongIds(s) {
    return s.ids.filter(function (id) {
      var a = s.answers[id];
      return a && a.submitted && !a.correct;
    });
  }

  function renderResult() {
    var s = state.session;
    if (!s) return "";
    var study = s.mode === "study";
    var total = s.ids.length;
    var correct = 0;
    var wrongIds = [];
    var answered = 0;
    s.ids.forEach(function (id) {
      var a = s.answers[id];
      if (a && a.submitted) {
        answered += 1;
        if (a.correct) correct += 1;
        else wrongIds.push(id);
      }
    });
    var seconds = Math.max(0, Math.round(((s.finishedAt || Date.now()) - s.startedAt) / 1000));
    var acc = total ? Math.round((correct / total) * 100) : 0;

    var review = "";
    if (!study && wrongIds.length) {
      review = '<section class="result-section"><h2>错题（' + wrongIds.length + "）</h2>" +
        '<div class="review-list">' + wrongIds.map(function (id) {
          var q = BY_ID[id];
          var a = s.answers[id];
          return '<div class="review-item"><div class="review-stem">' + esc(q.stem) + "</div>" +
            '<div class="review-answer">' + answerLabel(q) + '：<b>' + esc(CORE.correctText(q)) + "</b><br>你的答案：" + esc(userAnswerText(q, a)) + "</div></div>";
        }).join("") + "</div></section>";
    }

    var actions = "";
    if (!study) {
      actions = (wrongIds.length ? '<button class="btn btn-primary btn-lg" type="button" data-action="retry-wrong">重做错题</button>' : "") +
        '<button class="btn btn-ghost" type="button" data-action="new-session">再练一组</button>' +
        '<button class="btn btn-text" type="button" data-action="home">返回首页</button>';
    } else {
      actions = '<button class="btn btn-primary btn-lg" type="button" data-action="new-session">再背一组</button>' +
        '<button class="btn btn-text" type="button" data-action="home">返回首页</button>';
    }

    return '<div class="practice">' +
      '<div class="practice-bar">' +
        '<button class="icon-btn" type="button" data-action="home" aria-label="返回首页">←</button>' +
        '<div class="progress-wrap"><span class="progress-text">' + (study ? "背题完成" : "练习结果") + "</span></div>" +
        '<div class="bar-actions"><button class="icon-btn" type="button" data-action="font-sheet" title="字号">Aa</button>' +
        '<button class="icon-btn" type="button" data-action="cycle-theme" title="切换主题" data-theme-quick>' + (THEME_CHARS[state.settings.theme] || "日") + "</button></div>" +
      "</div>" +
      '<div class="result-card">' +
        '<div class="result-eyebrow">' + (study ? "背题" : "本次练习") + "</div>" +
        (study ? '<div class="result-score">' + total + ' <small>题</small></div><div class="result-sub">已全部看完 · 用时 ' + CORE.formatDuration(seconds) + "</div>" :
          '<div class="result-score">' + correct + " <small>/ " + total + '</small></div><div class="result-sub">正确率 ' + acc + "% · 用时 " + CORE.formatDuration(seconds) + "</div>" +
          '<div class="result-stats"><div><b class="good">' + correct + "</b><span>正确</span></div><div><b class=\"bad\">" + wrongIds.length + "</b><span>错误</span></div><div><b>" + (total - answered) + "</b><span>未答</span></div></div>") +
        '<div class="result-actions">' + actions + "</div>" +
      "</div>" + review +
      "</div>";
  }

  /* ---------------- 错题本 ---------------- */

  function listFilterOptions(ids, current) {
    var banks = {};
    ids.forEach(function (id) {
      var q = BY_ID[id];
      if (q) banks[q.bankId] = q.bank;
    });
    return '<option value="all"' + (current === "all" ? " selected" : "") + ">全部题库</option>" +
      Object.keys(banks).map(function (id) {
        return '<option value="' + id + '"' + (current === id ? " selected" : "") + ">" + esc(banks[id]) + "</option>";
      }).join("");
  }

  function filterIdsById(ids, filter) {
    return ids.filter(function (id) {
      var q = BY_ID[id];
      if (!q) return false;
      if (filter.bank !== "all" && q.bankId !== filter.bank) return false;
      if (filter.type !== "all" && q.type !== filter.type) return false;
      return true;
    });
  }

  function wrongItemHtml(id) {
    var q = BY_ID[id];
    var rec = state.wrong[id] || {};
    var search = (q.stem + " " + q.bank + " " + CORE.typeLabel(q.type)).toLowerCase();
    return '<div class="list-item" data-search="' + esc(search) + '">' +
      '<div class="list-meta"><span class="tag">' + CORE.typeLabel(q.type) + '</span><span class="tag tag-plain">' + esc(q.bank) + "</span>" +
      '<span class="small muted">错 ' + (rec.count || 1) + " 次</span></div>" +
      '<div class="list-stem">' + esc(q.stem) + "</div>" +
      '<div class="list-answer">' + answerLabel(q) + '：<b>' + esc(CORE.correctText(q)) + "</b>" +
      (rec.lastAnswer ? " · 上次：" + esc(rec.lastAnswer) : "") + "</div>" +
      explanationHtml(q, false) +
      '<div class="list-actions"><button class="btn btn-text" type="button" data-wrong-action="retry" data-id="' + id + '">重做本题</button>' +
      '<button class="btn btn-text" type="button" data-wrong-action="remove" data-id="' + id + '">移出错题本</button></div>' +
      "</div>";
  }

  function renderWrong() {
    var ids = Object.keys(state.wrong).filter(function (id) { return !!BY_ID[id]; })
      .sort(function (a, b) { return (state.wrong[b].lastAt || 0) - (state.wrong[a].lastAt || 0); });
    var filtered = filterIdsById(ids, ui.wrong);
    ui.currentWrongIds = filtered;

    var list = filtered.length ? '<div class="list">' + filtered.map(wrongItemHtml).join("") + "</div>" :
      '<div class="empty">暂无错题。答错的题会自动收进来。</div>';

    return '<div class="practice">' +
      '<div class="page-head"><div><h1>错题本</h1><p>' + ids.length + " 题 · 答对后自动移出</p></div>" +
      '<button class="btn btn-primary" type="button" data-action="retry-wrong-pool"' + (filtered.length ? "" : " disabled") + ">错题重做</button></div>" +
      '<div class="filter-row">' +
        '<input class="input" id="listSearch" type="search" placeholder="搜索题干" />' +
        '<select class="select" data-list-filter data-list="wrong" data-key="bank">' + listFilterOptions(ids, ui.wrong.bank) + "</select>" +
        '<select class="select" data-list-filter data-list="wrong" data-key="type">' +
          '<option value="all"' + (ui.wrong.type === "all" ? " selected" : "") + ">全部题型</option>" +
          TYPES.map(function (t) {
            return '<option value="' + t + '"' + (ui.wrong.type === t ? " selected" : "") + ">" + CORE.typeLabel(t) + "</option>";
          }).join("") +
        "</select>" +
      "</div>" + list +
      "</div>";
  }

  /* ---------------- 收藏 ---------------- */

  function favItemHtml(id) {
    var q = BY_ID[id];
    var search = (q.stem + " " + q.bank + " " + CORE.typeLabel(q.type)).toLowerCase();
    return '<div class="list-item" data-search="' + esc(search) + '">' +
      '<div class="list-meta"><span class="tag">' + CORE.typeLabel(q.type) + '</span><span class="tag tag-plain">' + esc(q.bank) + "</span></div>" +
      '<div class="list-stem">' + esc(q.stem) + "</div>" +
      '<div class="list-answer">' + answerLabel(q) + '：<b>' + esc(CORE.correctText(q)) + "</b></div>" +
      explanationHtml(q, false) +
      '<div class="list-actions"><button class="btn btn-text" type="button" data-fav-action="retry" data-id="' + id + '">重做</button>' +
      '<button class="btn btn-text" type="button" data-fav-action="remove" data-id="' + id + '">取消收藏</button></div>' +
      "</div>";
  }

  function renderFavorites() {
    var ids = state.favorites.filter(function (id) { return !!BY_ID[id]; });
    var filtered = filterIdsById(ids, ui.fav);
    ui.currentFavIds = filtered;

    var list = filtered.length ? '<div class="list">' + filtered.map(favItemHtml).join("") + "</div>" :
      '<div class="empty">暂无收藏。答题时点“收藏”即可加入。</div>';

    return '<div class="practice">' +
      '<div class="page-head"><div><h1>收藏</h1><p>' + ids.length + " 题</p></div>" +
      '<button class="btn btn-primary" type="button" data-action="retry-fav-pool"' + (filtered.length ? "" : " disabled") + ">刷收藏</button></div>" +
      '<div class="filter-row">' +
        '<input class="input" id="listSearch" type="search" placeholder="搜索题干" />' +
        '<select class="select" data-list-filter data-list="fav" data-key="bank">' + listFilterOptions(ids, ui.fav.bank) + "</select>" +
        '<select class="select" data-list-filter data-list="fav" data-key="type">' +
          '<option value="all"' + (ui.fav.type === "all" ? " selected" : "") + ">全部题型</option>" +
          TYPES.map(function (t) {
            return '<option value="' + t + '"' + (ui.fav.type === t ? " selected" : "") + ">" + CORE.typeLabel(t) + "</option>";
          }).join("") +
        "</select>" +
      "</div>" + list +
      "</div>";
  }

  /* ---------------- 设置 ---------------- */

  function renderSettings() {
    var today = state.stats;
    var explCount = ALL.filter(function (q) { return !!getExplanation(q); }).length;
    var explDesc = "在线时加载";
    if (explanationState === "loaded") explDesc = explCount + " / " + ALL.length + " 条";
    else if (explanationState === "loading") explDesc = "正在加载…";
    else if (explanationState === "offline") explDesc = "离线模式，不加载";
    else if (explanationState === "error") explDesc = "加载失败，联网后重试";
    return '<div class="settings">' +
      '<div class="page-head"><div><h1>设置</h1><p>刷题 · ' + BANK.total + " 题</p></div>" +
      '<button class="btn btn-ghost" type="button" data-action="home">返回</button></div>' +
      '<section class="settings-card">' +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">主题</div><div class="setting-desc">白天、夜间、护眼</div></div>' +
          '<div class="setting-control"><div class="theme-grid">' + themeCardsHtml() + "</div></div></div>" +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">字号</div><div class="setting-desc">题目和选项的文字大小</div></div>' +
          '<div class="setting-control"><div class="font-grid">' + fontCardsHtml() + "</div></div></div>" +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">答对自动下一题</div><div class="setting-desc">单选、判断答对后自动跳；大题不跳</div></div>' +
          '<div class="setting-control"><button class="toggle' + (state.settings.autoNext ? " on" : "") + '" type="button" data-action="toggle-auto-next" aria-label="答对自动下一题"></button></div></div>' +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">打乱选项</div><div class="setting-desc">单选、多选顺序随机；解析仍按原题字母</div></div>' +
          '<div class="setting-control"><button class="toggle' + (state.settings.shuffleOptions ? " on" : "") + '" type="button" data-action="toggle-shuffle" aria-label="打乱选项"></button></div></div>' +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">安装到桌面</div><div class="setting-desc">' + esc(installStatusText()) + '</div></div>' +
          '<div class="setting-control"><button class="btn btn-soft" type="button" data-action="install-app">' + esc(installButtonLabel()) + "</button></div></div>" +
      "</section>" +
      '<section class="settings-card">' +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">今日</div><div class="setting-desc">' + today.answered + " 题 · 正确率 " + accuracyText(today.answered, today.correct) + "</div></div></div>" +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">题库</div><div class="setting-desc">' + BANK.total + " 题 · 生成于 " + esc(String(BANK.generatedAt || "").slice(0, 10)) + "</div></div></div>" +
        '<div class="setting-row"><div class="setting-main"><div class="setting-title">AI 解析</div><div class="setting-desc">' + esc(explDesc) + "</div></div></div>" +
      "</section>" +
      '<section class="settings-card">' +
        '<div class="data-actions">' +
          '<button class="btn btn-soft" type="button" data-action="export">导出备份</button>' +
          '<button class="btn btn-soft" type="button" data-action="import">导入备份</button>' +
          '<button class="btn btn-danger" type="button" data-action="clear-records">清空记录</button>' +
        "</div>" +
        '<input type="file" id="importFile" accept="application/json,.json" hidden />' +
      "</section>" +
      '<p class="settings-foot">记录只保存在本机浏览器。AI 解析由模型生成与要点整理，仅供参考；答案以题库为准。导出备份可以在换电脑或清理浏览器后恢复。</p>' +
      "</div>";
  }

  /* ---------------- 导入导出 ---------------- */

  function exportData() {
    var payload = {
      app: "刷题",
      version: 2,
      exportedAt: new Date().toISOString(),
      data: state
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "刷题备份-" + todayKey() + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
    toast("已导出备份");
  }

  function bindImportFile() {
    var input = document.getElementById("importFile");
    if (!input) return;
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var parsed;
        try {
          parsed = JSON.parse(String(reader.result || "{}"));
        } catch (e) {
          toast("备份文件不是有效的 JSON");
          return;
        }
        openConfirm("导入备份？", "导入会替换当前练习进度、错题本、收藏和统计。", function () {
          state = normalizeState(parsed);
          applyTheme(state.settings.theme);
          applyFont(state.settings.font);
          save();
          closeOverlay();
          navigate("home");
          render();
          toast("已导入备份");
        }, "导入");
      };
      reader.readAsText(file, "utf-8");
    });
  }

  function clearRecords() {
    openConfirm("清空记录？", "会删除练习进度、错题本、收藏和统计；题库和主题设置不变。", function () {
      state.session = null;
      state.wrong = {};
      state.favorites = [];
      state.stats = { date: todayKey(), answered: 0, correct: 0 };
      state.seen = {};
      save();
      closeOverlay();
      navigate("home");
      render();
      toast("已清空记录");
    }, "清空", true);
  }

  /* ---------------- 事件 ---------------- */

  function getRoute() {
    var hash = (location.hash || "").replace(/^#\/?/, "");
    if (!hash) return "home";
    return ["home", "practice", "result", "wrong", "favorites", "settings", "search"].indexOf(hash) !== -1 ? hash : "home";
  }

  function navigate(route) {
    var hash = "#/" + route;
    if (location.hash === hash) {
      render();
    } else {
      location.hash = hash;
    }
  }

  function openFontSheet() {
    openOverlay(
      '<div class="sheet-head"><div><h2>字号</h2><div class="sheet-sub">题目和选项会按这个字号显示</div></div>' +
      '<button class="icon-btn" type="button" data-close aria-label="关闭">×</button></div>' +
      '<div class="field"><div class="font-grid">' + fontCardsHtml() + "</div></div>" +
      '<div class="sheet-foot"><button class="btn btn-ghost btn-block" type="button" data-close>完成</button></div>',
      "font-sheet"
    );
  }

  function handleChip(chip) {
    var group = chip.getAttribute("data-chip");
    var value = chip.getAttribute("data-value");
    if (!group) return;
    if (group === "bank") {
      ui.start.bank = value;
      if (ui.start.type !== "all" && typeCount(ui.start.bank, ui.start.type) === 0) ui.start.type = "all";
    } else if (group === "type") {
      ui.start.type = value;
    } else if (group === "count") {
      ui.start.count = value === "all" ? "all" : Number(value);
    } else if (group === "order") {
      ui.start.order = value;
    } else if (group === "mode") {
      ui.start.mode = value;
    }
    showStartSheet();
  }

  function handleAction(action, el) {
    var s = state.session;
    switch (action) {
      case "home":
      case "back-home":
        navigate("home");
        break;
      case "start-sheet":
        openStartSheet();
        break;
      case "resume":
        if (!s) { openStartSheet(); break; }
        navigate(s.finishedAt ? "result" : "practice");
        break;
      case "settings":
        navigate("settings");
        break;
      case "wrong":
        navigate("wrong");
        break;
      case "favorites":
        navigate("favorites");
        break;
      case "search":
        navigate("search");
        break;
      case "search-view":
        if (el) openSearchDetail(el.getAttribute("data-id"));
        break;
      case "search-practice":
        if (el) startFromIds([el.getAttribute("data-id")], "practice", { mode: "practice" });
        break;
      case "search-fav":
        if (el) toggleFavoriteId(el.getAttribute("data-id"));
        break;
      case "install-app":
        installApp();
        break;
      case "font-sheet":
        openFontSheet();
        break;
      case "cycle-theme":
        cycleTheme();
        break;
      case "prev":
        prevQuestion();
        break;
      case "next":
        nextQuestion();
        break;
      case "fav":
        toggleFavoriteCurrent();
        break;
      case "sheet":
        openAnswerSheet();
        break;
      case "submit-multi":
        submitMulti();
        break;
      case "check-fill":
        checkFill();
        break;
      case "show-reference":
        revealShortReference();
        break;
      case "short-correct":
        selfAssessShort(true);
        break;
      case "short-wrong":
        selfAssessShort(false);
        break;
      case "start-confirm":
        startFromSheet();
        break;
      case "retry-wrong":
        if (s) startFromIds(sessionWrongIds(s), "practice", { mode: "practice" });
        break;
      case "retry-wrong-pool":
        startFromIds(ui.currentWrongIds.slice(), "practice", { mode: "practice" });
        break;
      case "retry-fav-pool":
        startFromIds(ui.currentFavIds.slice(), "practice", { mode: "practice" });
        break;
      case "new-session":
        openStartSheet();
        break;
      case "toggle-auto-next":
        state.settings.autoNext = !state.settings.autoNext;
        state.settings.autoNextTouched = true;
        save();
        if (el) el.classList.toggle("on", state.settings.autoNext);
        break;
      case "toggle-shuffle":
        state.settings.shuffleOptions = !state.settings.shuffleOptions;
        save();
        if (el) el.classList.toggle("on", state.settings.shuffleOptions);
        break;
      case "export":
        exportData();
        break;
      case "import":
        var input = document.getElementById("importFile");
        if (input) input.click();
        break;
      case "clear-records":
        clearRecords();
        break;
      default:
        break;
    }
  }

  function handleGlobalClick(e) {
    var close = e.target.closest("[data-close]");
    if (close) {
      closeOverlay();
      return;
    }

    var confirmOk = e.target.closest("[data-confirm-ok]");
    if (confirmOk) {
      var fn = pendingConfirm;
      pendingConfirm = null;
      closeOverlay();
      if (fn) fn();
      return;
    }

    var chip = e.target.closest("[data-chip]");
    if (chip && !chip.disabled) {
      handleChip(chip);
      return;
    }

    var themeEl = e.target.closest("[data-theme-value]");
    if (themeEl) {
      setTheme(themeEl.getAttribute("data-theme-value"));
      return;
    }

    var fontEl = e.target.closest("[data-font-value]");
    if (fontEl) {
      setFont(fontEl.getAttribute("data-font-value"));
      return;
    }

    var jump = e.target.closest("[data-jump]");
    if (jump) {
      jumpTo(jump.getAttribute("data-jump"));
      return;
    }

    var actionEl = e.target.closest("[data-action]");
    if (actionEl && !actionEl.disabled) {
      handleAction(actionEl.getAttribute("data-action"), actionEl);
      return;
    }

    var opt = e.target.closest("[data-opt]");
    if (opt && getRoute() === "practice") {
      var q = currentQuestion();
      if (!q) return;
      if (q.type === "multi") toggleMulti(opt.getAttribute("data-opt"));
      else submitChoice(opt.getAttribute("data-opt"));
      return;
    }

    var bankEl = e.target.closest("[data-bank]");
    if (bankEl) {
      openStartSheet(bankEl.getAttribute("data-bank"));
      return;
    }

    var wrongAction = e.target.closest("[data-wrong-action]");
    if (wrongAction) {
      var wid = wrongAction.getAttribute("data-id");
      var wact = wrongAction.getAttribute("data-wrong-action");
      if (wact === "remove") {
        delete state.wrong[wid];
        save();
        render();
        toast("已移出错题本");
      } else if (wact === "retry") {
        startFromIds([wid], "practice", { mode: "practice" });
      }
      return;
    }

    var favAction = e.target.closest("[data-fav-action]");
    if (favAction) {
      var fid = favAction.getAttribute("data-id");
      var fact = favAction.getAttribute("data-fav-action");
      if (fact === "remove") {
        var idx = state.favorites.indexOf(fid);
        if (idx !== -1) state.favorites.splice(idx, 1);
        save();
        render();
        toast("已取消收藏");
      } else if (fact === "retry") {
        startFromIds([fid], "practice", { mode: "practice" });
      }
    }
  }

  function handleChange(e) {
    var el = e.target;
    if (el.matches("[data-list-filter]")) {
      var list = el.getAttribute("data-list");
      var key = el.getAttribute("data-key");
      if (ui[list]) ui[list][key] = el.value;
      render();
    }
  }

  function handleKey(e) {
    if (e.key === "Escape" && overlayRoot.querySelector(".sheet")) {
      closeOverlay();
      return;
    }
    if (overlayRoot.querySelector(".sheet")) return;
    if (e.key === "/" && getRoute() === "home" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      navigate("search");
      setTimeout(function () {
        var input = document.getElementById("searchInput");
        if (input) input.focus();
      }, 80);
      return;
    }
    if (getRoute() !== "practice") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    var target = e.target;
    var typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
    if (typing) return;

    var q = currentQuestion();
    if (!q) return;
    var key = e.key;
    var upper = key.toUpperCase();

    if (key === "ArrowLeft") {
      e.preventDefault();
      prevQuestion();
      return;
    }
    if (key === "ArrowRight") {
      e.preventDefault();
      nextQuestion();
      return;
    }
    if (upper === "F") {
      e.preventDefault();
      toggleFavoriteCurrent();
      return;
    }
    if (upper === "B") {
      e.preventDefault();
      openAnswerSheet();
      return;
    }

    if (state.session.mode === "study") return;

    if (q.type === "single") {
      var map = displayedKeyMap(q);
      if (map[upper]) {
        e.preventDefault();
        submitChoice(map[upper]);
      }
    } else if (q.type === "judge") {
      if (upper === "1" || upper === "Y" || upper === "T") {
        e.preventDefault();
        submitChoice("Y");
      } else if (upper === "2" || upper === "N") {
        e.preventDefault();
        submitChoice("N");
      }
    } else if (q.type === "multi") {
      var multiMap = displayedKeyMap(q);
      if (multiMap[upper]) {
        e.preventDefault();
        toggleMulti(multiMap[upper]);
      } else if (key === "Enter") {
        e.preventDefault();
        submitMulti();
      }
    } else if (q.type === "fill" && key === "Enter") {
      e.preventDefault();
      checkFill();
    }
  }

  function bindFillInputs() {
    var q = currentQuestion();
    if (!q || q.type !== "fill") return;
    var inputs = Array.prototype.slice.call(document.querySelectorAll(".blank-input[data-part]"));
    inputs.forEach(function (inp, idx) {
      inp.addEventListener("input", function () {
        var s = state.session;
        if (!s) return;
        var a = s.answers[q.id] || { values: [] };
        if (!Array.isArray(a.values)) a.values = [];
        a.values[Number(inp.dataset.part)] = inp.value;
        a.submitted = false;
        s.answers[q.id] = a;
        save();
      });
      inp.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        e.preventDefault();
        if (idx < inputs.length - 1) inputs[idx + 1].focus();
        else checkFill();
      });
    });
  }

  function bindListSearch() {
    var input = document.getElementById("listSearch");
    if (!input) return;
    input.addEventListener("input", function () {
      var q = input.value.trim().toLowerCase();
      document.querySelectorAll(".list-item").forEach(function (el) {
        el.hidden = !!q && (el.getAttribute("data-search") || "").indexOf(q) === -1;
      });
    });
  }

  function bindDynamic() {
    bindFillInputs();
    bindListSearch();
    bindSearchInput();
    bindImportFile();
  }

  function render() {
    ensureToday();
    clearTimeout(autoNextTimer);
    var route = getRoute();
    var s = state.session;
    if (route === "practice" && !s) {
      history.replaceState(null, "", "#/home");
      route = "home";
    }
    if (route === "result" && (!s || !s.finishedAt)) {
      history.replaceState(null, "", s ? "#/practice" : "#/home");
      route = s ? "practice" : "home";
    }

    var html = "";
    if (route === "home") {
      html = renderHome();
      document.title = "刷题";
    } else if (route === "practice") {
      html = renderPractice();
      document.title = "练习 · 刷题";
    } else if (route === "result") {
      html = renderResult();
      document.title = "结果 · 刷题";
    } else if (route === "wrong") {
      html = renderWrong();
      document.title = "错题本 · 刷题";
    } else if (route === "favorites") {
      html = renderFavorites();
      document.title = "收藏 · 刷题";
    } else if (route === "settings") {
      html = renderSettings();
      document.title = "设置 · 刷题";
    } else if (route === "search") {
      html = renderSearch();
      document.title = "搜题 · 刷题";
    }
    app.innerHTML = html;
    bindDynamic();

    if (route !== lastRoute) {
      window.scrollTo(0, 0);
      lastRoute = route;
    }
  }

  function init() {
    applyTheme(state.settings.theme || "light");
    applyFont(state.settings.font || "md");
    document.addEventListener("click", handleGlobalClick);
    document.addEventListener("change", handleChange);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("hashchange", function () {
      closeOverlay();
      render();
    });
    window.addEventListener("beforeinstallprompt", function (event) {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (getRoute() === "home" || getRoute() === "settings") render();
    });
    window.addEventListener("appinstalled", function () {
      deferredInstallPrompt = null;
      toast("已安装到桌面");
      if (getRoute() === "home" || getRoute() === "settings") render();
    });
    window.addEventListener("online", function () {
      if (explanationState === "offline" || explanationState === "error") loadExplanations();
    });
    if (!window.AI_EXPLANATIONS) {
      explanationState = canLoadExplanations() ? "idle" : "offline";
    } else {
      explanationState = "loaded";
    }
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register("./sw.js").catch(function (error) {
        console.warn("Service worker registration failed", error);
      });
    }
    if (!location.hash) history.replaceState(null, "", "#/home");
    render();
    if (explanationState === "idle") {
      setTimeout(loadExplanations, 30);
    }
  }

  // 供测试脚本调用
  window.__quiz = {
    state: function () { return state; },
    render: render,
    navigate: navigate,
    startSession: createSession,
    startFromIds: startFromIds,
    setTheme: setTheme,
    setFont: setFont,
    getRoute: getRoute,
    installHelp: showInstallHelp,
    installInfo: function () {
      return {
        standalone: isStandaloneMode(),
        ios: isIOSDevice(),
        android: isAndroidDevice(),
        wechat: isWeChatBrowser(),
        canPrompt: !!deferredInstallPrompt
      };
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
