/* =====================================================================
   favdot.js — Chấm đỏ "tới lượt bạn" trên favicon của tab (dùng chung).

   Cách hoạt động:
     - Mỗi trang game gọi FavDot.set(true/false) trong hàm render/trạng
       thái sẵn có của nó: true = đang tới lượt người dùng của tab này
       phải hành động (chỉ tính ván online, không phải khán giả, không
       phải chế độ cùng máy).
     - Chấm chỉ HIỆN khi set(true) VÀ tab không được chú ý (tab bị ẩn
       hoặc cửa sổ mất focus). Người dùng quay lại tab là chấm tự ẩn —
       kể cả khi vẫn còn là lượt của họ — vì họ đã thấy bàn cờ rồi.
     - Vẽ: nạp ảnh favicon gốc (logo.svg), vẽ lên canvas 64×64, thêm
       chấm đỏ viền trắng ở góc trên-phải, rồi thay href của thẻ
       <link rel="icon"> bằng data URL PNG đó. Tắt chấm = khôi phục
       href gốc. Data URL được cache sau lần vẽ đầu.
     - Mọi lỗi (không tải được ảnh, canvas lỗi…) đều được nuốt: tệ nhất
       là chấm đỏ trên nền trong suốt, không bao giờ ném exception ra
       ngoài làm hỏng game.
   ===================================================================== */
(function () {
  'use strict';

  var SIZE = 64;
  var DOT_COLOR = '#e02424';

  var on = false;        // trạng thái logic do game đặt: đang tới lượt mình?
  var focused = true;    // tab đang được chú ý? (không hidden + cửa sổ có focus)
  var linkEl = null;     // thẻ <link rel="icon">
  var origHref = null;   // href gốc để khôi phục
  var origType = null;   // type gốc (image/svg+xml)
  var badgedUrl = null;  // data URL đã vẽ chấm (cache)
  var rendering = false; // đang nạp ảnh gốc để vẽ

  function findLink() {
    var el = null;
    try {
      el = document.querySelector('link[rel="icon"]') ||
           document.querySelector('link[rel="shortcut icon"]');
    } catch (e) { el = null; }
    if (!el) {
      el = document.createElement('link');
      el.rel = 'icon';
      document.head.appendChild(el);
    }
    return el;
  }

  function computeFocus() {
    var has = true;
    try { has = (typeof document.hasFocus === 'function') ? document.hasFocus() : true; }
    catch (e) { has = true; }
    return !document.hidden && has;
  }

  function setHref(url) {
    if (!linkEl) linkEl = findLink();
    try { linkEl.setAttribute('type', 'image/png'); } catch (e) { /* bỏ qua */ }
    linkEl.setAttribute('href', url);
  }

  function restore() {
    if (!linkEl || origHref === null) return;
    if (linkEl.getAttribute('href') !== origHref) linkEl.setAttribute('href', origHref);
    try {
      if (origType) linkEl.setAttribute('type', origType);
      else linkEl.removeAttribute('type');
    } catch (e) { /* bỏ qua */ }
  }

  function drawDot(ctx) {
    var cx = SIZE * 0.76, cy = SIZE * 0.24, r = SIZE * 0.20;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = DOT_COLOR;
    ctx.fill();
  }

  function renderBadge() {
    if (rendering || badgedUrl) return;
    rendering = true;
    var canvas, ctx;
    try {
      canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      ctx = canvas.getContext('2d');
    } catch (e) { rendering = false; return; }
    var done = function () {
      try { badgedUrl = canvas.toDataURL('image/png'); } catch (e) { badgedUrl = null; }
      rendering = false;
      if (badgedUrl && on && !focused) setHref(badgedUrl);
    };
    var img = new Image();
    img.onload = function () {
      try { ctx.drawImage(img, 0, 0, SIZE, SIZE); } catch (e) { /* vẫn vẽ chấm trên nền trong suốt */ }
      drawDot(ctx);
      done();
    };
    img.onerror = function () {
      // Không tải được ảnh gốc: chỉ vẽ chấm trên canvas trong suốt —
      // favicon thay đổi là đủ để gây chú ý.
      drawDot(ctx);
      done();
    };
    try { img.src = origHref; }
    catch (e) { img.onerror(); }
  }

  function apply() {
    if (!linkEl) linkEl = findLink();
    if (origHref === null) {
      origHref = linkEl.getAttribute('href') || '';
      origType = linkEl.getAttribute('type');
    }
    if (on && !focused) {
      if (badgedUrl) setHref(badgedUrl);
      else renderBadge();
    } else {
      restore();
    }
  }

  function refreshFocus() {
    focused = computeFocus();
    apply();
  }

  try {
    window.addEventListener('focus', refreshFocus);
    window.addEventListener('blur', refreshFocus);
    document.addEventListener('visibilitychange', refreshFocus);
  } catch (e) { /* môi trường lạ: vẫn hoạt động qua các lần set() */ }
  focused = computeFocus();

  window.FavDot = {
    set: function (v) {
      on = !!v;
      // Mỗi lần game render cũng là dịp đồng bộ lại trạng thái focus,
      // phòng khi một sự kiện focus/blur bị lỡ.
      focused = computeFocus();
      apply();
    }
  };
})();
