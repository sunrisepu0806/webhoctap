/* Nút "Thích web": đếm số người thích, dùng dịch vụ đếm miễn phí abacus.jasoncameron.dev.
   Mỗi trình duyệt chỉ được thích 1 lần (ghi nhớ trong localStorage). */
(function () {
  var API = "https://abacus.jasoncameron.dev";
  var NS = "mc-7f3a9c2e", KEY = "likes"; // đổi tên này = bộ đếm mới từ 0
  var STORE = "likedWeb";
  var btn = document.getElementById("like-btn");
  if (!btn) return;
  var countEl = btn.querySelector(".like-count");

  function liked() { try { return localStorage.getItem(STORE) === "1"; } catch (e) { return false; } }
  function setLiked() { try { localStorage.setItem(STORE, "1"); } catch (e) {} }
  function show(n) { if (typeof n === "number") countEl.textContent = n.toLocaleString("vi-VN"); }
  function paint() {
    var on = liked();
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.title = on ? "Bạn đã thích web, cảm ơn nhiều!" : "Thích web này";
  }

  paint();
  fetch(API + "/get/" + NS + "/" + KEY)
    .then(function (r) { return r.status === 404 ? { value: 0 } : r.json(); })
    .then(function (d) { show(d.value); })
    .catch(function () { countEl.textContent = "–"; });

  btn.addEventListener("click", function () {
    btn.classList.remove("pop"); void btn.offsetWidth; btn.classList.add("pop");
    if (liked()) return;
    setLiked(); paint();
    var cur = parseInt(countEl.textContent.replace(/\D/g, ""), 10);
    if (!isNaN(cur)) show(cur + 1);
    fetch(API + "/hit/" + NS + "/" + KEY)
      .then(function (r) { return r.json(); })
      .then(function (d) { show(d.value); })
      .catch(function () {});
  });
})();
