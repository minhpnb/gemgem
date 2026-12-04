/* =====================================================================
   chat.js — Chat trong phòng cho DuoGames (dùng chung mọi trang game).

   Cách hoạt động:
     - Chỉ chạy khi URL có ?room=<CODE> (trang ?local=1 không có room
       thì không hiện gì cả).
     - Dùng Firebase app mặc định mà relay.js đã khởi tạo (KHÔNG init
       lại, không nhúng config riêng): firebase.database().
     - Tin nhắn: /rooms/<CODE>/chat/<pushKey> = { n, t, ts }.
       Đọc bằng limitToLast(100), hiển thị theo thứ tự khóa push.
     - Tên người nhắn: đọc từ localStorage 'duo-profile' ({"name": ...})
       giống hệt các game; chưa có tên thì dùng "Khách".
     - Presence: mỗi client ghi /rooms/<CODE>/chatPresence/<clientId>
       kèm onDisconnect tự xóa.
     - Vòng đời lịch sử chat (yêu cầu cốt lõi): chat SỐNG THEO PHÒNG,
       không theo ván — tạo ván mới / đấu lại / về sảnh không đụng vào.
       Chỉ HOST (host=1) mới được xóa, và chỉ ngay lúc khởi tạo: sau khi
       ghi presence của mình, host đọc danh sách presence một lần; nếu
       KHÔNG còn ai khác (mình là người đầu tiên giữ phòng mới) thì xóa
       /rooms/<CODE>/chat. Host tải lại trang trong lúc khách còn đây
       sẽ thấy presence của khách → không xóa. Khách không bao giờ xóa.
     - Module độc lập hoàn toàn với trạng thái game: không đọc/ghi gì
       ngoài nhánh chat/chatPresence của chính nó.
   ===================================================================== */
(function () {
  'use strict';

  var MAX_SHOW = 100;        // số tin tối đa hiển thị (limitToLast) + trần lưu trữ host giữ lại
  var MAX_LEN = 200;         // độ dài tin tối đa (khớp maxlength của input)
  var THROTTLE_MS = 600;     // tối thiểu giữa hai lần gửi
  var NARROW_PX = 640;       // dưới bề ngang này: panel thu gọn mặc định

  /* ---------------- Tiện ích ---------------- */
  function qs(name) {
    try { return new URLSearchParams(window.location.search).get(name); }
    catch (e) { return null; }
  }
  function sanitizeName(s) { return String(s == null ? '' : s).trim().slice(0, 24); }
  function loadMyName() {
    try {
      var raw = window.localStorage.getItem('duo-profile');
      if (!raw) return 'Khách';
      var p = JSON.parse(raw);
      var n = sanitizeName(p && p.name);
      return n || 'Khách';
    } catch (e) { return 'Khách'; }
  }
  function randId(n) {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var s = '';
    for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }

  function init() {
    var code = qs('room');
    if (!code) return; // không có phòng (vd ?local=1) → không làm gì cả
    code = String(code).replace(/[.$#[\]/\s]/g, '');
    if (!code) return;
    var isHost = qs('host') === '1';

    /* Firebase app mặc định do relay.js khởi tạo; thiếu thì thôi, im lặng. */
    if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length ||
        typeof firebase.database !== 'function') return;
    var db;
    try { db = firebase.database(); } catch (e) { return; }
    if (!db) return;

    var myName = loadMyName();
    var clientId = 'c' + randId(16);
    var roomRef = db.ref('rooms/' + code);
    var chatRef = roomRef.child('chat');
    var presenceListRef = roomRef.child('chatPresence');
    var myPresenceRef = presenceListRef.child(clientId);

    /* ---------------- Giao diện ---------------- */
    var style = document.createElement('style');
    style.textContent =
      '#gemgem-chat{position:fixed;right:12px;bottom:12px;width:300px;max-width:calc(100vw - 24px);' +
      'z-index:99990;background:#22153d;border:1px solid #553a8f;border-radius:12px;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.5);color:#efeaff;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
      'overflow:hidden;pointer-events:auto}' +
      '#gemgem-chat .gc-head{display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:pointer;' +
      'background:#2d1b52;user-select:none;-webkit-user-select:none}' +
      '#gemgem-chat .gc-title{font-weight:700;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '#gemgem-chat .gc-badge{display:none;min-width:20px;height:20px;padding:0 6px;border-radius:10px;' +
      'background:#e5484d;color:#fff;font-size:12px;font-weight:700;text-align:center;line-height:20px}' +
      '#gemgem-chat .gc-badge.on{display:block}' +
      '#gemgem-chat .gc-chev{opacity:.75;font-size:12px}' +
      '#gemgem-chat .gc-list{height:240px;overflow-y:auto;padding:8px 10px;display:flex;flex-direction:column;gap:5px}' +
      '#gemgem-chat .gc-msg{word-break:break-word;overflow-wrap:anywhere}' +
      '#gemgem-chat .gc-name{color:#b79cff;font-weight:700}' +
      '#gemgem-chat .gc-empty{opacity:.55;font-style:italic}' +
      '#gemgem-chat .gc-row{display:flex;gap:6px;padding:8px;border-top:1px solid #3a2766}' +
      '#gemgem-chat .gc-input{flex:1;min-width:0;background:#170d2b;border:1px solid #4b3480;border-radius:8px;' +
      'color:#efeaff;padding:7px 9px;font:inherit;outline:none}' +
      '#gemgem-chat .gc-input:focus{border-color:#8b6fe8}' +
      '#gemgem-chat .gc-send{background:#6d4fc4;color:#fff;border:0;border-radius:8px;padding:7px 14px;' +
      'font:inherit;font-weight:700;cursor:pointer}' +
      '#gemgem-chat .gc-send:active{background:#5a3fb0}';
    document.head.appendChild(style);

    var panel = document.createElement('div');
    panel.id = 'gemgem-chat';

    var head = document.createElement('div');
    head.className = 'gc-head';
    var title = document.createElement('span');
    title.className = 'gc-title';
    title.textContent = '💬 Chat · ' + code;
    var badge = document.createElement('span');
    badge.className = 'gc-badge';
    badge.textContent = '0';
    var chev = document.createElement('span');
    chev.className = 'gc-chev';
    head.appendChild(title);
    head.appendChild(badge);
    head.appendChild(chev);

    var body = document.createElement('div');
    var list = document.createElement('div');
    list.className = 'gc-list';
    var emptyNote = document.createElement('div');
    emptyNote.className = 'gc-empty';
    emptyNote.textContent = 'Chưa có tin nhắn nào — chào mọi người đi!';
    list.appendChild(emptyNote);

    var row = document.createElement('div');
    row.className = 'gc-row';
    var input = document.createElement('input');
    input.className = 'gc-input';
    input.type = 'text';
    input.maxLength = MAX_LEN;
    input.placeholder = 'Nhắn tin…';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'none');
    input.setAttribute('autocorrect', 'off');
    input.spellcheck = false;
    var sendBtn = document.createElement('button');
    sendBtn.className = 'gc-send';
    sendBtn.type = 'button';
    sendBtn.textContent = 'Gửi';
    row.appendChild(input);
    row.appendChild(sendBtn);

    body.appendChild(list);
    body.appendChild(row);
    panel.appendChild(head);
    panel.appendChild(body);
    document.body.appendChild(panel);

    /* ---------------- Thu gọn / mở rộng + badge chưa đọc ---------------- */
    var collapsed = false;
    var unread = 0;
    function setCollapsed(c) {
      collapsed = c;
      body.style.display = c ? 'none' : '';
      chev.textContent = c ? '▸' : '▾';
      if (!c) { unread = 0; badge.textContent = '0'; badge.className = 'gc-badge'; scrollBottom(); }
    }
    head.addEventListener('click', function () { setCollapsed(!collapsed); });
    setCollapsed(window.innerWidth < NARROW_PX);

    function scrollBottom() {
      try { list.scrollTop = list.scrollHeight; } catch (e) { /* stub DOM trong harness */ }
    }

    /* ---------------- Hiển thị tin nhắn ----------------
       Mọi nội dung người dùng đều gán qua textContent — không bao giờ
       innerHTML — nên tin nhắn chứa HTML/JS chỉ hiện thành chữ thuần. */
    var nodesByKey = {};   // pushKey -> phần tử .gc-msg
    var msgCount = 0;

    function renderMsg(key, val) {
      if (!val || nodesByKey[key]) return;
      if (emptyNote.parentNode === list) list.removeChild(emptyNote);
      var line = document.createElement('div');
      line.className = 'gc-msg';
      var nameEl = document.createElement('span');
      nameEl.className = 'gc-name';
      nameEl.textContent = String(val.n == null ? 'Khách' : val.n);
      var textEl = document.createElement('span');
      textEl.textContent = ': ' + String(val.t == null ? '' : val.t);
      line.appendChild(nameEl);
      line.appendChild(textEl);
      list.appendChild(line);
      nodesByKey[key] = line;
      msgCount++;
      if (collapsed) {
        unread++;
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.className = 'gc-badge on';
      } else {
        scrollBottom();
      }
    }

    function unrenderMsg(key) {
      var node = nodesByKey[key];
      if (!node) return;
      if (node.parentNode === list) list.removeChild(node);
      delete nodesByKey[key];
      msgCount--;
      if (msgCount <= 0 && emptyNote.parentNode !== list) list.appendChild(emptyNote);
    }

    /* Cắt tỉa nhẹ phía host (sau mỗi lần host gửi): nếu node chat phình
       quá MAX_SHOW tin thì xóa bớt tin cũ nhất. Phía đọc đã giới hạn
       limitToLast(MAX_SHOW) nên đây chỉ là dọn kho lưu trữ. */
    function pruneIfHost() {
      if (!isHost) return;
      chatRef.once('value').then(function (snap) {
        var v = snap && snap.val ? snap.val() : null;
        if (!v) return;
        var keys = Object.keys(v).sort();
        var excess = keys.length - MAX_SHOW;
        for (var i = 0; i < excess; i++) {
          try { chatRef.child(keys[i]).remove(); } catch (e) { /* bỏ qua */ }
        }
      }).catch(function () { /* cắt tỉa lỗi thì thôi, không ảnh hưởng chat */ });
    }

    /* ---------------- Gửi tin ---------------- */
    /* Bộ gõ tiếng Việt (IME): khi đang gõ, Enter chỉ chốt từ chứ không gửi —
       nếu gửi luôn, input bị xoá rồi IME commit nốt từ cuối vào ô trống,
       từ đó bị gửi thành một tin riêng. */
    var composing = false;
    input.addEventListener('compositionstart', function () { composing = true; });
    input.addEventListener('compositionend', function () { composing = false; });

    var lastSendAt = 0;
    function doSend() {
      if (composing) return;
      var text = String(input.value == null ? '' : input.value).trim().slice(0, MAX_LEN);
      if (!text) return;
      var now = Date.now();
      if (now - lastSendAt < THROTTLE_MS) return;
      lastSendAt = now;
      input.value = '';
      if (document.activeElement !== input) input.focus();
      try {
        chatRef.push({ n: myName, t: text, ts: firebase.database.ServerValue.TIMESTAMP });
      } catch (e) { input.value = text; return; }
      scrollBottom();
      pruneIfHost();
    }
    sendBtn.addEventListener('click', doSend);
    /* Không để phím gõ trong ô chat lọt ra ngoài (game nghe phím mũi tên…) */
    ['keydown', 'keyup', 'keypress'].forEach(function (evt) {
      input.addEventListener(evt, function (e) {
        e.stopPropagation();
        // Đang gõ IME (isComposing / cờ composing / keyCode 229) thì Enter chỉ
        // chốt từ — không gửi (và không preventDefault để IME xử lý bình thường).
        if (evt === 'keydown' && (e.key === 'Enter' || e.keyCode === 13) &&
            !e.isComposing && !composing && e.keyCode !== 229) doSend();
      });
    });

    /* ---------------- Presence + vòng đời lịch sử ---------------- */
    try { myPresenceRef.onDisconnect().remove(); } catch (e) { /* bỏ qua */ }
    var presenceReady;
    try {
      presenceReady = myPresenceRef.set({ ts: firebase.database.ServerValue.TIMESTAMP });
    } catch (e) { presenceReady = null; }

    if (isHost) {
      /* Chỉ host, chỉ một lần lúc khởi tạo: ghi presence của mình xong,
         đọc lại danh sách — nếu chỉ có mình (phòng mới tinh, chưa ai vào)
         thì xóa sạch chat cũ. Còn bất kỳ ai khác → giữ nguyên lịch sử. */
      Promise.resolve(presenceReady).then(function () {
        return presenceListRef.once('value');
      }).then(function (snap) {
        var v = snap && snap.val ? snap.val() : null;
        var others = 0;
        if (v) {
          for (var k in v) {
            if (Object.prototype.hasOwnProperty.call(v, k) && k !== clientId) others++;
          }
        }
        if (others === 0) {
          try { chatRef.remove(); } catch (e) { /* bỏ qua */ }
        }
      }).catch(function () { /* đọc presence lỗi → an toàn nhất là KHÔNG xóa */ });
    }

    /* ---------------- Nhận tin ---------------- */
    chatRef.limitToLast(MAX_SHOW).on('child_added', function (snap) {
      renderMsg(snap.key, snap.val());
    });
    chatRef.on('child_removed', function (snap) {
      unrenderMsg(snap.key);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
