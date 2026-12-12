/* Hết Cứu — chạy hoàn toàn trên trình duyệt, không cần máy chủ hay đăng nhập. */
(function () {
  "use strict";

  var QUESTION_FILE = "cau-hoi.csv";   // dùng khi không có mon-hoc.csv
  var SUBJECT_FILE = "mon-hoc.csv";    // danh sách môn: TenMon, File
  var SUBJECT_KEY = "webhoctap-mon";
  var STORE_KEY = "webhoctap-tien-do";
  var NEED_STREAK = 2; // câu đã từng sai phải đúng liên tiếp bấy nhiêu lần mới tính là thuộc
  var LETTERS = ["A", "B", "C", "D", "E", "F"];

  var bank = [];        // toàn bộ câu hỏi
  var subjects = [];    // danh sách môn từ mon-hoc.csv
  var quiz = null;      // phiên đang làm
  var timerId = null;
  var lastWrongIds = [];

  var $ = function (id) { return document.getElementById(id); };

  // ---------- Đọc file câu hỏi ----------

  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    var firstLine = text.split(/\r?\n/)[0] || "";
    var count = function (ch) { return firstLine.split(ch).length - 1; };
    var delim = [",", ";", "\t"].sort(function (a, b) { return count(b) - count(a); })[0];

    var rows = [], row = [], field = "", inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
        } else { field += c; }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === delim) {
        row.push(field); field = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else { field += c; }
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function normalizeHeader(h) {
    return String(h || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  var HEADER_ALIASES = {
    id: ["stt", "id", "so", "ma"],
    topic: ["chude", "topic", "chuong", "bai", "mon"],
    text: ["cauhoi", "noidung", "question"],
    answer: ["dapan", "dapandung", "answer"],
    explain: ["giaithich", "explanation", "ghichu"]
  };

  function rowsToQuestions(rows) {
    rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
    if (rows.length < 2) throw new Error("File không có câu hỏi nào.");
    var header = rows[0].map(normalizeHeader);
    var col = {};
    Object.keys(HEADER_ALIASES).forEach(function (key) {
      col[key] = header.findIndex(function (h) { return HEADER_ALIASES[key].indexOf(h) >= 0; });
    });
    var optCols = LETTERS.map(function (L) {
      return header.findIndex(function (h) { return h === L.toLowerCase() || h === "dapan" + L.toLowerCase() || h === "phuongan" + L.toLowerCase(); });
    });
    if (col.text < 0) throw new Error("Không tìm thấy cột “CauHoi”.");
    if (col.answer < 0) throw new Error("Không tìm thấy cột “DapAn”.");

    var list = [], problems = [];
    rows.slice(1).forEach(function (r, idx) {
      var lineNo = idx + 2;
      var get = function (i) { return i >= 0 && r[i] != null ? String(r[i]).trim() : ""; };
      var text = get(col.text);
      if (!text) return;
      var options = [];
      optCols.forEach(function (ci, k) {
        var v = get(ci);
        if (v !== "") options.push({ key: LETTERS[k], text: v });
      });
      var ans = get(col.answer).toUpperCase().replace(/[^A-F]/g, "").charAt(0);
      if (options.length < 2) { problems.push("dòng " + lineNo + " (ít hơn 2 phương án)"); return; }
      if (!options.some(function (o) { return o.key === ans; })) { problems.push("dòng " + lineNo + " (đáp án “" + get(col.answer) + "” không hợp lệ)"); return; }
      list.push({
        id: get(col.id) || String(lineNo),
        topic: get(col.topic) || "Chung",
        text: text,
        options: options,
        answer: ans,
        explain: get(col.explain)
      });
    });
    if (!list.length) throw new Error("Không có câu hỏi hợp lệ. " + problems.join("; "));
    // Khoá nhận diện câu hỏi để lưu tiến độ (đổi nội dung câu hỏi => coi như câu mới)
    list.forEach(function (q) { q.key = hash(q.text + "|" + q.answer); });
    list.problems = problems;
    return list;
  }

  function hash(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  function useBank(list, sourceName) {
    bank = list;
    var topics = Array.from(new Set(bank.map(function (q) { return q.topic; })));
    var sel = $("topic");
    sel.innerHTML = "";
    var all = document.createElement("option");
    all.value = ""; all.textContent = "Tất cả chủ đề (" + bank.length + " câu)";
    sel.appendChild(all);
    topics.forEach(function (t) {
      var o = document.createElement("option");
      o.value = t;
      o.textContent = t + " (" + bank.filter(function (q) { return q.topic === t; }).length + " câu)";
      sel.appendChild(o);
    });
    $("exam-count").value = Math.min(20, bank.length);
    var subjectSel = $("subject");
    var subjectName = subjectSel.selectedIndex >= 0 && subjectSel.value === sourceName
      ? subjectSel.options[subjectSel.selectedIndex].textContent : sourceName;
    var msg = subjectName + " · " + bank.length + " câu";
    if (list.problems && list.problems.length) msg += " · bỏ qua: " + list.problems.join("; ");
    $("load-status").textContent = msg;
    $("load-fallback").classList.add("hidden");
    setButtonsEnabled(true);
    renderTopicChips();
    markActiveSubject();
    refreshProgress();
  }

  // ---------- Thẻ môn học & nút chủ đề ----------

  var subjectInfo = {};   // file -> { count, keys }
  // Bộ icon SVG nét 2px (phong cách Lucide), dùng thay emoji
  var ICON_PATHS = {
    scale: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7l-3 7a3.5 3.5 0 0 0 6 0z"/><path d="M19 7l-3 7a3.5 3.5 0 0 0 6 0z"/><path d="M8 21h8"/>',
    brain: '<path d="M9.5 3A2.5 2.5 0 0 0 7 5.5v.1A3 3 0 0 0 4.5 10a3 3 0 0 0 .5 5.6V16a3 3 0 0 0 4.5 2.6A2.5 2.5 0 0 0 12 20V5.5A2.5 2.5 0 0 0 9.5 3z"/><path d="M14.5 3A2.5 2.5 0 0 1 17 5.5v.1A3 3 0 0 1 19.5 10a3 3 0 0 1-.5 5.6V16a3 3 0 0 1-4.5 2.6A2.5 2.5 0 0 1 12 20"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-7"/>',
    landmark: '<path d="M3 21h18"/><path d="M5 21V10"/><path d="M9.5 21V10"/><path d="M14.5 21V10"/><path d="M19 21V10"/><path d="M12 3l9 5H3z"/>',
    flag: '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
    book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    trophy: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/>'
  };
  function icon(name, size, filled) {
    return '<svg class="ico" viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) + '" fill="' + (filled ? "currentColor" : "none") +
      '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON_PATHS[name] + '</svg>';
  }
  var SUBJECT_ICONS = ["scale", "brain", "chart", "landmark", "flag", "book", "globe", "bulb"];

  function renderSubjectCards() {
    var box = $("subject-cards");
    box.innerHTML = "";
    subjects.forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "subject-card";
      b.dataset.file = s.file;
      b.setAttribute("aria-pressed", "false");
      var ic = document.createElement("span"); ic.className = "subject-icon"; ic.innerHTML = icon(SUBJECT_ICONS[i % SUBJECT_ICONS.length], 24);
      var body = document.createElement("span"); body.className = "subject-body";
      var nm = document.createElement("span"); nm.className = "subject-name"; nm.textContent = s.name;
      var meta = document.createElement("span"); meta.className = "subject-meta"; meta.textContent = "Đang đếm câu hỏi…";
      var bar = document.createElement("span"); bar.className = "mini-bar"; bar.appendChild(document.createElement("span"));
      body.appendChild(nm); body.appendChild(meta); body.appendChild(bar);
      var check = document.createElement("span"); check.className = "subject-check"; check.innerHTML = icon("check", 14);
      b.appendChild(ic); b.appendChild(body); b.appendChild(check);
      b.addEventListener("click", function () {
        $("view-home").classList.remove("picking");
        // lưới môn vừa thu lại nên cuộn về đầu bước 1 (ngay lập tức, tránh bị trôi khi trang co lại)
        requestAnimationFrame(function () { $("subject-field").scrollIntoView({ block: "start" }); });
        if ($("subject").value === s.file && bank.length) return;
        $("subject").value = s.file;
        $("subject").dispatchEvent(new Event("change"));
      });
      box.appendChild(b);
    });
    markActiveSubject();
  }

  function markActiveSubject() {
    var cur = $("subject").value;
    document.querySelectorAll(".subject-card").forEach(function (b) {
      var on = b.dataset.file === cur;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    updateChosen();
  }

  // Thanh "Đang học" thay cho lưới môn sau khi đã chọn
  function updateChosen() {
    var b = document.querySelector(".subject-card.active");
    if (!b) return;
    $("chosen-icon").innerHTML = b.querySelector(".subject-icon").innerHTML;
    $("chosen-name").textContent = b.querySelector(".subject-name").textContent;
    $("chosen-meta").textContent = b.querySelector(".subject-meta").textContent;
    $("chosen-bar").style.width = b.querySelector(".mini-bar > span").style.width || "0";
    var cs = getComputedStyle(b), box = document.querySelector(".subject-chosen");
    // Chỉ chép màu chính của môn; nền nhạt và viền do CSS tự tính theo giao diện sáng/tối
    box.style.setProperty("--sc", cs.getPropertyValue("--sc").trim());
  }
  $("change-subject").addEventListener("click", function () {
    $("view-home").classList.add("picking");
    $("subject-field").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  function updateSubjectMeta() {
    var p = loadProgress(), total = 0;
    document.querySelectorAll(".subject-card").forEach(function (b) {
      var info = subjectInfo[b.dataset.file];
      if (!info) return;
      var done = info.keys.filter(function (k) { return p[k] && p[k].mastered; }).length;
      b.querySelector(".subject-meta").textContent = info.count + " câu · đã thuộc " + done;
      b.querySelector(".mini-bar > span").style.width = (info.count ? 100 * done / info.count : 0) + "%";
    });
    Object.keys(subjectInfo).forEach(function (f) { total += subjectInfo[f].count; });
    $("stat-subjects").textContent = subjects.length || 1;
    if (total) $("stat-questions").textContent = total.toLocaleString("vi-VN");
    updateChosen();
  }

  function loadSubjectCounts() {
    subjects.forEach(function (s) {
      fetchText(s.file).then(function (t) {
        var list = rowsToQuestions(parseCSV(t));
        subjectInfo[s.file] = { count: list.length, keys: list.map(function (q) { return q.key; }) };
        updateSubjectMeta();
      }).catch(function () { /* bỏ qua */ });
    });
  }

  function renderTopicChips() {
    var box = $("topic-chips"), sel = $("topic");
    box.innerHTML = "";
    Array.prototype.forEach.call(sel.options, function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.setAttribute("role", "radio");
      var m = /^(.*) \((\d+) câu\)$/.exec(o.textContent);
      var label = document.createElement("span"); label.textContent = m ? m[1] : o.textContent;
      b.appendChild(label);
      if (m) { var n = document.createElement("span"); n.className = "chip-count"; n.textContent = m[2]; b.appendChild(n); }
      b.dataset.value = o.value;
      b.addEventListener("click", function () {
        sel.value = o.value;
        sel.dispatchEvent(new Event("change"));
      });
      box.appendChild(b);
    });
    markActiveTopic();
  }

  function markActiveTopic() {
    var cur = $("topic").value;
    document.querySelectorAll(".chip").forEach(function (b) {
      var on = b.dataset.value === cur;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    });
  }

  function setButtonsEnabled(on) {
    ["btn-practice", "btn-exam", "btn-reset"].forEach(function (id) { $(id).disabled = !on; });
  }

  function fetchText(file) {
    // "no-cache": trình duyệt hỏi máy chủ file có đổi không; không đổi thì dùng lại bản đã tải (đỡ tốn băng thông)
    return fetch(file, { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
  }

  function loadFile(file) {
    setButtonsEnabled(false);
    $("load-status").textContent = "Đang tải câu hỏi…";
    return fetchText(file)
      .then(function (t) { useBank(rowsToQuestions(parseCSV(t)), file); })
      .catch(function (err) {
        $("load-status").textContent = "Không tải được " + file + " (" + err.message + ").";
        $("load-fallback").classList.remove("hidden");
      });
  }

  // Đọc danh sách môn trong mon-hoc.csv (cột TenMon, File). Không có file này thì dùng cau-hoi.csv.
  function loadDefault() {
    fetchText(SUBJECT_FILE)
      .then(function (t) {
        var rows = parseCSV(t).filter(function (r) { return r.length >= 2 && String(r[1]).trim(); });
        var head = rows.shift().map(normalizeHeader);
        var iName = Math.max(0, head.indexOf("tenmon")), iFile = head.indexOf("file") >= 0 ? head.indexOf("file") : 1;
        subjects = rows.map(function (r) { return { name: String(r[iName]).trim(), file: String(r[iFile]).trim() }; });
        if (!subjects.length) throw new Error("trống");
        var sel = $("subject");
        sel.innerHTML = "";
        subjects.forEach(function (s) {
          var o = document.createElement("option");
          o.value = s.file; o.textContent = s.name;
          sel.appendChild(o);
        });
        var last = null;
        try { last = localStorage.getItem(SUBJECT_KEY); } catch (e) { /* bỏ qua */ }
        if (last && subjects.some(function (s) { return s.file === last; })) sel.value = last;
        $("subject-field").classList.toggle("hidden", subjects.length < 2);
        renderSubjectCards();
        loadSubjectCounts();
        loadFile(sel.value);
      })
      .catch(function () {
        $("subject-field").classList.add("hidden");
        $("stat-subjects").textContent = "1";
        loadFile(QUESTION_FILE);
      });
  }

  function saveSubject(file) {
    try { localStorage.setItem(SUBJECT_KEY, file); } catch (e) { /* bỏ qua */ }
  }
  $("subject").addEventListener("change", function () {
    saveSubject(this.value);
    loadFile(this.value);
  });

  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = function () { fail(new Error("không tải được thư viện đọc Excel (cần mạng)")); };
      document.head.appendChild(s);
    });
  }

  if ($("file-input")) $("file-input").addEventListener("change", function (e) {
    var file = e.target.files[0];
    if (!file) return;
    var isExcel = /\.xlsx?$/i.test(file.name);
    var reader = new FileReader();
    reader.onload = function () {
      var p = isExcel
        ? (window.XLSX ? Promise.resolve() : loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"))
            .then(function () {
              var wb = XLSX.read(reader.result, { type: "array" });
              var sheet = wb.Sheets[wb.SheetNames[0]];
              return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
            })
        : Promise.resolve(parseCSV(reader.result));
      p.then(function (rows) { useBank(rowsToQuestions(rows), file.name); })
        .catch(function (err) { toast("Không đọc được file: " + err.message); });
    };
    if (isExcel) reader.readAsArrayBuffer(file); else reader.readAsText(file, "utf-8");
  });

  // ---------- Lưu tiến độ ôn luyện ----------

  function loadProgress() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveProgress(p) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(p)); } catch (e) { /* trình duyệt chặn lưu: bỏ qua */ }
  }

  function currentPool() {
    var t = $("topic").value;
    return bank.filter(function (q) { return !t || q.topic === t; });
  }

  function refreshProgress() {
    var p = loadProgress();
    var pool = currentPool();
    var done = pool.filter(function (q) { return p[q.key] && p[q.key].mastered; }).length;
    $("practice-progress").textContent = "Đã thuộc " + done + "/" + pool.length + " câu";
    $("practice-bar").style.width = (pool.length ? 100 * done / pool.length : 0) + "%";
    updateSubjectMeta();
    updateModeMeta();
  }
  $("topic").addEventListener("change", function () {
    markActiveTopic();
    refreshProgress();
    $("exam-count").value = Math.min(20, currentPool().length);
  });

  $("btn-reset").addEventListener("click", function () {
    var pool = currentPool();
    if (!confirm("Xoá tiến độ của " + pool.length + " câu đang chọn và học lại từ đầu?")) return;
    var p = loadProgress();
    pool.forEach(function (q) { delete p[q.key]; });
    saveProgress(p);
    refreshProgress();
  });

  // ---------- Tiện ích ----------

  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var VIEWS = ["home", "browse", "docs", "exams", "quiz", "result"];
  var navFor = { home: "home", browse: "home", quiz: "home", result: "home", docs: "docs", exams: "exams" };

  function show(view) {
    VIEWS.forEach(function (v) { $("view-" + v).classList.toggle("hidden", v !== view); });
    document.querySelectorAll("[data-nav]").forEach(function (b) {
      b.classList.toggle("active", b.dataset.nav === navFor[view]);
    });
    window.scrollTo(0, 0);
    // Đang làm bài: ẩn thanh bên, đưa bài làm vào giữa cho tập trung
    document.body.classList.toggle("focus-mode", view === "quiz");
    if (view !== "quiz" && view !== "result") { stopTimer(); quiz = null; }
    if (view === "home") refreshProgress();
    if (view === "browse") renderBrowse();
    if (view === "docs") loadDocs();
    if (view === "exams") renderExams();
  }

  document.querySelectorAll("[data-go]").forEach(function (b) {
    b.addEventListener("click", function () {
      var target = b.dataset.go;
      closeMenu();
      if (target === "about") {
        var wantDonate = b.dataset.open === "donate";
        $("wm-donate").open = wantDonate;
        openWelcome();
        if (wantDonate) setTimeout(function () { $("wm-donate").scrollIntoView({ block: "start" }); }, 50);
        return;
      }
      if (quiz && quiz.mode === "exam" && !quiz.finished && !confirm("Thoát sẽ huỷ bài thi đang làm. Thoát?")) return;
      show(target);
    });
  });

  // ---------- Menu bên trái (trên điện thoại là menu trượt) ----------

  function closeMenu() {
    document.body.classList.remove("menu-open");
    $("sidebar-backdrop").classList.add("hidden");
    $("menu-btn").setAttribute("aria-expanded", "false");
  }
  // ---------- Giao diện sáng/tối ----------
  function applyTheme(t, save) {
    var dark = t === "dark";
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(dark));
      if (b.classList.contains("theme-btn")) b.setAttribute("aria-label", dark ? "Bật giao diện sáng" : "Bật giao diện tối");
      var l = b.querySelector(".theme-label"); if (l) l.textContent = dark ? "Giao diện sáng" : "Giao diện tối";
    });
    var m = $("meta-theme"); if (m) m.setAttribute("content", dark ? "#0f1422" : "#2563eb");
    if (save) { try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch (e) {} }
  }
  applyTheme(document.documentElement.getAttribute("data-theme"));
  document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
    b.addEventListener("click", function () {
      applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark", true);
    });
  });
  // Chưa tự chọn thì đi theo máy khi máy đổi sáng/tối
  if (window.matchMedia) {
    var mq = matchMedia("(prefers-color-scheme: dark)");
    var onSys = function (e) { var saved = null; try { saved = localStorage.getItem("theme"); } catch (er) {} if (!saved) applyTheme(e.matches ? "dark" : "light"); };
    if (mq.addEventListener) mq.addEventListener("change", onSys); else if (mq.addListener) mq.addListener(onSys);
  }

  $("menu-btn").addEventListener("click", function () {
    var open = !document.body.classList.contains("menu-open");
    document.body.classList.toggle("menu-open", open);
    $("sidebar-backdrop").classList.toggle("hidden", !open);
    $("menu-btn").setAttribute("aria-expanded", String(open));
  });
  $("sidebar-backdrop").addEventListener("click", closeMenu);

  // ---------- Thông báo chào mừng ----------

  var HIDE_WELCOME_KEY = "webhoctap-an-thong-bao";
  function openWelcome() {
    $("welcome").classList.remove("hidden");
    document.body.classList.add("modal-open");
    var vb = document.querySelector("#welcome .modal-body");
    if (vb) vb.scrollTop = 0;
    $("welcome-ok").focus();
  }
  function closeWelcome() {
    $("welcome").classList.add("hidden");
    document.body.classList.remove("modal-open");
    try {
      sessionStorage.setItem(HIDE_WELCOME_KEY, "1");
      if ($("welcome-hide").checked) localStorage.setItem(HIDE_WELCOME_KEY, "1");
      else localStorage.removeItem(HIDE_WELCOME_KEY);
    } catch (e) { /* bỏ qua */ }
  }
  $("welcome-ok").addEventListener("click", closeWelcome);
  $("welcome").addEventListener("click", function (e) { if (e.target === this) closeWelcome(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !$("welcome").classList.contains("hidden")) closeWelcome();
  });
  $("copy-bank").addEventListener("click", function () {
    var btn = this, no = $("bank-no").textContent.trim();
    var done = function () { btn.textContent = "Đã chép ✓"; setTimeout(function () { btn.textContent = "Sao chép"; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(no).then(done, function () { prompt("Số tài khoản:", no); });
    else prompt("Số tài khoản:", no);
  });
  (function () {
    var hidden = false;
    try { hidden = localStorage.getItem(HIDE_WELCOME_KEY) || sessionStorage.getItem(HIDE_WELCOME_KEY); } catch (e) { /* bỏ qua */ }
    try { $("welcome-hide").checked = !!localStorage.getItem(HIDE_WELCOME_KEY); } catch (e) { /* bỏ qua */ }
    if (!hidden) openWelcome();
  })();

  // ---------- Tài liệu & Đề thi (đọc từ tai-lieu.csv, de-thi.csv) ----------
  // Cột: Mon, Ten, MoTa, Link

  var listCache = {};
  function loadList(file) {
    if (listCache[file]) return listCache[file];
    listCache[file] = fetchText(file).then(function (t) {
      var rows = parseCSV(t).filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
      if (!rows.length) return [];
      var head = rows.shift().map(normalizeHeader);
      var col = function (names, d) {
        var i = head.findIndex(function (h) { return names.indexOf(h) >= 0; });
        return i >= 0 ? i : d;
      };
      var iMon = col(["mon", "monhoc"], 0), iTen = col(["ten", "tentailieu", "tende"], 1),
          iMo = col(["mota", "ghichu"], 2), iLink = col(["link", "duongdan", "file"], 3);
      return rows.map(function (r) {
        var g = function (i) { return String(r[i] == null ? "" : r[i]).trim(); };
        return { mon: g(iMon) || "Khác", ten: g(iTen), mota: g(iMo), link: g(iLink) };
      }).filter(function (x) { return x.ten; });
    }).catch(function () { return []; });
    return listCache[file];
  }

  function fileKind(link) {
    var m = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(link || "");
    var ext = m ? m[1].toLowerCase() : "";
    if (ext === "pdf") return "PDF";
    if (ext === "doc" || ext === "docx") return "Word";
    if (ext === "xls" || ext === "xlsx" || ext === "csv") return "Excel";
    if (ext === "ppt" || ext === "pptx") return "PowerPoint";
    if (/drive\.google|docs\.google/.test(link || "")) return "Drive";
    return "Link";
  }

  function renderList(box, items, emptyHtml) {
    box.innerHTML = "";
    if (!items.length) {
      var e = document.createElement("div");
      e.className = "card empty";
      e.innerHTML = emptyHtml;
      box.appendChild(e);
      return;
    }
    var groups = {};
    items.forEach(function (x) { (groups[x.mon] = groups[x.mon] || []).push(x); });
    Object.keys(groups).forEach(function (mon) {
      var h = document.createElement("h3");
      h.className = "group-title";
      h.textContent = mon + " (" + groups[mon].length + ")";
      box.appendChild(h);
      groups[mon].forEach(function (x) {
        var a = document.createElement(x.link ? "a" : "div");
        a.className = "card doc";
        if (x.link) { a.href = x.link; a.target = "_blank"; a.rel = "noopener"; }
        var kind = document.createElement("span");
        kind.className = "doc-kind";
        kind.textContent = fileKind(x.link);
        var body = document.createElement("div");
        body.className = "doc-body";
        var t = document.createElement("div"); t.className = "doc-title"; t.textContent = x.ten;
        body.appendChild(t);
        if (x.mota) { var d = document.createElement("div"); d.className = "doc-desc"; d.textContent = x.mota; body.appendChild(d); }
        var go = document.createElement("span");
        go.className = "doc-go"; go.textContent = x.link ? "Mở ↗" : "Sắp có";
        a.appendChild(kind); a.appendChild(body); a.appendChild(go);
        box.appendChild(a);
      });
    });
  }

  var EMPTY_DOCS = "<p><strong>Chưa có tài liệu nào.</strong></p><p class='muted'>Tài liệu sẽ được cập nhật sớm. Mỗi tài liệu là một dòng trong file <code>tai-lieu.csv</code> (cột Mon, Ten, MoTa, Link).</p>";
  var EMPTY_EXAMS = "<p><strong>Chưa có đề thi các năm.</strong></p><p class='muted'>Đề sẽ được cập nhật sớm. Trong lúc chờ, bạn dùng phần Thi thử nhanh ở trên nhé. Mỗi đề là một dòng trong file <code>de-thi.csv</code> (cột Mon, Ten, MoTa, Link).</p>";

  function loadDocs() {
    loadList("tai-lieu.csv").then(function (items) {
      var sel = $("docs-subject"), keep = sel.value;
      var mons = Array.from(new Set(items.map(function (x) { return x.mon; })));
      sel.innerHTML = "<option value=''>Tất cả môn</option>";
      mons.forEach(function (m) { var o = document.createElement("option"); o.value = o.textContent = m; sel.appendChild(o); });
      if (mons.indexOf(keep) >= 0) sel.value = keep;
      filterDocs(items);
    });
  }
  function filterDocs(items) {
    var q = normalizeHeader($("docs-search").value), mon = $("docs-subject").value;
    var shown = items.filter(function (x) {
      return (!mon || x.mon === mon) && (!q || normalizeHeader(x.ten + " " + x.mota + " " + x.mon).indexOf(q) >= 0);
    });
    renderList($("docs-list"), shown, items.length ? "<p><strong>Không tìm thấy tài liệu phù hợp.</strong></p><p class='muted'>Thử từ khoá khác hoặc chọn “Tất cả môn”.</p>" : EMPTY_DOCS);
  }
  ["input", "change"].forEach(function (ev) {
    $("docs-search").addEventListener(ev, function () { loadList("tai-lieu.csv").then(filterDocs); });
    $("docs-subject").addEventListener(ev, function () { loadList("tai-lieu.csv").then(filterDocs); });
  });

  var QUICK_PRESETS = [
    { label: "Đề ngắn", count: 20, minutes: 15 },
    { label: "Đề chuẩn", count: 40, minutes: 30 },
    { label: "Đề dài", count: 60, minutes: 45 }
  ];

  function renderExams() {
    var box = $("quick-exams");
    box.innerHTML = "";
    var list = subjects.length ? subjects : [{ name: "Ngân hàng câu hỏi hiện tại", file: null }];
    list.forEach(function (s) {
      var card = document.createElement("div");
      card.className = "card quick";
      var h = document.createElement("h3"); h.textContent = s.name; card.appendChild(h);
      var row = document.createElement("div"); row.className = "quick-row";
      QUICK_PRESETS.forEach(function (p) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "quick-btn";
        b.innerHTML = "<strong></strong><span></span>";
        b.firstChild.textContent = p.label;
        b.lastChild.textContent = p.count + " câu · " + p.minutes + " phút";
        b.addEventListener("click", function () { startQuickExam(s.file, p); });
        row.appendChild(b);
      });
      card.appendChild(row);
      box.appendChild(card);
    });
    loadList("de-thi.csv").then(function (items) { renderList($("exams-list"), items, EMPTY_EXAMS); });
  }

  function startQuickExam(file, preset) {
    var ready = file && $("subject").value !== file
      ? ($("subject").value = file, saveSubject(file), loadFile(file))
      : Promise.resolve();
    ready.then(function () {
      if (!bank.length) return;
      $("topic").value = "";
      $("exam-count").value = preset.count;
      $("exam-minutes").value = preset.minutes;
      $("btn-exam").click();
    });
  }

  // Mỗi lần hiện câu hỏi, đảo thứ tự phương án để không học thuộc vị trí
  function makeItem(q) {
    return { q: q, order: shuffle(q.options), picked: null };
  }

  // ---------- Ôn luyện ----------

  function startPractice(questions, opts) {
    opts = opts || {};
    var p = loadProgress();
    var pending = opts.all ? questions.slice() : questions.filter(function (q) { return !(p[q.key] && p[q.key].mastered); });
    if (!pending.length) {
      toast(opts.empty || "Bạn đã thuộc hết các câu này rồi! Bấm “Học lại từ đầu” nếu muốn ôn lại.");
      return;
    }
    quiz = {
      mode: "practice",
      title: opts.title || "Ôn luyện",
      queue: shuffle(pending).map(makeItem),
      total: pending.length,
      mastered: 0,
      streak: {},      // số lần đúng liên tiếp của câu từng sai
      everWrong: {},
      answered: false
    };
    setupQuizUI();
    renderPractice();
  }

  $("btn-practice").addEventListener("click", function () { startPractice(currentPool()); });

  function renderPractice() {
    var item = quiz.queue[0];
    quiz.answered = false;
    $("quiz-title").textContent = quiz.title;
    $("quiz-counter").textContent = "Đã thuộc " + quiz.mastered + "/" + quiz.total + " · còn " + quiz.queue.length + " lượt";
    $("quiz-bar").style.width = (100 * quiz.mastered / quiz.total) + "%";
    renderQuestion(item, function (key) { answerPractice(item, key); });
    $("btn-next").disabled = true;
    $("btn-next").textContent = "Câu tiếp →";
  }

  function answerPractice(item, key) {
    if (quiz.answered) return;
    quiz.answered = true;
    item.picked = key;
    var q = item.q, ok = key === q.answer;
    markOptions(item, true);

    quiz.queue.shift();
    var p = loadProgress();
    var e = p[q.key] || {};
    var note;
    if (ok) {
      if (!quiz.everWrong[q.key]) {
        quiz.mastered++;
        e.mastered = true; e.open = false; p[q.key] = e;
        note = "Chính xác!";
      } else {
        quiz.streak[q.key] = (quiz.streak[q.key] || 0) + 1;
        if (quiz.streak[q.key] >= NEED_STREAK) {
          quiz.mastered++;
          e.mastered = true; e.open = false; p[q.key] = e;
          note = "Chính xác!\nCâu này bạn đã thuộc.";
        } else {
          insertLater(item.q, 5);
          note = "Chính xác!\nCâu này sẽ được hỏi lại thêm " + (NEED_STREAK - quiz.streak[q.key]) + " lần nữa cho chắc.";
        }
      }
    } else {
      quiz.everWrong[q.key] = true;
      quiz.streak[q.key] = 0;
      e.mastered = false; e.open = true; e.wrong = (e.wrong || 0) + 1; p[q.key] = e;
      insertLater(item.q, 0); // làm lại ngay câu vừa sai (đáp án được xáo lại)
      note = "Chưa đúng!\nĐáp án đúng: " + optionLabel(item, q.answer).replace(/[.\s]+$/, "") + "\nĐáp án đã được xáo lại, làm lại ngay câu này nhé.";
    }
    saveProgress(p);
    showFeedback(ok, note, q.explain);

    $("quiz-counter").textContent = "Đã thuộc " + quiz.mastered + "/" + quiz.total + " · còn " + quiz.queue.length + " lượt";
    $("quiz-bar").style.width = (100 * quiz.mastered / quiz.total) + "%";
    $("btn-next").disabled = false;
    if (!quiz.queue.length) $("btn-next").textContent = "Xem kết quả";
    else if (!ok) $("btn-next").textContent = "Làm lại câu này ↻";
    $("btn-next").focus();
  }

  function insertLater(q, gap) {
    // Chèn lại sau vài câu; nếu hàng đợi ngắn thì đặt cuối
    var pos = Math.min(gap, quiz.queue.length);
    quiz.queue.splice(pos, 0, makeItem(q));
  }

  function finishPractice() {
    show("result");
    $("result-label").textContent = "Hoàn thành · " + quiz.title;
    $("result-score").textContent = quiz.total + "/" + quiz.total;
    var wrongCount = Object.keys(quiz.everWrong).length;
    showMeme("cao"); showDonate("Thuộc hết rồi, giỏi quá!");
    $("result-detail").textContent = "Bạn đã thuộc tất cả câu trong lượt này. Số câu từng làm sai: " + wrongCount + ".";
    $("btn-review-wrong").classList.add("hidden");
    $("review-heading").classList.add("hidden");
    $("result-list").innerHTML = "";
  }

  // ---------- Thi thử ----------

  $("btn-exam").addEventListener("click", function () {
    var pool = currentPool();
    var n = Math.max(1, Math.min(parseInt($("exam-count").value, 10) || pool.length, pool.length));
    var minutes = Math.max(0, parseFloat($("exam-minutes").value) || 0);
    quiz = {
      mode: "exam",
      items: shuffle(pool).slice(0, n).map(makeItem),
      index: 0,
      finished: false,
      endAt: minutes ? Date.now() + minutes * 60000 : 0
    };
    setupQuizUI();
    buildExamNav();
    renderExam();
    if (quiz.endAt) startTimer();
  });

  function renderExam() {
    var item = quiz.items[quiz.index];
    var answeredCount = quiz.items.filter(function (it) { return it.picked; }).length;
    $("quiz-title").textContent = "Thi thử";
    $("quiz-counter").textContent = "Câu " + (quiz.index + 1) + "/" + quiz.items.length + " · đã làm " + answeredCount;
    $("quiz-bar").style.width = (100 * answeredCount / quiz.items.length) + "%";
    renderQuestion(item, function (key) {
      item.picked = key;
      markOptions(item, false);
      updateExamNav();
      var c = quiz.items.filter(function (it) { return it.picked; }).length;
      $("quiz-counter").textContent = "Câu " + (quiz.index + 1) + "/" + quiz.items.length + " · đã làm " + c;
      $("quiz-bar").style.width = (100 * c / quiz.items.length) + "%";
    });
    markOptions(item, false);
    $("btn-prev").disabled = quiz.index === 0;
    $("btn-next").disabled = quiz.index === quiz.items.length - 1;
    $("btn-next").textContent = "Câu tiếp →";
    updateExamNav();
  }

  function buildExamNav() {
    var nav = $("exam-nav");
    nav.innerHTML = "";
    quiz.items.forEach(function (_, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = i + 1;
      b.addEventListener("click", function () { quiz.index = i; renderExam(); });
      nav.appendChild(b);
    });
  }
  function updateExamNav() {
    Array.prototype.forEach.call($("exam-nav").children, function (b, i) {
      b.classList.toggle("done", !!quiz.items[i].picked);
      b.classList.toggle("current", i === quiz.index);
    });
  }

  function startTimer() {
    stopTimer();
    var el = $("quiz-timer");
    var tick = function () {
      var left = Math.max(0, quiz.endAt - Date.now());
      var s = Math.ceil(left / 1000);
      el.innerHTML = icon("clock", 18) + "<span>" + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "</span>";
      if (quiz.mode === "speed") $("quiz-bar").style.width = (100 * left / 60000) + "%";
      el.classList.toggle("low", s <= (quiz.mode === "speed" ? 10 : 60));
      if (left <= 0) {
        stopTimer();
        if (quiz.mode === "speed") { finishGame(); return; }
        finishExam(); toast("Hết giờ! Bài làm đã được nộp tự động.");
      }
    };
    tick();
    timerId = setInterval(tick, 500);
  }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }

  $("btn-submit").addEventListener("click", function () {
    var left = quiz.items.filter(function (it) { return !it.picked; }).length;
    if (left && !confirm("Bạn còn " + left + " câu chưa làm. Vẫn nộp bài?")) return;
    finishExam();
  });

  // Meme "chưa bao giờ thua": hiện khi làm bài tệ
  // Meme màn kết quả theo mức điểm: cao = mèo ồ, giữa = Chị Liễu, thấp = toang rồi
  var RESULT_MEMES = {
    cao: { src: "img/meme-cao.jpg", alt: "Meme: mèo trắng tròn mắt ngạc nhiên", cap: "Ồ… điểm cao vậy luôn hả?" },
    giua: { src: "img/meme-thua.jpg", alt: "Meme: bộ xương mặc áo đỏ giơ hai khẩu súng giữa biển lửa", cap: "“Chị Liễu thắng rồi đấy, nhưng em chưa bao giờ thua.”" },
    toang: { src: "img/meme-toang.jpg", alt: "Meme: chàng trai đứng trong bóng tối, chữ “Toang rồi!”", cap: "Không sao, ôn lại câu sai rồi thi lại nhé!" }
  };
  function showMeme(kind) {
    var m = $("result-meme"), d = kind && RESULT_MEMES[kind];
    if (!m) return;
    m.classList.toggle("hidden", !d);
    if (!d) return;
    $("result-meme-img").src = d.src; $("result-meme-img").alt = d.alt;
    $("result-meme-cap").textContent = d.cap;
  }
  function memeForRate(r) { return r >= 0.8 ? "cao" : r >= 0.4 ? "giua" : "toang"; }
  // Thẻ "Mời trà sữa": chỉ hiện lúc người học đang vui (điểm cao, kỷ lục mới, thuộc hết)
  function showDonate(title) {
    $("result-donate").classList.toggle("hidden", !title);
    if (title) $("donate-title").textContent = title;
  }

  // ---------- Quỹ duy trì web (đọc quy.csv: MucTieu, DaNhan, TieuDe) ----------
  // Số tiền đã nhận = DaNhan trong quy.csv (tiền ẩn danh) + tổng tiền trong ung-ho.csv
  var vnd = function (n) { return n.toLocaleString("vi-VN") + "đ"; };
  var getCsv = function (f) {
    return fetch(f, { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.text() : ""; })
      .then(function (t) { return t.replace(/^﻿/, "").trim().split(/\r?\n/).slice(1).filter(function (l) { return l.trim(); }); })
      .catch(function () { return []; });
  };
  Promise.all([getCsv("quy.csv"), getCsv("ung-ho.csv")]).then(function (res) {
    // Người ủng hộ: Ten, SoTien, LoiNhan (tên do người ủng hộ đồng ý công khai)
    var donors = res[1].map(function (l) {
      var c = l.split(",");
      return { name: (c[0] || "").trim(), amount: parseInt((c[1] || "").replace(/\D/g, ""), 10) || 0, note: c.slice(2).join(",").trim() };
    }).filter(function (d) { return d.name; });
    var donorSum = donors.reduce(function (s, d) { return s + d.amount; }, 0);

    var c = (res[0][0] || "").split(","), goal = parseInt(c[0], 10), fund = null;
    if (goal > 0) {
      var got = (parseInt(c[1], 10) || 0) + donorSum;
      var title = c.slice(2).join(",").trim() || "Quỹ duy trì web";
      fund = { title: title, got: got, goal: goal };
      document.querySelectorAll(".fund").forEach(function (f) {
        f.querySelector(".fund-title").textContent = title;
        f.querySelector(".fund-num").textContent = vnd(got) + " / " + vnd(goal);
        f.querySelector(".fund-bar > span").style.width = Math.min(100, Math.max(2, got / goal * 100)) + "%";
        f.classList.remove("hidden");
      });
    }
    renderThanks(donors, fund);
  });

  // Dải chữ chạy tri ân: mới nhất lên đầu, nhân đôi nội dung để chạy vòng liền mạch
  function renderThanks(donors, fund) {
    var run = $("thanks-run"), box = $("thanks");
    if (!run || !box) return;
    var items = donors.slice().reverse().map(function (d) {
      var el = document.createElement("span"); el.className = "thanks-item";
      var b = document.createElement("b"); b.textContent = d.name; el.appendChild(b);
      if (d.amount) { var m = document.createElement("em"); m.textContent = vnd(d.amount); el.appendChild(m); }
      if (d.note) { var n = document.createElement("i"); n.textContent = "“" + d.note + "”"; el.appendChild(n); }
      return el;
    });
    var hasFund = fund && fund.got > 0;
    // Chưa có ai ủng hộ (kể cả ẩn danh) thì ẩn hẳn dải chữ cho đỡ rối mắt
    if (!items.length && !hasFund) { box.classList.add("hidden"); return; }
    if (items.length) {
      var t = document.createElement("span"); t.className = "thanks-item";
      t.textContent = "Cảm ơn " + donors.length + " bạn đã ủng hộ web 💛"; items.unshift(t);
    }
    // Tiến độ quỹ chạy đầu tiên: "Quỹ duy trì web 2027: 70.000đ / 200.000đ (35%)"
    if (hasFund) {
      var pct = Math.min(100, Math.round(fund.got / fund.goal * 100));
      var fp = document.createElement("span"); fp.className = "thanks-item thanks-fund";
      var fb = document.createElement("b"); fb.textContent = fund.title + ":"; fp.appendChild(fb);
      var fe = document.createElement("em"); fe.textContent = vnd(fund.got) + " / " + vnd(fund.goal); fp.appendChild(fe);
      var bar = document.createElement("span"); bar.className = "thanks-mini"; bar.setAttribute("aria-hidden", "true");
      var fill = document.createElement("span"); fill.style.width = Math.max(4, pct) + "%"; bar.appendChild(fill); fp.appendChild(bar);
      var fpct = document.createElement("span"); fpct.textContent = pct >= 100 ? "đủ rồi, cảm ơn mọi người! 🎉" : pct + "%"; fp.appendChild(fpct);
      items.unshift(fp);
    }
    var group = document.createElement("span"); group.className = "thanks-group";
    items.forEach(function (it) { group.appendChild(it); });
    run.innerHTML = "";
    run.appendChild(group);
    // Danh sách ngắn thì lặp lại cho kín bề ngang, để chữ chạy liền không bị khoảng trống
    box.classList.remove("hidden");
    var need = run.parentNode.clientWidth || window.innerWidth;
    for (var k = 0; k < 20 && group.scrollWidth < need; k++) {
      items.forEach(function (it) { group.appendChild(it.cloneNode(true)); });
    }
    run.appendChild(group.cloneNode(true)).setAttribute("aria-hidden", "true");
    // Tốc độ chậm, đều nhau bất kể danh sách dài ngắn: khoảng 40px mỗi giây
    box.classList.remove("hidden");
    run.style.animationDuration = Math.max(20, group.scrollWidth / 40) + "s";
  }

  function finishExam() {
    if (!quiz || quiz.finished) return;
    quiz.finished = true;
    stopTimer();
    var items = quiz.items;
    var correct = items.filter(function (it) { return it.picked === it.q.answer; }).length;
    lastWrongIds = items.filter(function (it) { return it.picked !== it.q.answer; }).map(function (it) { return it.q; });
    lastWrongIds.forEach(function (q) { recordAnswer(q, false); });

    show("result");
    $("result-label").textContent = "Kết quả thi thử";
    $("result-score").textContent = (Math.round(correct / items.length * 100) / 10).toString().replace(".", ",") + " điểm";
    $("result-detail").textContent = "Đúng " + correct + "/" + items.length + " câu.";
    showMeme(memeForRate(correct / items.length)); showDonate(correct / items.length >= 0.8 ? "Điểm đẹp quá!" : "");
    $("btn-review-wrong").classList.toggle("hidden", lastWrongIds.length === 0);
    $("review-heading").classList.remove("hidden");
    $("review-heading").textContent = "Xem lại bài làm";

    var list = $("result-list");
    list.innerHTML = "";
    items.forEach(function (it, i) {
      var ok = it.picked === it.q.answer;
      var d = document.createElement("div");
      d.className = "card review-item " + (ok ? "ok" : "bad");
      addP(d, "Câu " + (i + 1) + ". " + it.q.text, "strong");
      addP(d, "Bạn chọn: " + (it.picked ? optionText(it.q, it.picked) : "(bỏ trống)") + (ok ? " ✔" : " ✘"));
      if (!ok) addP(d, "Đáp án đúng: " + optionText(it.q, it.q.answer));
      if (it.q.explain) addP(d, it.q.explain, "muted");
      list.appendChild(d);
    });
  }

  function addP(parent, text, cls) {
    var p = document.createElement("p");
    if (cls === "strong") { var b = document.createElement("strong"); b.textContent = text; p.appendChild(b); }
    else { p.textContent = text; if (cls) p.className = cls; }
    parent.appendChild(p);
  }

  $("btn-review-wrong").addEventListener("click", function () {
    var p = loadProgress();
    lastWrongIds.forEach(function (q) { if (p[q.key]) p[q.key].mastered = false; });
    saveProgress(p);
    startPractice(lastWrongIds);
  });

  // ---------- Hiển thị câu hỏi (dùng chung) ----------

  function setupQuizUI() {
    var m = quiz.mode, exam = m === "exam";
    $("btn-prev").classList.toggle("hidden", !exam);
    $("btn-submit").classList.toggle("hidden", !exam);
    $("exam-nav").classList.toggle("hidden", !exam);
    $("quiz-timer").classList.toggle("hidden", !quiz.endAt);
    $("quiz-lives").classList.toggle("hidden", m !== "survival");
    $("btn-next").classList.toggle("hidden", m === "speed" || m === "survival" || m === "flash");
    ["btn-flip", "btn-forgot", "btn-remember"].forEach(function (id) { $(id).classList.add("hidden"); });
    show("quiz");
  }

  function renderQuestion(item, onPick) {
    quiz.current = item;
    updateStar();
    $("q-options").classList.remove("muted-options");
    $("q-topic").textContent = item.q.topic;
    $("q-text").textContent = item.q.text;
    $("q-feedback").className = "feedback hidden";
    var box = $("q-options");
    box.innerHTML = "";
    item.order.forEach(function (opt, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "option";
      b.dataset.key = opt.key;
      var k = document.createElement("span"); k.className = "key"; k.textContent = LETTERS[i];
      var t = document.createElement("span"); t.textContent = opt.text;
      b.appendChild(k); b.appendChild(t);
      b.addEventListener("click", function () { onPick(opt.key); });
      box.appendChild(b);
    });
  }

  function markOptions(item, reveal) {
    Array.prototype.forEach.call($("q-options").children, function (b) {
      var key = b.dataset.key;
      b.classList.toggle("picked", !reveal && key === item.picked);
      if (reveal) {
        b.disabled = true;
        if (key === item.q.answer) b.classList.add("correct");
        else if (key === item.picked) b.classList.add("wrong");
      }
    });
  }

  // Nhãn theo thứ tự đang hiển thị (vì phương án đã bị đảo)
  function optionLabel(item, key) {
    var i = item.order.findIndex(function (o) { return o.key === key; });
    return LETTERS[i] + ". " + item.order[i].text;
  }
  function optionText(q, key) {
    var o = q.options.find(function (x) { return x.key === key; });
    return o ? o.text : key;
  }

  // Meme sau mỗi câu: ảnh trong img/meme (dung-1..6, sai-1..9), không lặp lại ảnh vừa hiện
  var MEME_COUNT = { dung: 6, sai: 9 }, lastMeme = "";
  function pickMeme(ok) {
    var kind = ok ? "dung" : "sai", src;
    do { src = "img/meme/" + kind + "-" + (1 + Math.floor(Math.random() * MEME_COUNT[kind])) + ".jpg"; }
    while (src === lastMeme && MEME_COUNT[kind] > 1);
    lastMeme = src;
    return src;
  }

  function showFeedback(ok, note, explain) {
    var fb = $("q-feedback");
    fb.className = "feedback " + (ok ? "ok" : "bad");
    fb.innerHTML = "";
    if (quiz && (quiz.mode === "practice" || (quiz.mode === "survival" && !ok))) {
      var img = document.createElement("img");
      img.className = "fb-meme"; img.alt = ""; img.src = pickMeme(ok);
      img.onerror = function () { img.remove(); };
      fb.classList.add("has-meme"); fb.appendChild(img);
    }
    // Dòng đầu là tiêu đề to, các dòng sau tách riêng cho dễ đọc
    var txt = document.createElement("div"); txt.className = "fb-text";
    String(note).split("\n").forEach(function (line, i) {
      var el = document.createElement(i === 0 ? "strong" : "div");
      el.className = i === 0 ? "fb-title" : (/^Đáp án/.test(line) ? "fb-answer" : "fb-line");
      el.textContent = line; txt.appendChild(el);
    });
    fb.appendChild(txt);
    if (explain) {
      var e = document.createElement("div"); e.className = "explain";
      e.innerHTML = icon("bulb", 18) + "<span></span>"; e.lastChild.textContent = explain; fb.appendChild(e);
    }
    // Màn thấp thì cuộn nhẹ cho thấy phần đáp án, nút "Câu tiếp" đã dính sẵn ở đáy
    var r = fb.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 100) {
      var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      fb.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    }
  }

  $("btn-next").addEventListener("click", function () {
    if (!quiz) return;
    if (quiz.mode === "practice") {
      if (!quiz.answered) return;
      if (quiz.queue.length) renderPractice(); else finishPractice();
    } else if (quiz.mode === "exam" && quiz.index < quiz.items.length - 1) { quiz.index++; renderExam(); }
  });
  $("btn-prev").addEventListener("click", function () {
    if (quiz && quiz.mode === "exam" && quiz.index > 0) { quiz.index--; renderExam(); }
  });
  $("btn-quit").addEventListener("click", function () {
    if (quiz && quiz.mode === "exam" && !confirm("Thoát sẽ huỷ bài thi đang làm. Thoát?")) return;
    if (quiz && (quiz.mode === "speed" || quiz.mode === "survival") && !quiz.finished && quiz.correct > 0) { finishGame(); return; }
    show("home");
  });

  // Phím tắt: 1–6 hoặc A–F để chọn, Enter để sang câu tiếp
  document.addEventListener("keydown", function (e) {
    if (!quiz || $("view-quiz").classList.contains("hidden") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (quiz.mode === "flash") {
      if (!quiz.revealed && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); flipCard(); return; }
      if (quiz.revealed && (e.key === "ArrowRight" || e.key === "Enter")) { e.preventDefault(); rateCard(true); return; }
      if (quiz.revealed && e.key === "ArrowLeft") { e.preventDefault(); rateCard(false); return; }
    }
    var idx = "123456".indexOf(e.key);
    if (idx < 0) idx = "abcdef".indexOf(e.key.toLowerCase());
    var btns = $("q-options").children;
    if (idx >= 0 && idx < btns.length && !btns[idx].disabled) { btns[idx].click(); return; }
    if (e.key === "Enter" && !$("btn-next").disabled) { e.preventDefault(); $("btn-next").click(); }
  });

  window.addEventListener("beforeunload", function (e) {
    if (quiz && quiz.mode === "exam" && !quiz.finished) { e.preventDefault(); e.returnValue = ""; }
  });

  // ======================================================
  //  CÁC KIỂU ÔN THÊM
  // ======================================================

  // ---------- Đánh dấu, câu sai, kỷ lục ----------
  var STAR_KEY = "webhoctap-danh-dau", RECORD_KEY = "webhoctap-ky-luc";
  function loadJSON(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } }
  function isOpen(e) { return !!e && (e.open !== undefined ? e.open : (e.wrong > 0 && !e.mastered)); }

  // Ghi nhận câu trả lời sai ở mọi chế độ để đưa vào "Ôn câu sai"
  function recordAnswer(q, ok) {
    if (ok) return;
    var p = loadProgress(), e = p[q.key] || {};
    e.wrong = (e.wrong || 0) + 1; e.open = true; e.mastered = false;
    p[q.key] = e; saveProgress(p);
  }
  function starredPool() {
    var s = loadJSON(STAR_KEY);
    return currentPool().filter(function (q) { return s[q.key]; });
  }
  function wrongPool() {
    var p = loadProgress();
    return currentPool().filter(function (q) { return isOpen(p[q.key]); });
  }
  function toggleStar(key) {
    var s = loadJSON(STAR_KEY);
    if (s[key]) delete s[key]; else s[key] = 1;
    saveJSON(STAR_KEY, s);
  }
  function recordId(mode) { return ($("subject").value || "file") + "|" + ($("topic").value || "*") + "|" + mode; }
  function getRecord(mode) { return loadJSON(RECORD_KEY)[recordId(mode)] || 0; }
  function setRecord(mode, v) {
    var r = loadJSON(RECORD_KEY), id = recordId(mode);
    if (v > (r[id] || 0)) { r[id] = v; saveJSON(RECORD_KEY, r); return true; }
    return false;
  }
  function updateModeMeta() {
    if (!$("meta-wrong")) return;
    $("meta-wrong").textContent = wrongPool().length + " câu";
    $("meta-star").textContent = starredPool().length + " câu";
    var s = getRecord("speed"), v = getRecord("survival");
    $("meta-speed").textContent = "Kỷ lục: " + (s ? s + " câu" : "–");
    $("meta-survival").textContent = "Kỷ lục: " + (v ? v + " câu" : "–");
  }

  function updateStar() {
    var it = quiz && quiz.current;
    if (!it) return;
    var on = !!loadJSON(STAR_KEY)[it.q.key], b = $("q-star");
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.innerHTML = icon("star", 16, on) + "<span>" + (on ? "Đã đánh dấu" : "Đánh dấu") + "</span>";
  }
  $("q-star").addEventListener("click", function () {
    var it = quiz && quiz.current;
    if (!it) return;
    toggleStar(it.q.key);
    updateStar();
  });

  // Báo câu sai: chép sẵn nội dung câu hỏi rồi mở tin nhắn Instagram gửi tác giả
  var REPORT_URL = "https://ig.me/m/pu.obi08";
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg; el.classList.remove("hidden");
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.add("hidden"); }, 4000);
  }
  $("q-report").addEventListener("click", function () {
    var it = quiz && quiz.current;
    if (!it) return;
    var q = it.q, s = $("subject");
    var subj = s && s.selectedIndex >= 0 ? s.options[s.selectedIndex].textContent : "";
    var text = "BÁO CÂU SAI – " + subj + " – câu số " + q.id + "\n" + q.text + "\n" +
      q.options.map(function (o) { return "- " + o.text; }).join("\n") +
      "\nĐáp án trên web: " + q.options.filter(function (o) { return o.key === q.answer; })[0].text +
      "\nMình nghĩ đúng là: ";
    var done = function () { toast("Đã chép nội dung câu hỏi. Dán vào tin nhắn rồi ghi đáp án bạn nghĩ là đúng nhé!"); window.open(REPORT_URL, "_blank", "noopener"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
    else done();
  });

  // Kết quả dùng chung cho các chế độ mới
  function showResult(label, score, detail, wrongQs) {
    show("result");
    $("result-label").textContent = label;
    showMeme(""); showDonate("");
    $("result-score").textContent = score;
    $("result-detail").textContent = detail;
    lastWrongIds = wrongQs || [];
    $("btn-review-wrong").classList.toggle("hidden", !lastWrongIds.length);
    $("review-heading").classList.toggle("hidden", !lastWrongIds.length);
    $("review-heading").textContent = "Các câu trả lời sai";
    var list = $("result-list");
    list.innerHTML = "";
    lastWrongIds.forEach(function (q, i) {
      var d = document.createElement("div");
      d.className = "card review-item bad";
      addP(d, (i + 1) + ". " + q.text, "strong");
      addP(d, "Đáp án đúng: " + optionText(q, q.answer));
      if (q.explain) addP(d, q.explain, "muted");
      list.appendChild(d);
    });
  }

  // ---------- Ôn câu sai & câu đã đánh dấu ----------
  $("mode-wrong").addEventListener("click", function () {
    startPractice(wrongPool(), { all: true, title: "Ôn câu sai",
      empty: "Chưa có câu sai nào trong chủ đề này. Hãy làm Ôn luyện, Thi thử hoặc các thử thách trước nhé!" });
  });
  $("mode-star").addEventListener("click", function () {
    startPractice(starredPool(), { all: true, title: "Câu đã đánh dấu",
      empty: "Bạn chưa đánh dấu câu nào trong chủ đề này. Khi làm bài, bấm nút “Đánh dấu” ở góc câu hỏi để lưu câu khó." });
  });

  // ---------- Thẻ ghi nhớ ----------
  $("mode-flash").addEventListener("click", function () {
    var pool = currentPool();
    if (!pool.length) return;
    quiz = { mode: "flash", queue: shuffle(pool).map(makeItem), total: pool.length, known: 0, revealed: false, again: {} };
    setupQuizUI();
    renderFlash();
  });
  function renderFlash() {
    var item = quiz.queue[0];
    quiz.revealed = false;
    $("quiz-title").textContent = "Thẻ ghi nhớ";
    $("quiz-counter").textContent = "Đã nhớ " + quiz.known + "/" + quiz.total + " · còn " + quiz.queue.length + " thẻ";
    $("quiz-bar").style.width = (100 * quiz.known / quiz.total) + "%";
    renderQuestion(item, function () { flipCard(); });
    $("q-options").classList.add("muted-options");
    $("btn-flip").classList.remove("hidden");
    $("btn-forgot").classList.add("hidden");
    $("btn-remember").classList.add("hidden");
  }
  function flipCard() {
    if (!quiz || quiz.mode !== "flash" || quiz.revealed) return;
    quiz.revealed = true;
    var item = quiz.queue[0];
    $("q-options").classList.remove("muted-options");
    markOptions(item, true);
    showFeedback(true, "Đáp án: " + optionLabel(item, item.q.answer), item.q.explain);
    $("btn-flip").classList.add("hidden");
    $("btn-forgot").classList.remove("hidden");
    $("btn-remember").classList.remove("hidden");
  }
  function rateCard(known) {
    if (!quiz || quiz.mode !== "flash" || !quiz.revealed) return;
    var item = quiz.queue.shift();
    if (known) quiz.known++;
    else {
      quiz.again[item.q.key] = 1;
      recordAnswer(item.q, false);
      quiz.queue.splice(Math.min(4, quiz.queue.length), 0, makeItem(item.q));
    }
    if (quiz.queue.length) renderFlash(); else finishFlash();
  }
  $("btn-flip").addEventListener("click", flipCard);
  $("btn-forgot").addEventListener("click", function () { rateCard(false); });
  $("btn-remember").addEventListener("click", function () { rateCard(true); });
  function finishFlash() {
    var again = Object.keys(quiz.again).length;
    showResult("Hoàn thành · Thẻ ghi nhớ", quiz.total + " thẻ",
      again ? "Có " + again + " thẻ bạn phải xem lại. Các thẻ này đã được thêm vào mục “Ôn câu sai”."
            : "Tuyệt vời! Bạn nhớ hết ngay từ lần lật đầu tiên.", []);
  }

  // ---------- Thử thách 60 giây & Sinh tồn ----------
  function startGame(mode) {
    var pool = currentPool();
    if (!pool.length) return;
    quiz = { mode: mode, pool: pool, order: shuffle(pool), pos: 0, correct: 0, answered: 0, lives: 3,
             wrong: [], locked: false, finished: false, endAt: mode === "speed" ? Date.now() + 60000 : 0 };
    setupQuizUI();
    nextGame();
    if (mode === "speed") startTimer();
  }
  $("mode-speed").addEventListener("click", function () { startGame("speed"); });
  $("mode-survival").addEventListener("click", function () { startGame("survival"); });

  function nextGame() {
    if (quiz.pos >= quiz.order.length) {
      if (quiz.mode === "survival") { finishGame(); return; }
      quiz.order = shuffle(quiz.pool); quiz.pos = 0;
    }
    var item = makeItem(quiz.order[quiz.pos++]);
    quiz.locked = false;
    $("quiz-title").textContent = quiz.mode === "speed" ? "Thử thách 60 giây" : "Sinh tồn";
    updateGameHead();
    renderQuestion(item, function (key) { answerGame(item, key); });
  }
  function updateGameHead() {
    if (quiz.mode === "speed") {
      $("quiz-counter").textContent = "Đúng " + quiz.correct + " câu · đã làm " + quiz.answered;
    } else {
      var h = "";
      for (var i = 0; i < 3; i++) h += '<span class="life' + (i < quiz.lives ? " on" : "") + '">' + icon("heart", 20, i < quiz.lives) + "</span>";
      $("quiz-lives").innerHTML = h;
      $("quiz-lives").setAttribute("aria-label", "Còn " + quiz.lives + " mạng");
      $("quiz-counter").textContent = "Đúng liên tiếp: " + quiz.correct + " câu";
      $("quiz-bar").style.width = Math.min(100, 100 * quiz.answered / quiz.pool.length) + "%";
    }
  }
  function answerGame(item, key) {
    if (quiz.locked || quiz.finished) return;
    quiz.locked = true;
    item.picked = key;
    var ok = key === item.q.answer;
    quiz.answered++;
    markOptions(item, true);
    if (ok) quiz.correct++;
    else {
      quiz.wrong.push(item.q);
      recordAnswer(item.q, false);
      if (quiz.mode === "survival") quiz.lives--;
      showFeedback(false, "Sai rồi!\nĐáp án đúng: " + optionLabel(item, item.q.answer), quiz.mode === "survival" ? item.q.explain : "");
    }
    updateGameHead();
    var delay = ok ? 450 : (quiz.mode === "survival" ? 1800 : 1100);
    setTimeout(function () {
      if (!quiz || quiz.finished || quiz.current !== item) return;
      if (quiz.mode === "survival" && quiz.lives <= 0) { finishGame(); return; }
      nextGame();
    }, delay);
  }
  function finishGame() {
    if (!quiz || quiz.finished) return;
    quiz.finished = true;
    stopTimer();
    var mode = quiz.mode, score = quiz.correct;
    var isNew = setRecord(mode, score), best = getRecord(mode);
    var seen = {};
    var wrong = quiz.wrong.filter(function (q) { if (seen[q.key]) return false; seen[q.key] = 1; return true; });
    var detail = mode === "speed"
      ? "Bạn trả lời đúng " + score + "/" + quiz.answered + " câu trong 60 giây."
      : (quiz.lives <= 0 ? "Hết mạng! " : "Bạn đã đi hết các câu! ") + "Trả lời đúng " + score + " câu.";
    detail += isNew && score > 0 ? " Kỷ lục mới!" : " Kỷ lục của bạn: " + best + " câu.";
    showResult(mode === "speed" ? "Thử thách 60 giây" : "Sinh tồn", score + " câu đúng", detail, wrong);
    showMeme(isNew && score >= 5 ? "cao" : (mode === "survival" && quiz.lives <= 0 ? (score >= 5 ? "giua" : "toang") : "")); showDonate(isNew && score >= 5 ? "Kỷ lục mới, đỉnh quá!" : "");
  }

  // ---------- Đọc lướt đáp án ----------
  var browseLimit = 40;
  $("mode-browse").addEventListener("click", function () {
    $("browse-search").value = "";
    $("browse-filter").value = "";
    browseLimit = 40;
    show("browse");
  });
  function renderBrowse() {
    var term = normalizeHeader($("browse-search").value), f = $("browse-filter").value;
    var p = loadProgress(), s = loadJSON(STAR_KEY);
    var sel = $("subject"), t = $("topic").value;
    var sn = sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].textContent : "";
    $("browse-sub").textContent = (sn ? sn + " · " : "") + (t || "Tất cả chủ đề");
    var items = currentPool().filter(function (q) {
      if (f === "star" && !s[q.key]) return false;
      if (f === "wrong" && !isOpen(p[q.key])) return false;
      if (!term) return true;
      return normalizeHeader(q.text + " " + q.options.map(function (o) { return o.text; }).join(" ")).indexOf(term) >= 0;
    });
    $("browse-count").textContent = "Tìm thấy " + items.length + " câu";
    var box = $("browse-list");
    box.innerHTML = "";
    items.slice(0, browseLimit).forEach(function (q) {
      var d = document.createElement("div");
      d.className = "card bq";
      var top = document.createElement("div"); top.className = "bq-top";
      var num = document.createElement("span"); num.className = "bq-num"; num.textContent = "Câu " + q.id;
      var star = document.createElement("button");
      star.type = "button"; star.title = "Đánh dấu câu này";
      var paint = function () { var on = !!loadJSON(STAR_KEY)[q.key]; star.className = "star-btn icon" + (on ? " on" : ""); star.innerHTML = icon("star", 18, on);
        star.setAttribute("aria-pressed", String(on)); star.setAttribute("aria-label", on ? "Bỏ đánh dấu câu này" : "Đánh dấu câu này"); };
      paint();
      star.addEventListener("click", function () { toggleStar(q.key); paint(); });
      top.appendChild(num); top.appendChild(star); d.appendChild(top);
      var h = document.createElement("p"); h.className = "bq-q"; h.textContent = q.text; d.appendChild(h);
      var opts = document.createElement("div"); opts.className = "bq-opts";
      q.options.forEach(function (o) {
        var r = document.createElement("div"); r.className = "bq-opt" + (o.key === q.answer ? " right" : "");
        var k = document.createElement("span"); k.className = "key"; k.textContent = o.key;
        var tx = document.createElement("span"); tx.textContent = o.text;
        r.appendChild(k); r.appendChild(tx); opts.appendChild(r);
      });
      d.appendChild(opts);
      if (q.explain) { var ex = document.createElement("p"); ex.className = "bq-ex"; ex.innerHTML = icon("bulb", 16) + "<span></span>"; ex.lastChild.textContent = q.explain; d.appendChild(ex); }
      box.appendChild(d);
    });
    if (!items.length) box.innerHTML = "<div class='card empty'><p><strong>Không có câu nào phù hợp.</strong></p><p class='muted'>Thử từ khoá khác hoặc chọn “Tất cả câu”.</p></div>";
    $("browse-more").classList.toggle("hidden", items.length <= browseLimit);
  }
  $("browse-more").addEventListener("click", function () { browseLimit += 40; renderBrowse(); });
  ["input", "change"].forEach(function (ev) {
    $("browse-search").addEventListener(ev, function () { browseLimit = 40; renderBrowse(); });
    $("browse-filter").addEventListener(ev, function () { browseLimit = 40; renderBrowse(); });
  });

  document.querySelector("[data-nav=home]").classList.add("active");
  loadDefault();
})();
