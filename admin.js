/* Trang admin: sửa câu hỏi ngay trên trình duyệt, rồi tải file CSV về hoặc lưu thẳng lên GitHub. */
(function () {
  "use strict";

  var GH_KEY = "webhoctap-admin-gh";
  var LETTERS = ["A", "B", "C", "D", "E", "F"];
  var $ = function (id) { return document.getElementById(id); };

  var subjects = [];
  var cur = null;        // { name, file, header, col, optCols, rows, sha, trailingNL }
  var selected = -1;     // chỉ số dòng đang sửa
  var filtered = [];

  // ---------- Tiện ích ----------
  function store(key, val) {
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key) || "null");
      if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
  }
  // ---------- Tài khoản quản lý ----------
  // Chỉ lưu dạng băm (PBKDF2), không lưu mật khẩu. Đổi mật khẩu: nhờ Claude tạo lại 3 giá trị này.
  var AUTH = {
    user: "phu",
    salt: "2b1bf14224ba3624ef483c8f1ff045cb",
    iter: 210000,
    check: "81bc9be86efb97c687458900069f588cfed67dcbc13cb6f9fbbfe1f9e9221189"
  };
  var KEY_FILE = "admin-key.txt";          // mã GitHub đã khoá bằng mật khẩu, nằm trên repository
  var PHIEN_KEY = "webhoctap-admin-phien";  // khoá giải mã của phiên đăng nhập
  var session = null;  // { owner, repo, token, branch, dir } khi đã kết nối GitHub
  var aesKey = null;   // khoá AES lấy từ mật khẩu

  function gh() { return session; }

  function hex(buf) { return Array.from(new Uint8Array(buf)).map(function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function unhex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function bytesB64(bytes) { var s = ""; bytes.forEach(function (b) { s += String.fromCharCode(b); }); return btoa(s); }
  function b64Bytes(s) { var bin = atob(s), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }

  function derive(user, pass) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey("raw", enc.encode(user.trim().toLowerCase() + "\n" + pass), "PBKDF2", false, ["deriveBits"])
      .then(function (k) {
        return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unhex(AUTH.salt), iterations: AUTH.iter }, k, 512);
      })
      .then(function (bits) { return { check: hex(bits.slice(0, 32)), key: hex(bits.slice(32)) }; });
  }
  function importAes(keyHex) {
    return crypto.subtle.importKey("raw", unhex(keyHex), "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  function encryptGh(s) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var data = new TextEncoder().encode(JSON.stringify({ owner: s.owner, repo: s.repo, token: s.token, branch: s.branch, dir: s.dir }));
    return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, aesKey, data).then(function (ct) {
      return JSON.stringify({ v: 1, iv: bytesB64(iv), data: bytesB64(new Uint8Array(ct)) }) + "\n";
    });
  }
  function decryptGh(text) {
    var o = JSON.parse(text);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64Bytes(o.iv) }, aesKey, b64Bytes(o.data))
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); });
  }
  function savePhien(keyHex, persist) {
    forgetPhien();
    try { (persist ? localStorage : sessionStorage).setItem(PHIEN_KEY, keyHex); } catch (e) {}
  }
  function readPhien() {
    try { return localStorage.getItem(PHIEN_KEY) || sessionStorage.getItem(PHIEN_KEY); } catch (e) { return null; }
  }
  function forgetPhien() {
    try { localStorage.removeItem(PHIEN_KEY); sessionStorage.removeItem(PHIEN_KEY); } catch (e) {}
  }
  // Đọc mã GitHub đã khoá (nếu đã kết nối trước đó)
  function loadKeyFile() {
    return fetch(KEY_FILE + "?v=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.text() : null; })
      .then(function (t) { return t && t.trim() ? decryptGh(t) : null; })
      .then(function (s) { session = s && s.token ? s : null; }, function () { session = null; });
  }

  // Kiểm tra mã truy cập: phải có quyền ghi vào repository
  function verify(s) {
    return fetch("https://api.github.com/repos/" + encodeURIComponent(s.owner) + "/" + encodeURIComponent(s.repo), {
      headers: { "Authorization": "Bearer " + s.token, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      cache: "no-store"
    }).then(function (res) {
      if (res.status === 401) throw new Error("Mã truy cập sai hoặc đã hết hạn.");
      if (res.status === 404) throw new Error("Không thấy repository “" + s.owner + "/" + s.repo + "”, hoặc mã truy cập không được cấp cho repository này.");
      if (!res.ok) throw new Error("GitHub báo lỗi " + res.status + ". Thử lại sau.");
      return res.json();
    }).then(function (j) {
      if (!j.permissions || !j.permissions.push) throw new Error("Mã truy cập này không có quyền sửa repository (cần Contents: Read and write).");
      var out = { owner: s.owner, repo: s.repo, token: s.token, dir: s.dir || "", branch: s.branch || j.default_branch || "main", login: j.owner && j.owner.login };
      return out;
    }, function (e) {
      if (e instanceof TypeError) throw new Error("Không kết nối được GitHub. Kiểm tra mạng rồi thử lại.");
      throw e;
    });
  }
  function plain(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  }
  function status(msg, kind) {
    var el = $("ad-status");
    el.textContent = msg || "";
    el.className = "ad-status" + (kind ? " " + kind : "");
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------- CSV ----------
  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    var firstLine = text.split(/\r?\n/)[0] || "";
    var count = function (ch) { return firstLine.split(ch).length - 1; };
    var delim = [",", ";", "\t"].sort(function (a, b) { return count(b) - count(a); })[0];
    var rows = [], row = [], field = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  function csvCell(v) {
    v = String(v == null ? "" : v);
    return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function toCSV() {
    var lines = [cur.header.map(csvCell).join(",")];
    cur.rows.forEach(function (r) { if (!r.removed) lines.push(r.cells.map(csvCell).join(",")); });
    return "﻿" + lines.join(cur.eol) + cur.eol;
  }

  function norm(h) {
    return plain(h).replace(/[^a-z0-9]/g, "");
  }
  function buildCols(header) {
    var h = header.map(norm);
    var find = function (names) { return h.findIndex(function (x) { return names.indexOf(x) >= 0; }); };
    return {
      col: {
        id: find(["stt", "id", "so", "ma"]),
        topic: find(["chude", "topic", "chuong", "bai"]),
        text: find(["cauhoi", "noidung", "question"]),
        answer: find(["dapan", "dapandung", "answer"]),
        explain: find(["giaithich", "explanation", "ghichu"])
      },
      optCols: LETTERS.map(function (L) { return h.indexOf(L.toLowerCase()); }).filter(function (i) { return i >= 0; })
    };
  }

  // ---------- Đọc / ghi GitHub ----------
  function ghPath(file) {
    var s = gh();
    var dir = (s.dir || "").replace(/^\/+|\/+$/g, "");
    return (dir ? dir + "/" : "") + file;
  }
  function ghUrl(file) {
    var s = gh();
    return "https://api.github.com/repos/" + encodeURIComponent(s.owner) + "/" + encodeURIComponent(s.repo) +
      "/contents/" + ghPath(file).split("/").map(encodeURIComponent).join("/");
  }
  function ghHeaders(extra) {
    var h = { "Authorization": "Bearer " + gh().token, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    for (var k in extra) h[k] = extra[k];
    return h;
  }
  function ghError(res) {
    return res.json().catch(function () { return {}; }).then(function (j) {
      var m = j && j.message ? j.message : "";
      if (res.status === 401) return "Mã truy cập sai hoặc đã hết hạn.";
      if (res.status === 403) return "Mã truy cập chưa có quyền ghi (Contents: Read and write). " + m;
      if (res.status === 404) return "Không tìm thấy file “" + ghPath(cur ? cur.file : "") + "” trên GitHub. Kiểm tra tên tài khoản, repository, nhánh, thư mục.";
      if (res.status === 409 || res.status === 422) return "File trên GitHub vừa được sửa ở nơi khác. Hãy tải lại trang rồi sửa lại.";
      return "GitHub báo lỗi " + res.status + (m ? ": " + m : "");
    });
  }
  function decodeB64(b64) {
    var bin = atob(b64.replace(/\s/g, ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  function encodeB64(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function loadFileText(file) {
    if (!gh()) {
      return fetch(file + "?v=" + Date.now()).then(function (r) {
        if (!r.ok) throw new Error("Không đọc được " + file);
        return r.text();
      }).then(function (t) { return { text: t, sha: null }; });
    }
    var s = gh();
    return fetch(ghUrl(file) + "?ref=" + encodeURIComponent(s.branch || "main"), { headers: ghHeaders(), cache: "no-store" })
      .then(function (res) {
        if (!res.ok) return ghError(res).then(function (m) { throw new Error(m); });
        return res.json();
      })
      .then(function (j) {
        if (j.content) return { text: decodeB64(j.content), sha: j.sha };
        return fetch(ghUrl(file) + "?ref=" + encodeURIComponent(s.branch || "main"),
          { headers: ghHeaders({ "Accept": "application/vnd.github.raw+json" }), cache: "no-store" })
          .then(function (r) { return r.text(); })
          .then(function (t) { return { text: t, sha: j.sha }; });
      });
  }

  // ---------- Tải môn ----------
  function loadSubjects() {
    fetch("mon-hoc.csv?v=" + Date.now())
      .then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
      .then(function (t) {
        var rows = parseCSV(t).filter(function (r) { return r.join("").trim(); });
        subjects = rows.slice(1).map(function (r) { return { name: (r[0] || "").trim(), file: (r[1] || "").trim() }; })
          .filter(function (s) { return s.name && s.file; });
        var sel = $("ad-subject");
        sel.innerHTML = "";
        subjects.forEach(function (s, i) {
          var o = el("option", null, s.name); o.value = i; sel.appendChild(o);
        });
        var last = store("webhoctap-admin-mon");
        if (last != null && subjects[last]) sel.value = last;
        loadSubject(+sel.value || 0);
      })
      .catch(function () {
        status("Không đọc được mon-hoc.csv. Trang admin cần mở qua địa chỉ web (GitHub Pages hoặc máy chủ thử), không mở trực tiếp file.", "err");
      });
  }

  function loadSubject(i) {
    var s = subjects[i];
    if (!s) return;
    status("Đang tải " + s.file + (gh() ? " từ GitHub…" : "…"));
    loadFileText(s.file).then(function (o) {
      var rows = parseCSV(o.text);
      var header = rows.shift() || [];
      rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
      var cols = buildCols(header);
      if (cols.col.text < 0 || cols.col.answer < 0) throw new Error("File " + s.file + " thiếu cột CauHoi hoặc DapAn.");
      cur = {
        name: s.name, file: s.file, header: header, col: cols.col, optCols: cols.optCols, sha: o.sha,
        eol: /\r\n/.test(o.text.slice(0, 2000)) ? "\r\n" : "\n",
        rows: rows.map(function (r) {
          while (r.length < header.length) r.push("");
          return { cells: r, orig: r.slice(), removed: false };
        })
      };
      store("webhoctap-admin-mon", i);
      selected = -1;
      fillTopics();
      renderList();
      renderEditor();
      updateSaveBar();
      status("Đã tải " + cur.rows.length + " câu của môn " + s.name + (gh() ? " (bản mới nhất trên GitHub)." : "."), "ok");
    }).catch(function (e) {
      cur = null; renderList(); renderEditor();
      status(e.message || String(e), "err");
    });
  }

  // ---------- Danh sách ----------
  function get(r, key) { var i = cur.col[key]; return i >= 0 ? r.cells[i] : ""; }
  function set(r, key, v) { var i = cur.col[key]; if (i >= 0) r.cells[i] = v; }
  function isChanged(r) { return !r.orig || r.removed || r.cells.join("\u0001") !== r.orig.join("\u0001"); }
  function topics() {
    var seen = [];
    cur.rows.forEach(function (r) { var t = get(r, "topic").trim(); if (t && seen.indexOf(t) < 0) seen.push(t); });
    return seen;
  }
  function fillTopics() {
    var sel = $("ad-topic");
    sel.innerHTML = "";
    var all = el("option", null, "Tất cả chương"); all.value = ""; sel.appendChild(all);
    if (!cur) return;
    topics().forEach(function (t) { var o = el("option", null, t); o.value = t; sel.appendChild(o); });
    var ch = el("option", null, "Chỉ câu đã sửa (chưa lưu)"); ch.value = "\u0000changed"; sel.appendChild(ch);
  }

  function renderList() {
    var list = $("ad-list");
    list.innerHTML = "";
    if (!cur) { $("ad-count").textContent = "0 câu"; return; }
    var q = plain($("ad-search").value.trim());
    var topic = $("ad-topic").value;
    filtered = [];
    cur.rows.forEach(function (r, i) {
      if (topic === "\u0000changed") { if (!isChanged(r)) return; }
      else if (topic && get(r, "topic") !== topic) return;
      if (q) {
        if (/^\d+$/.test(q)) { if (get(r, "id").trim() !== q) return; }
        else if (plain(r.cells.join(" ")).indexOf(q) < 0) return;
      }
      filtered.push(i);
    });
    $("ad-count").textContent = filtered.length + " / " + cur.rows.length + " câu";
    var frag = document.createDocumentFragment();
    filtered.forEach(function (i) {
      var r = cur.rows[i];
      var li = el("li");
      var b = el("button", "ad-item" + (i === selected ? " active" : "") + (isChanged(r) ? " changed" : "") + (r.removed ? " removed" : ""));
      b.type = "button";
      b.dataset.i = i;
      b.appendChild(el("span", "ad-num", get(r, "id") || "mới"));
      b.appendChild(el("span", "ad-text", get(r, "text") || "(chưa có nội dung)"));
      b.appendChild(el("span", "ad-ans", (get(r, "answer") || "?").toUpperCase()));
      li.appendChild(b);
      frag.appendChild(li);
    });
    if (!filtered.length) frag.appendChild(el("li", "ad-more", "Không có câu nào khớp."));
    list.appendChild(frag);
  }

  function refreshItem(i) {
    var b = $("ad-list").querySelector('.ad-item[data-i="' + i + '"]');
    if (!b) return;
    var r = cur.rows[i];
    b.classList.toggle("changed", isChanged(r));
    b.classList.toggle("removed", r.removed);
    b.querySelector(".ad-text").textContent = get(r, "text") || "(chưa có nội dung)";
    b.querySelector(".ad-ans").textContent = (get(r, "answer") || "?").toUpperCase();
  }

  // ---------- Khung sửa ----------
  function renderEditor() {
    var box = $("ad-editor");
    box.innerHTML = "";
    if (!cur || selected < 0 || !cur.rows[selected]) {
      box.appendChild(el("p", "ad-empty", cur ? "Chọn một câu ở danh sách bên trái để sửa." : "Chưa tải được môn nào."));
      return;
    }
    var r = cur.rows[selected];

    var head = el("div", "ad-ed-head");
    head.appendChild(el("h2", null, r.orig ? "Câu " + (get(r, "id") || "?") : "Câu mới"));
    var hint = el("span", "ad-hint", r.removed ? "Câu này sẽ bị xoá khi lưu" : (isChanged(r) ? "Đã sửa, chưa lưu" : ""));
    hint.id = "ad-ed-state";
    head.appendChild(hint);
    box.appendChild(head);

    var form = el("div", "ad-form");

    if (cur.col.topic >= 0) {
      var tf = el("label", "ad-field"); tf.appendChild(el("span", null, "Chương / chủ đề"));
      var ti = el("input"); ti.value = get(r, "topic"); ti.setAttribute("list", "ad-topics");
      var dl = el("datalist"); dl.id = "ad-topics";
      topics().forEach(function (t) { var o = el("option"); o.value = t; dl.appendChild(o); });
      ti.addEventListener("input", function () { set(r, "topic", ti.value); changed(); });
      tf.appendChild(ti); tf.appendChild(dl); form.appendChild(tf);
    }

    var qf = el("label", "ad-field"); qf.appendChild(el("span", null, "Câu hỏi"));
    var qi = el("textarea"); qi.rows = 3; qi.value = get(r, "text");
    qi.addEventListener("input", function () { set(r, "text", qi.value); changed(); });
    qf.appendChild(qi); form.appendChild(qf);

    var opts = el("div", "ad-opts");
    opts.appendChild(el("div", "ad-opts-title", "Phương án — bấm vòng tròn để chọn đáp án đúng"));
    var ans = (get(r, "answer") || "").toUpperCase().trim();
    var optRows = [];
    cur.optCols.forEach(function (ci) {
      var L = String(cur.header[ci]).trim().toUpperCase();
      var row = el("div", "ad-opt" + (L === ans ? " correct" : ""));
      var pick = el("label", "ad-pick");
      var radio = el("input"); radio.type = "radio"; radio.name = "ad-answer"; radio.value = L; radio.checked = L === ans;
      radio.setAttribute("aria-label", "Đáp án đúng là " + L);
      radio.addEventListener("change", function () {
        set(r, "answer", L);
        optRows.forEach(function (o) { o.row.classList.toggle("correct", o.L === L); });
        changed();
      });
      pick.appendChild(radio); pick.appendChild(document.createTextNode(L));
      var ta = el("textarea"); ta.rows = 1; ta.value = r.cells[ci]; ta.setAttribute("aria-label", "Phương án " + L);
      ta.placeholder = L === "C" || L === "D" ? "(để trống nếu câu chỉ có 2 phương án)" : "";
      ta.addEventListener("input", function () { r.cells[ci] = ta.value; changed(); });
      row.appendChild(pick); row.appendChild(ta);
      opts.appendChild(row);
      optRows.push({ row: row, L: L });
    });
    form.appendChild(opts);

    if (cur.col.explain >= 0) {
      var ef = el("label", "ad-field"); ef.appendChild(el("span", null, "Giải thích (hiện sau khi trả lời, có thể để trống)"));
      var ei = el("textarea"); ei.rows = 2; ei.value = get(r, "explain");
      ei.addEventListener("input", function () { set(r, "explain", ei.value); changed(); });
      ef.appendChild(ei); form.appendChild(ef);
    }

    var acts = el("div", "ad-actions");
    if (r.orig) {
      var undo = el("button", "ghost small-btn", "Hoàn tác câu này"); undo.type = "button";
      undo.addEventListener("click", function () { r.cells = r.orig.slice(); r.removed = false; changed(true); renderEditor(); });
      acts.appendChild(undo);
    }
    var del = el("button", r.removed ? "ghost small-btn" : "danger small-btn", r.removed ? "Khôi phục câu" : "Xoá câu"); del.type = "button";
    del.addEventListener("click", function () {
      if (!r.orig) { cur.rows.splice(selected, 1); selected = -1; renderList(); renderEditor(); updateSaveBar(); return; }
      r.removed = !r.removed; changed(true); renderEditor();
    });
    acts.appendChild(del);
    form.appendChild(acts);

    box.appendChild(form);
  }

  function changed(full) {
    refreshItem(selected);
    var r = cur.rows[selected];
    var st = $("ad-ed-state");
    if (st && r) st.textContent = r.removed ? "Câu này sẽ bị xoá khi lưu" : (isChanged(r) ? "Đã sửa, chưa lưu" : "");
    if (full) renderList();
    updateSaveBar();
  }

  function dirtyCount() { return cur ? cur.rows.filter(isChanged).length : 0; }
  function updateSaveBar() {
    var n = dirtyCount();
    $("ad-savebar").hidden = n === 0;
    $("ad-dirty").textContent = n + " câu đã sửa, chưa lưu";
    $("btn-github").hidden = !gh();
    var m = $("save-mode");
    m.textContent = gh() ? "GitHub: " + gh().owner + "/" + gh().repo : "Chưa kết nối GitHub";
    $("btn-connect").textContent = gh() ? "Đổi kết nối" : "Kết nối GitHub";
    m.className = "ad-mode" + (gh() ? " on" : "");
  }

  function addQuestion() {
    if (!cur) return;
    var cells = cur.header.map(function () { return ""; });
    var max = 0;
    cur.rows.forEach(function (r) { var n = parseInt(get(r, "id"), 10); if (n > max) max = n; });
    var r = { cells: cells, orig: null, removed: false };
    set(r, "id", String(max + 1));
    var t = $("ad-topic").value;
    var lastTopic = cur.rows.length ? get(cur.rows[cur.rows.length - 1], "topic") : "";
    set(r, "topic", t && t !== "\u0000changed" ? t : lastTopic);
    cur.rows.push(r);
    selected = cur.rows.length - 1;
    $("ad-search").value = "";
    renderList(); renderEditor(); updateSaveBar();
    var b = $("ad-list").querySelector(".ad-item.active");
    if (b) b.scrollIntoView({ block: "nearest" });
    var first = $("ad-editor").querySelector("textarea");
    if (first) first.focus();
  }

  // ---------- Kiểm tra & lưu ----------
  function validate() {
    var errs = [];
    cur.rows.forEach(function (r, i) {
      if (r.removed || !isChanged(r)) return;
      var name = "Câu " + (get(r, "id") || "mới");
      var filled = cur.optCols.filter(function (ci) { return r.cells[ci].trim(); })
        .map(function (ci) { return String(cur.header[ci]).trim().toUpperCase(); });
      var a = (get(r, "answer") || "").trim().toUpperCase();
      if (!get(r, "text").trim()) errs.push({ i: i, msg: name + ": chưa có nội dung câu hỏi" });
      else if (filled.length < 2) errs.push({ i: i, msg: name + ": cần ít nhất 2 phương án" });
      else if (filled.indexOf(a) < 0) errs.push({ i: i, msg: name + ": chưa chọn đáp án đúng (hoặc đáp án là ô trống)" });
    });
    if (errs.length) {
      selected = errs[0].i; renderList(); renderEditor();
      status(errs.map(function (e) { return e.msg; }).join(" · "), "err");
      return false;
    }
    return true;
  }

  function markSaved() {
    cur.rows = cur.rows.filter(function (r) { return !r.removed; });
    cur.rows.forEach(function (r) { r.orig = r.cells.slice(); });
    selected = Math.min(selected, cur.rows.length - 1);
    renderList(); renderEditor(); updateSaveBar();
  }

  function download() {
    if (!cur || !validate()) return;
    var blob = new Blob([toCSV()], { type: "text/csv;charset=utf-8" });
    var a = el("a"); a.href = URL.createObjectURL(blob); a.download = cur.file;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    status("Đã tải " + cur.file + " về máy. Thay file cũ trong thư mục web rồi tải lên GitHub (Add file → Upload files).", "ok");
  }

  function saveGitHub() {
    if (!cur || !gh()) return;
    if (!validate()) return;
    var s = gh(), n = dirtyCount(), btn = $("btn-github");
    btn.disabled = true; btn.textContent = "Đang lưu…";
    var body = {
      message: "Sửa " + n + " câu hỏi môn " + cur.name + " (trang admin)",
      content: encodeB64(toCSV()),
      branch: s.branch || "main"
    };
    if (cur.sha) body.sha = cur.sha;
    fetch(ghUrl(cur.file), { method: "PUT", headers: ghHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(body) })
      .then(function (res) {
        if (!res.ok) return ghError(res).then(function (m) { throw new Error(m); });
        return res.json();
      })
      .then(function (j) {
        cur.sha = j.content && j.content.sha;
        markSaved();
        status("Đã lưu " + n + " câu lên GitHub. Khoảng 1–2 phút sau web học sẽ cập nhật.", "ok");
      })
      .catch(function (e) { status(e.message || String(e), "err"); })
      .then(function () { btn.disabled = false; updateSaveBar(); });
  }

  // ---------- Đăng nhập ----------
  function showApp() {
    $("ad-login").hidden = true;
    $("ad-app").hidden = false;
    $("ad-user").hidden = false;
    updateSaveBar();
    loadSubjects();
  }
  function showLogin(msg) {
    $("ad-app").hidden = true;
    $("ad-user").hidden = true;
    $("ad-login").hidden = false;
    $("login-err").textContent = msg || "";
    $("lg-pass").value = "";
    ($("lg-user").value ? $("lg-pass") : $("lg-user")).focus();
  }
  function afterLogin(keyHex) {
    return importAes(keyHex).then(function (k) { aesKey = k; return loadKeyFile(); });
  }

  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var user = $("lg-user").value, pass = $("lg-pass").value;
    var btn = $("btn-login");
    btn.disabled = true; btn.textContent = "Đang kiểm tra…";
    $("login-err").textContent = "";
    derive(user, pass).then(function (d) {
      if (user.trim().toLowerCase() !== AUTH.user || d.check !== AUTH.check) {
        // chờ thêm một chút để đoán mò mất thời gian
        return new Promise(function (r) { setTimeout(r, 800); }).then(function () {
          throw new Error("Sai tài khoản hoặc mật khẩu.");
        });
      }
      savePhien(d.key, $("lg-remember").checked);
      return afterLogin(d.key).then(showApp);
    }).catch(function (err) {
      $("login-err").textContent = err.message || String(err);
      $("lg-pass").value = ""; $("lg-pass").focus();
    }).then(function () { btn.disabled = false; btn.textContent = "Đăng nhập"; });
  });

  $("btn-logout").addEventListener("click", function () {
    if (dirtyCount() && !confirm("Còn " + dirtyCount() + " câu đã sửa chưa lưu. Vẫn đăng xuất?")) return;
    forgetPhien();
    session = null; aesKey = null; cur = null; selected = -1;
    renderList(); renderEditor(); updateSaveBar();
    showLogin("Đã đăng xuất.");
  });

  // ---------- Kết nối GitHub (một lần) ----------
  function openConnect() {
    var s = session || {};
    $("gh-owner").value = s.owner || "";
    $("gh-repo").value = s.repo || "";
    $("gh-branch").value = s.branch || "";
    $("gh-dir").value = s.dir || "";
    $("gh-token").value = "";
    $("gh-err").textContent = "";
    $("gh-modal").hidden = false;
    (s.owner ? $("gh-token") : $("gh-owner")).focus();
  }
  function closeConnect() { $("gh-modal").hidden = true; }
  $("btn-connect").addEventListener("click", openConnect);
  $("gh-cancel").addEventListener("click", closeConnect);
  $("gh-modal").addEventListener("click", function (e) { if (e.target === this) closeConnect(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("gh-modal").hidden) closeConnect(); });

  $("gh-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var s = {
      owner: $("gh-owner").value.trim(), repo: $("gh-repo").value.trim(), token: $("gh-token").value.trim(),
      branch: $("gh-branch").value.trim(), dir: $("gh-dir").value.trim()
    };
    var btn = $("gh-save"), prev = session;
    btn.disabled = true; btn.textContent = "Đang kết nối…";
    $("gh-err").textContent = "";
    verify(s).then(function (ok) {
      session = ok;
      var url = ghUrl(KEY_FILE), ref = "?ref=" + encodeURIComponent(ok.branch);
      // lấy sha nếu file khoá đã có
      return fetch(url + ref, { headers: ghHeaders(), cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          return encryptGh(ok).then(function (txt) {
            var body = { message: "Kết nối trang quản lý với GitHub", content: encodeB64(txt), branch: ok.branch };
            if (j && j.sha) body.sha = j.sha;
            return fetch(url, { method: "PUT", headers: ghHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(body) });
          });
        })
        .then(function (res) {
          if (!res.ok) return ghError(res).then(function (m) { throw new Error(m); });
          closeConnect();
          updateSaveBar();
          loadSubject(+$("ad-subject").value || 0);
          status("Đã kết nối GitHub. Từ giờ đăng nhập ở máy nào cũng lưu lên GitHub được.", "ok");
        });
    }).catch(function (err) {
      session = prev;
      $("gh-err").textContent = err.message || String(err);
    }).then(function () { btn.disabled = false; btn.textContent = "Kết nối"; });
  });

  // ---------- Sự kiện ----------
  var prevSubject = null;
  $("ad-subject").addEventListener("focus", function () { prevSubject = this.value; });
  $("ad-subject").addEventListener("change", function () {
    if (dirtyCount() && !confirm("Môn hiện tại có " + dirtyCount() + " câu đã sửa chưa lưu. Bỏ các thay đổi đó?")) {
      this.value = prevSubject; return;
    }
    prevSubject = this.value;
    $("ad-search").value = "";
    loadSubject(+this.value);
  });
  $("ad-search").addEventListener("input", renderList);
  $("ad-topic").addEventListener("change", renderList);
  $("ad-list").addEventListener("click", function (e) {
    var b = e.target.closest(".ad-item");
    if (!b) return;
    selected = +b.dataset.i;
    var prev = this.querySelector(".ad-item.active");
    if (prev) prev.classList.remove("active");
    b.classList.add("active");
    renderEditor();
    if (window.innerWidth <= 1024) $("ad-editor").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("btn-add").addEventListener("click", addQuestion);
  $("btn-download").addEventListener("click", download);
  $("btn-github").addEventListener("click", saveGitHub);
  $("btn-undo-all").addEventListener("click", function () {
    if (!confirm("Bỏ toàn bộ " + dirtyCount() + " câu đã sửa?")) return;
    cur.rows = cur.rows.filter(function (r) { return r.orig; });
    cur.rows.forEach(function (r) { r.cells = r.orig.slice(); r.removed = false; });
    selected = -1;
    renderList(); renderEditor(); updateSaveBar();
    status("Đã bỏ hết thay đổi.");
  });
  window.addEventListener("beforeunload", function (e) {
    if (dirtyCount()) { e.preventDefault(); e.returnValue = ""; }
  });

  (function start() {
    if (!window.crypto || !crypto.subtle) {
      showLogin("Trình duyệt chặn mã hoá vì trang không mở qua https. Hãy mở bằng địa chỉ https:// của web.");
      $("btn-login").disabled = true;
      return;
    }
    var k = readPhien();
    if (!k) { showLogin(); return; }
    afterLogin(k).then(showApp, function () { forgetPhien(); showLogin(); });
  })();
})();
