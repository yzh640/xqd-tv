
(function () {
  var KEY = 'wtb_guide_member_v1';
  var CLIENT_BUILD = '20261113-257';
  var RELOAD_KEY = 'wtb_member_reload_v1';
  var reloading = false;
  var app = document.getElementById('app');
  var mask = document.getElementById('mask');
  var sheetbox = document.getElementById('sheetbox');
  var me = null, data = null, errText = '', busy = false;
  var clockOffset = 0;
  var lastMemberSig = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clockText() {
    var t = new Date(Date.now() + clockOffset + 8 * 3600 * 1000);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()) +
      ' ' + pad2(t.getUTCHours()) + ':' + pad2(t.getUTCMinutes()) + ':' + pad2(t.getUTCSeconds());
  }
  function stampRefresh() {
    var el = document.getElementById('refreshStamp');
    if (!el) return;
    el.hidden = false;
    el.textContent = '刷新时间：' + clockText().slice(11, 16);
  }
  function hideRefreshStamp() {
    var el = document.getElementById('refreshStamp');
    if (el) el.hidden = true;
  }
  function startClock() {
    var el = document.getElementById('when');
    function tick() { if (el) el.textContent = clockText().slice(5); }
    tick(); setInterval(tick, 1000);
    fetch('/api/health', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      var s = Date.parse(j.now);
      if (!isNaN(s)) { clockOffset = s - Date.now(); tick(); }
    }).catch(function () { });
  }

  function saved() {
    try { var v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }

  // 部署版本变化时让已登录页面自动换成新页面内容；localStorage 里的登录令牌不动。
  function checkBuild(build) {
    if (!build || build === CLIENT_BUILD || reloading) return false;
    try {
      if (sessionStorage.getItem(RELOAD_KEY) === build) return false;
      sessionStorage.setItem(RELOAD_KEY, build);
    } catch (e) { }
    reloading = true;
    try {
      var u = new URL(location.href);
      u.searchParams.set('_v', build);
      location.replace(u.toString());
    } catch (e) {
      location.reload();
    }
    return true;
  }
  function remember(m) { try { localStorage.setItem(KEY, JSON.stringify({ id: m.id, name: m.name, sid: m.sid, token: m.token || '' })); } catch (e) { } }
  function forget() { localStorage.removeItem(KEY); me = null; data = null; hideRefreshStamp(); }
  function goLogin(msg) {
    try { if (msg) sessionStorage.setItem('wtb_login_msg', msg); } catch (e) { }
    location.replace('/login?role=member');
  }
  function logout() {
    forget();
    goLogin('');
  }
  function kickout(msg) {
    forget();
    goLogin(msg || '账号已在另一台设备登录');
  }

  /* ---------- 扫码签到 ---------- */
  var scanLoader = null;

  // 统一用本地 jsQR 解码：不依赖浏览器是否带 BarcodeDetector，避免部分手机“有原生接口但识别不出来”
  function scanDecoderReady() {
    if (window.jsQR) return Promise.resolve();
    if (!scanLoader) {
      scanLoader = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'vendor/jsqr.js';
        s.onload = function () { resolve(); };
        s.onerror = function () { scanLoader = null; reject(new Error('扫码组件加载失败')); };
        document.head.appendChild(s);
      });
    }
    return scanLoader;
  }

  function scanJsQR(canvas) {
    if (!window.jsQR) return '';
    try {
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var hit = window.jsQR(img.data, canvas.width, canvas.height);
      return hit && hit.data ? hit.data : '';
    } catch (e) { return ''; }
  }

  function scanCanvas(canvas) {
    return scanDecoderReady().then(function () { return scanJsQR(canvas); });
  }

  // 只认本系统 /sign.html?c=...，其他二维码一律不打开
  function scanCodeFromText(text) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return '';
    var u;
    try { u = new URL(raw, location.origin); } catch (e) { return ''; }
    if (u.pathname.toLowerCase() !== '/sign.html') return '';
    var same = u.origin === location.origin;
    var ourPages = /^https:\/\/([a-z0-9-]+\.)?xqd-tv\.pages\.dev$/.test(u.origin);
    if (!same && !ourPages) return '';
    var code = u.searchParams.get('c') || '';
    if (!code || code.length > 160) return '';
    return code;
  }

  function openScan() {
    if (!me) { toast('请先登录'); return; }
    if (document.querySelector('.scan-mask')) return;

    var closed = false, stream = null, timer = null, busy = false, submitting = false;
    var camReady = false, decoderReady = false, loopStarted = false;
    var track = null, visualZoom = 1;
    var work = document.createElement('canvas');
    var wctx = work.getContext('2d', { willReadFrequently: true });

    var overlay = document.createElement('div');
    overlay.className = 'scan-mask';
    overlay.innerHTML =
      '<div class="scan-box">' +
        '<div class="scan-head"><h3>扫码签到</h3><button class="scan-x" type="button" aria-label="关闭">×</button></div>' +
        '<div class="scan-stage"><video playsinline muted></video><div class="scan-frame"></div></div>' +
        '<div class="scan-status">正在打开相机…</div>' +
        '<div class="scan-alt"><button type="button">从相册选择二维码</button><input type="file" accept="image/*" hidden></div>' +
      '</div>';
    document.body.appendChild(overlay);

    var video = overlay.querySelector('video');
    var status = overlay.querySelector('.scan-status');
    var file = overlay.querySelector('input[type=file]');
    var fileBtn = overlay.querySelector('.scan-alt button');
    var stage = overlay.querySelector('.scan-stage');
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function say(text, bad) {
      status.textContent = text;
      status.className = 'scan-status' + (bad ? ' bad' : '');
    }
    function applyCssZoom(z) {
      visualZoom = Math.max(1, Math.min(1.75, z));
      video.style.transform = visualZoom > 1.02 ? 'scale(' + visualZoom + ')' : 'none';
    }
    function setVisualZoom(z) {
      if (closed || !track) return;
      var target = Math.max(1, Math.min(2.4, z));
      try {
        var caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.zoom && caps.zoom.max > caps.zoom.min) {
          var nz = Math.min(caps.zoom.max, Math.max(caps.zoom.min, target));
          track.applyConstraints({ advanced: [{ zoom: nz }] }).then(function () {
            visualZoom = nz;
            video.style.transform = 'none';
          }).catch(function () { applyCssZoom(target); });
          return;
        }
      } catch (e) { }
      applyCssZoom(target);
    }
    function onEsc(e) {
      if (e.key === 'Escape') closeScan();
    }
    function onHide() {
      cleanup();
    }
    function cleanup() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try {
        if (stream) {
          stream.getTracks().forEach(function (t) { t.stop(); });
        }
      } catch (e) { }
      stream = null;
      try { video.srcObject = null; } catch (e) { }
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('pagehide', onHide);
      document.body.style.overflow = prevOverflow;
      overlay.remove();
    }
    function closeScan() {
      cleanup();
    }
    function showDone(already) {
      cleanup();
      var box = document.createElement('div');
      box.className = 'scan-result';
      box.innerHTML =
        '<div class="scan-result-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"></path></svg></div>' +
        '<div class="scan-result-t">' + (already ? '已签到' : '签到成功') + '</div>' +
        '<div class="scan-result-s">' + (already ? '这场活动已经签过，不用重复签' : '已记录本次签到') + '</div>';
      document.body.appendChild(box);
      setTimeout(function () { if (typeof memberAutoTick === 'function') memberAutoTick(); }, 200);
      setTimeout(function () { box.classList.add('hide'); }, 4700);
      setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 5000);
    }
    function submitScan(code) {
      if (submitting) return;
      submitting = true;
      loopStarted = false;
      clearTimeout(timer);
      say('正在签到…');
      var payload = { code: code };
      if (me && me.id) payload.personId = me.id;
      else if (me) { payload.name = me.name; payload.sid = me.sid; }
      fetch('/api/sign', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(payload)
      }).then(function (r) {
        return r.json().catch(function () { return { ok: false, error: '签到请求失败，请重试' }; });
      }).then(function (j) {
        submitting = false;
        if (closed) return;
        if (j && j.ok) { showDone(!!j.already); return; }
        say((j && j.error) || '签到失败，请重试', true);
      }).catch(function () {
        submitting = false;
        if (!closed) say('网络不通，签到失败，请重试', true);
      });
    }
    function accept(text) {
      if (closed) return;
      var code = scanCodeFromText(text);
      if (!code) {
        say('不是签到二维码，请扫活动签到码', true);
        timer = setTimeout(loop, 900);
        return;
      }
      say('已识别，正在签到…');
      timer = setTimeout(function () { if (!closed) submitScan(code); }, 100);
    }
    // 自动放大识别：先扫中心取景框附近，再逐级缩小裁切范围并放大，
    // 二维码在画面里较小时也能得到足够的像素；最后回退整帧，兼顾边缘位置。
    var cropRatios = [0.72, 0.5, 0.34, 0.24];
    function scanCrop(i) {
      if (closed || !loopStarted) { busy = false; return; }
      var vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) { busy = false; timer = setTimeout(loop, 250); return; }
      if (i < cropRatios.length) {
        var side = Math.min(vw, vh) * cropRatios[i];
        var size = Math.round(Math.min(720, Math.max(600, side)));
        work.width = size;
        work.height = size;
        wctx.imageSmoothingEnabled = size < side;
        wctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, size, size);
        scanCanvas(work).then(function (text) {
          if (closed) { busy = false; return; }
          if (text) { busy = false; accept(text); return; }
          scanCrop(i + 1);
        }).catch(function () {
          if (!closed) scanCrop(i + 1);
        });
        return;
      }
      // 整帧兜底：二维码不在中心框内时仍有机会识别
      var w = Math.min(vw, 1280);
      var h = Math.round(vh * w / vw);
      work.width = w;
      work.height = h;
      wctx.imageSmoothingEnabled = w < vw;
      wctx.drawImage(video, 0, 0, w, h);
      scanCanvas(work).then(function (text) {
        busy = false;
        if (closed) return;
        if (text) accept(text);
        else timer = setTimeout(loop, 220);
      }).catch(function () {
        busy = false;
        if (!closed) timer = setTimeout(loop, 300);
      });
    }
    function loop() {
      if (closed || !loopStarted) return;
      if (!video.videoWidth || video.readyState < 2) {
        timer = setTimeout(loop, 250);
        return;
      }
      if (busy) {
        timer = setTimeout(loop, 220);
        return;
      }
      busy = true;
      scanCrop(0);
    }
    function maybeLoop() {
      if (camReady && decoderReady && !loopStarted) {
        loopStarted = true;
        say('对准二维码，自动识别 · 模糊可轻触画面对焦');
        loop();
      }
    }
    function decodeFile(f) {
      if (!f) return;
      say('正在识别图片…');
      scanDecoderReady().then(function () {
        return createImageBitmap(f);
      }).then(function (bmp) {
        var w = Math.min(bmp.width, 1000);
        var h = Math.round(bmp.height * w / bmp.width);
        work.width = w;
        work.height = h;
        wctx.drawImage(bmp, 0, 0, w, h);
        return scanCanvas(work);
      }).then(function (text) {
        if (closed) return;
        if (text) accept(text);
        else say('图片里没有识别到签到二维码', true);
      }).catch(function (e) {
        if (!closed) say((e && e.message) || '图片识别失败，换一张试试', true);
      });
    }

    overlay.querySelector('.scan-x').onclick = closeScan;
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeScan(); });
    document.addEventListener('keydown', onEsc);
    window.addEventListener('pagehide', onHide);

    fileBtn.onclick = function () { file.click(); };
    file.onchange = function () {
      var f = file.files && file.files[0];
      file.value = '';
      decodeFile(f);
    };

    scanDecoderReady().then(function () {
      decoderReady = true;
      maybeLoop();
    }).catch(function () {
      say('扫码组件加载失败，可从相册选择二维码图片', true);
    });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      say('当前浏览器不支持直接扫码，可从相册选择二维码图片', true);
      return;
    }
    function applyFocus() {
      if (!track || closed) return;
      try {
        var caps = track.getCapabilities ? track.getCapabilities() : {};
        var adv = [];
        if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) adv.push({ focusMode: 'continuous' });
        if (caps.exposureMode && caps.exposureMode.indexOf('continuous') >= 0) adv.push({ exposureMode: 'continuous' });
        if (adv.length) track.applyConstraints({ advanced: adv }).catch(function () { });
        if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) {
          track.applyConstraints({ focusMode: 'continuous' }).catch(function () { });
        }
      } catch (e) { }
    }
    function upgradeResolution() {
      if (!track || closed) return;
      try {
        var caps = track.getCapabilities ? track.getCapabilities() : {};
        var set = track.getSettings ? track.getSettings() : {};
        var w = set.width || 0, h = set.height || 0;
        if (Math.max(w, h) >= 1600) return;
        var iw = Math.min(1920, (caps.width && caps.width.max) || 1920);
        var ih = Math.min(1080, (caps.height && caps.height.max) || 1080);
        if (iw > (set.width || 0)) {
          track.applyConstraints({ width: { ideal: iw }, height: { ideal: ih } }).catch(function () { });
        }
      } catch (e) { }
    }
    stage.addEventListener('click', function () {
      if (!track || closed || submitting) return;
      try {
        var caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.focusMode && caps.focusMode.indexOf('single-shot') >= 0) {
          say('正在重新对焦…');
          track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] }).then(function () {
            setTimeout(function () {
              applyFocus();
              if (!closed) say('对准二维码，自动识别 · 模糊可轻触画面对焦');
            }, 700);
          }).catch(function () { applyFocus(); });
        }
      } catch (e) { }
    });
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30, max: 30 }
      }
    }).then(function (s) {
      stream = s;
      try { track = s.getVideoTracks ? s.getVideoTracks()[0] : null; } catch (e) { track = null; }
      video.srcObject = s;
      var play = video.play();
      if (play && play.catch) play.catch(function () { });
      upgradeResolution();
      applyFocus();
      setTimeout(upgradeResolution, 600);
      setTimeout(applyFocus, 900);
      setTimeout(applyFocus, 2200);
      // 自动放大画面：优先摄像头原生 zoom；不支持时退到温和的 CSS 放大。
      setTimeout(function () { setVisualZoom(1.4); }, 2000);
      setTimeout(function () { setVisualZoom(1.7); }, 4000);
      setTimeout(function () { setVisualZoom(2.0); }, 6000);
      camReady = true;
      if (!decoderReady) say('正在加载识别组件…');
      maybeLoop();
    }).catch(function (e) {
      var denied = e && /NotAllowed|Permission|denied/i.test(String(e.name || e.message || ''));
      say(denied ? '没有相机权限，可从相册选择二维码图片' : '无法打开相机，可从相册选择二维码图片', true);
      stage.style.display = 'none';
    });
  }
  window.openScan = openScan;
  window.logout = logout;

  var loginLeaving = false;
  function leaveLogin(to) {
    if (loginLeaving) return;
    loginLeaving = true;
    saveAuraSnapshot();
    var card = document.querySelector('.sheet');
    var dest = to === 'admin' ? '/admin' : '/';
    var go = function () {
      try { sessionStorage.setItem(FLIP_KEY, JSON.stringify({ to: to, ts: Date.now() })); } catch (e) { }
      location.href = dest;
    };
    if (!card || prefersReducedMotion()) { go(); return; }
    card.classList.add('flip-card', 'flip-out');
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      go();
    };
    card.addEventListener('animationend', function (e) { if (e.target === card) finish(); });
    setTimeout(finish, 120);
  }
  window.goAdmin = function () { leaveLogin('admin'); };
  function playLoginFlip(selector) {
    try {
      var raw = sessionStorage.getItem(FLIP_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      sessionStorage.removeItem(FLIP_KEY);
      if (!d || d.to !== 'member' || !d.ts || Date.now() - d.ts > 20000) return;
    } catch (e) { return; }
    if (prefersReducedMotion()) return;
    var el = document.querySelector(selector);
    if (!el) return;
    el.classList.add('flip-card', 'flip-in');
    var done = function () { el.classList.remove('flip-card', 'flip-in'); };
    el.addEventListener('animationend', function (e) { if (e.target === el) done(); });
    setTimeout(done, 480);
  }

  /* ---------- 登录 ---------- */
  function viewLogin(pref) {
    return '<h1>登录</h1>' +
      '<div class="gap"></div>' +
      '<div class="q"><span class="req">*</span>1.姓名</div>' +
      '<input type="text" id="nm" autocomplete="name" placeholder="填你自己的姓名" value="' + esc((pref && pref.name) || '') + '">' +
      '<div class="gap"></div>' +
      '<div class="q"><span class="req">*</span>2.学号</div>' +
      '<input type="tel" id="sid" inputmode="numeric" autocomplete="off" maxlength="20" placeholder="填完整学号" value="' + esc((pref && pref.sid) || '') + '">' +
      '<div class="gap"></div>' +
      '<button class="submit" id="go">进入</button>' +
      '<div id="errbox"></div>' +
      '<div style="text-align:center;margin-top:16px"><button class="linkish" onclick="goAdmin();return false">管理员入口</button></div>';
  }

  function loginErr(msg) {
    var box = document.getElementById('errbox');
    if (box) box.innerHTML = '<div class="err"><div class="big">需重新登录</div><div class="sm">' + esc(msg) + '</div></div>';
  }

  function showBootSkeleton() {
    var el = document.getElementById('bootSkel');
    if (el) el.classList.add('on');
  }
  var AURA_MOBILE = window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
  var AURA_MIN = AURA_MOBILE ? 6 : 5, AURA_MAX = AURA_MOBILE ? 6 : 8, AURA_POOL = 9;
  var AURA_STORE_KEY = 'wtb_login_aura_v2';
  var FLIP_KEY = 'wtb_login_flip_v1';
  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function loadAuraSnapshot() {
    try {
      var raw = sessionStorage.getItem(AURA_STORE_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.v !== 2 || !d.ts || Date.now() - d.ts > 120000 || !d.blobs || d.blobs.length !== AURA_POOL) {
        sessionStorage.removeItem(AURA_STORE_KEY);
        return null;
      }
      return d;
    } catch (e) { return null; }
  }
  function saveAuraSnapshot() {
    var el = document.getElementById('loginAura');
    if (!el || !el._blobs) return;
    try {
      var data = {
        v: 2, ts: Date.now(), t0: el._t0 || Date.now(), active: el._active || AURA_MIN,
        order: el._order || null, w: window.innerWidth, h: window.innerHeight,
        blobs: el._blobs.map(function (b) {
          return {
            x: b._x, y: b._y, hx: b._homeX, hy: b._homeY, range: b._range,
            ang: b._ang, speed: b._speed, tb: b._turnBias, tf: b._turnFreq,
            sf: b._speedFreq, ph: b._ph, ph2: b._ph2,
            w: b.style.width, h: b.style.height,
            cx: b.style.getPropertyValue('--cx'), cy: b.style.getPropertyValue('--cy'),
            c: b.style.getPropertyValue('--c'), anim: b.style.getPropertyValue('--anim'),
            dur: parseFloat(b.style.getPropertyValue('--dur')) || 5, d0: b._delay0 || 0
          };
        })
      };
      sessionStorage.setItem(AURA_STORE_KEY, JSON.stringify(data));
    } catch (e) { }
  }
  window.addEventListener('pagehide', saveAuraSnapshot);
  document.addEventListener('visibilitychange', function () {
    var el = document.getElementById('loginAura');
    if (!el) return;
    if (document.hidden) {
      if (el._pauseAura) el._pauseAura();
      else el.classList.add('aura-paused');
      saveAuraSnapshot();
    } else {
      if (el._resumeAura) el._resumeAura();
      else el.classList.remove('aura-paused');
    }
  });
  function auraShow(b, on) {
    if (AURA_MOBILE) {
      if (on) { b.style.display = ''; b.removeAttribute('data-off'); b.style.removeProperty('opacity'); }
      else { b.style.display = 'none'; }
      return;
    }
    if (on) {
      b.removeAttribute('data-off');
      b.style.removeProperty('opacity');
    } else {
      b.setAttribute('data-off', '1');
      b.style.setProperty('opacity', '0', 'important');
    }
  }
  function ensureLoginAura() {
    var el = document.getElementById('loginAura');
    var snap = loadAuraSnapshot();
    var now = Date.now();
    if (el && el._ready) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'loginAura';
      el.className = 'login-aura';
      el.setAttribute('aria-hidden', 'true');
      var html = '';
      for (var k = 0; k < AURA_POOL; k++) html += '<i></i>';
      el.innerHTML = html;
      document.body.appendChild(el);
    }
    var blobs = [].slice.call(el.querySelectorAll('i'));
    if (!blobs.length) {
      var html2 = '';
      for (var k2 = 0; k2 < AURA_POOL; k2++) html2 += '<i></i>';
      el.innerHTML = html2;
      blobs = [].slice.call(el.querySelectorAll('i'));
    }
    el._blobs = blobs;
    el._ready = true;
    el._t0 = snap ? snap.t0 : now;
    if (snap && snap.order && snap.order.length === AURA_POOL) el._order = snap.order;
    var W = window.innerWidth, H = window.innerHeight;
    blobs.forEach(function (b, i) {
      var s = snap && snap.blobs ? snap.blobs[i] : null;
      if (s) {
        b.style.width = s.w || '52vw';
        b.style.height = s.h || '52vh';
        b.style.setProperty('--cx', s.cx || '38%');
        b.style.setProperty('--cy', s.cy || '38%');
        b.style.setProperty('--c', s.c || 'var(--c' + (i % 5 + 1) + ')');
        b.style.setProperty('--anim', s.anim || 'aura' + ['A', 'B', 'C', 'D'][i % 4]);
        b.style.setProperty('--dur', (s.dur || 5) + 's');
        b._x = s.x; b._y = s.y;
        b._homeX = (typeof s.hx === 'number') ? s.hx : 0.167 + (i % 3) * 0.333;
        b._homeY = (typeof s.hy === 'number') ? s.hy : 0.167 + Math.floor(i / 3) * 0.333;
        b._range = (typeof s.range === 'number') ? s.range : 0;
        b._ang = s.ang; b._speed = s.speed;
        b._turnBias = s.tb; b._turnFreq = s.tf; b._speedFreq = s.sf;
        b._ph = s.ph; b._ph2 = s.ph2;
        b._delay0 = s.d0 || 0;
        var dur = Math.max(1, s.dur || 5);
        var elapsed = (now - el._t0) / 1000 - b._delay0;
        var phase = ((elapsed % dur) + dur) % dur;
        b.style.setProperty('--delay', (-phase).toFixed(3) + 's');
      } else {
        var col = i % 3, row = Math.floor(i / 3);
        var gx = 0.167 + col * 0.333, gy = 0.167 + row * 0.333;
        var roam = (i === 1 || i === 3 || i === 5 || i === 7);
        b.style.width = (44 + Math.random() * 28).toFixed(1) + 'vw';
        b.style.height = (44 + Math.random() * 28).toFixed(1) + 'vh';
        b.style.setProperty('--cx', (15 + Math.random() * 70).toFixed(0) + '%');
        b.style.setProperty('--cy', (15 + Math.random() * 70).toFixed(0) + '%');
        b.style.setProperty('--c', 'var(--c' + (i % 5 + 1) + ')');
        b.style.setProperty('--anim', 'aura' + ['A', 'B', 'C', 'D'][i % 4]);
        b.style.setProperty('--dur', (3.5 + Math.random() * 3.2).toFixed(1) + 's');
        b._delay0 = -(Math.random() * 6);
        b.style.setProperty('--delay', b._delay0.toFixed(1) + 's');
        b._x = (gx + (Math.random() * 0.14 - 0.07)) * W;
        b._y = (gy + (Math.random() * 0.14 - 0.07)) * H;
        b._homeX = gx;
        b._homeY = gy;
        b._range = roam ? 0 : (i === 4 ? 0.42 : 0.46) * Math.max(W, H);
        b._ang = Math.random() * Math.PI * 2;
        b._speed = (0.065 + Math.random() * 0.085) * Math.min(W, H);
        b._turnBias = (Math.random() * 0.5 - 0.25);
        b._turnFreq = 0.25 + Math.random() * 0.85;
        b._speedFreq = 0.35 + Math.random() * 0.9;
        b._ph = Math.random() * Math.PI * 2;
        b._ph2 = Math.random() * Math.PI * 2;
      }
      b.style.setProperty('--x', b._x.toFixed(1) + 'px');
      b.style.setProperty('--y', b._y.toFixed(1) + 'px');
      b._hw = b.offsetWidth ? b.offsetWidth / 2 : 0;
      b._hh = b.offsetHeight ? b.offsetHeight / 2 : 0;
    });
    function auraOrder(fresh) {
      if (!fresh && el._order) return el._order;
      var core = [0, 2, 4, 6, 8], edge = [1, 3, 5, 7];
      for (var j = edge.length - 1; j > 0; j--) {
        var r = Math.floor(Math.random() * (j + 1));
        var t = edge[j]; edge[j] = edge[r]; edge[r] = t;
      }
      el._order = core.concat(edge);
      return el._order;
    }
    function auraCount(n, fresh) {
      n = Math.max(AURA_MIN, Math.min(AURA_MAX, n));
      auraOrder(fresh).forEach(function (idx, i) { auraShow(blobs[idx], i < n); });
      el._active = n;
    }
    auraCount(snap && snap.active ? snap.active : (AURA_MIN + Math.floor(Math.random() * (AURA_MAX - AURA_MIN + 1))), false);
    var countTick = function () {
      if (!document.body.contains(el)) { if (el._timer) { clearInterval(el._timer); el._timer = 0; } return; }
      var cur = el._active || AURA_MIN;
      var next = cur >= AURA_MAX ? cur - 1 : (cur <= AURA_MIN ? cur + 1 : (Math.random() < .5 ? cur - 1 : cur + 1));
      auraCount(next, false);
    };
    var startCount = function () { if (!el._timer) el._timer = setInterval(countTick, 8000); };
    el._startCount = AURA_MOBILE ? null : startCount;
    if (!AURA_MOBILE) startCount();

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    var last = 0;
    function frame(now) {
      if (!document.body.contains(el)) return;
      if (!last) last = now;
      var minGap = AURA_MOBILE ? 32 : 22;
      if (now - last < minGap) { el._raf = requestAnimationFrame(frame); return; }
      var dt = Math.min(0.055, (now - last) / 1000);
      last = now;
      var t = now / 1000;
      for (var qi = 0; qi < blobs.length; qi++) {
        var b = blobs[qi];
        if (b.getAttribute('data-off') === '1' || b.style.display === 'none') continue;
        var speed = b._speed * (0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * b._speedFreq + b._ph2)));
        b._ang += (b._turnBias + Math.sin(t * b._turnFreq + b._ph) * 0.30 + Math.sin(t * b._turnFreq * 2.3 + b._ph2) * 0.12) * dt;
        var nx = b._x + Math.cos(b._ang) * speed * dt;
        var ny = b._y + Math.sin(b._ang) * speed * dt;
        if (b._range) {
          var hx = b._homeX * W, hy = b._homeY * H;
          var dx = hx - nx, dy = hy - ny;
          var dd = Math.sqrt(dx * dx + dy * dy);
          if (dd > b._range) {
            var target = Math.atan2(dy, dx);
            var diff = ((target - b._ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
            b._ang += diff * 0.6 * dt;
          }
        }
        var pad = 72;
        var outL = -(b._hw + pad), outR = W + b._hw + pad;
        var outT = -(b._hh + pad), outB = H + b._hh + pad;
        var jitter = function () { return (Math.random() - .5) * .6; };
        if (nx < outL) { nx = outR; ny = Math.random() * H; b._ang = Math.PI + jitter(); }
        else if (nx > outR) { nx = outL; ny = Math.random() * H; b._ang = jitter(); }
        if (ny < outT) { ny = outB; nx = Math.random() * W; b._ang = Math.PI / 2 + jitter(); }
        else if (ny > outB) { ny = outT; nx = Math.random() * W; b._ang = -Math.PI / 2 + jitter(); }
        b._x = nx; b._y = ny;
        var sx = 1 + Math.sin(t * 0.11 + b._ph) * 0.08;
        var sy = 1 + Math.cos(t * 0.13 + b._ph2) * 0.07;
        var rot = Math.sin(t * 0.06 + b._ph) * 5;
        b.style.transform = 'translate3d(' + nx.toFixed(1) + 'px,' + ny.toFixed(1) + 'px,0) translate(-50%,-50%) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ') rotate(' + rot.toFixed(2) + 'deg)';
      }
      el._raf = requestAnimationFrame(frame);
    }
    var startLoop = function () { if (!el._raf) el._raf = requestAnimationFrame(frame); };
    el._startLoop = startLoop;
    el._pauseAura = function () {
      el.classList.add('aura-paused');
      if (el._raf) { cancelAnimationFrame(el._raf); el._raf = 0; }
      if (el._timer) { clearInterval(el._timer); el._timer = 0; }
    };
    el._resumeAura = function () {
      el.classList.remove('aura-paused');
      last = 0;
      if (el._startLoop) el._startLoop();
      if (el._startCount) el._startCount();
    };
    el._raf = requestAnimationFrame(frame);
  }
  function removeLoginAura() {
    var el = document.getElementById('loginAura');
    if (!el) return;
    if (el._timer) clearInterval(el._timer);
    if (el._raf) cancelAnimationFrame(el._raf);
    try { sessionStorage.removeItem(AURA_STORE_KEY); } catch (e) { }
    el.remove();
  }
  function hideBootSkeleton() {
    var el = document.getElementById('bootSkel');
    if (el) el.classList.remove('on');
    document.documentElement.classList.remove('boot-start');
  }

  function bindLogin() {
    var nm = document.getElementById('nm'), sid = document.getElementById('sid');
    if (!nm || !sid) return;
    document.getElementById('go').onclick = function () {
      var n = nm.value.trim(), s = sid.value.trim();
      if (!n) { nm.focus(); return; }
      if (!s) { sid.focus(); return; }
      showBootSkeleton();
      login(n, s);
    };
  }

  function login(name, sid) {
    fetch('/api/member', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ name: name, sid: sid })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || '登录失败');
      load(name, sid, j.token);
    }).catch(function (e) {
      hideBootSkeleton();
      goLogin(e.message || '网络不通');
    });
  }

  function load(name, sid, token) {
    var url = '/api/member?name=' + encodeURIComponent(name) + '&sid=' + encodeURIComponent(sid) +
      '&token=' + encodeURIComponent(token || '');
    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) {
          if (j.kicked) { kickout(j.error); return; }
          throw new Error(j.error || '读取失败');
        }
        j.me.token = j.token || '';
        me = j.me; data = j;
        remember(me);
        if (checkBuild(j.build)) return;
        lastMemberSig = memberSig(j);
        var orgEl = document.getElementById('org');
        if (orgEl && j.me && j.me.deptName) orgEl.textContent = j.me.deptName;
        document.title = ((j.me && j.me.deptName) || '电视台') + ' · 成员入口';
        stampRefresh();
        errText = '';
        render();
      })
      .catch(function (e) {
        hideBootSkeleton();
        if (me) { errText = e.message; render(); }
        else { goLogin(e.message || '网络不通'); }
      });
  }

  /* ---------- 已登录首页 ---------- */
  function phaseOf(m) {
    var d = m.date || '', st = (m.start || '00:00').slice(0, 5), en = (m.end || m.start || '23:59').slice(0, 5);
    var t0 = new Date(d + 'T' + st + ':00').getTime(), t1 = new Date(d + 'T' + en + ':00').getTime();
    var now = Date.now();
    if (isNaN(t0)) return '待开始';
    if (t1 <= t0) t1 = t0 + 3600000;
    if (now < t0) return '待开始';
    if (now < t1) return '进行中';
    return '已结束';
  }

  function dayCN(s) {
    var d = new Date(String(s || '').trim() + 'T00:00:00');
    if (isNaN(d.getTime())) return '';
    return '周' + '日一二三四五六'.charAt(d.getDay());
  }

  // 请假申请在活动开始后 5 分钟截止；没填开始时间的活动保持原规则
  function leaveClosed(m) {
    var d = String(m.date || '').trim();
    var st = String(m.start || '').trim().slice(0, 5);
    if (!d || !st) return false;
    var t = new Date(d + 'T' + st + ':00').getTime();
    return !isNaN(t) && Date.now() > t + 5 * 60 * 1000;
  }

  function pollRemainText(p) {
    var deadline = typeof p === 'string' ? p : (p && p.deadline);
    if (!deadline) return '';
    var s = String(deadline).trim().replace(' ', 'T');
    if (s.length === 16) s += ':00';
    var t = new Date(s).getTime();
    if (isNaN(t)) return '';
    var mins = Math.max(0, Math.ceil((t - (Date.now() + clockOffset)) / 60000));
    var d = Math.floor(mins / 1440);
    var h = Math.floor((mins % 1440) / 60);
    var m = mins % 60;
    return '还剩 ' + d + ' 天 ' + pad2(h) + ':' + pad2(m);
  }

  function updatePollRemain() {
    [].forEach.call(document.querySelectorAll('.poll-remain'), function (el) {
      var txt = pollRemainText(el.getAttribute('data-until') || '');
      if (txt && txt !== el.textContent) el.textContent = txt;
    });
  }

  function meetingsBlock() {
    var list = (data.meetings || []).filter(function (m) {
      return !m.archived && phaseOf(m) !== '已结束';
    });
    if (!list.length) return '<div class="empty">暂无活动。</div>';
    return list.map(function (m) {
      var ph = phaseOf(m);
      var cls = ph === '进行中' ? 'ok' : ph === '已结束' ? 'ok' : '';
      var poll = m.poll;
      var tags = '<span class="tag ' + cls + '">' + esc(ph) + '</span>';
      if (m.type) tags += '<span class="tag">' + esc(m.type) + '</span>';
      if (poll && poll.open) tags += '<span class="tag brand">时间投票中</span>';
      if (poll && !poll.open && (poll.result || poll.resultOptionId)) tags += '<span class="tag ok">时间已定</span>';
      if (m.mine && !m.leave) tags += '<span class="tag brand">我应到</span>';
      if (m.signed) tags += '<span class="tag ok">已签到</span>';
      if (m.leave) tags += '<span class="tag warn">已请假</span>';
      if (m.dept === 'station') tags += '<span class="tag brand">全台</span>';

      var proj = '';
      if (m.type === '拍摄任务' && (m.projects || []).length) {
        var shownProjs = m.myProject ? m.projects.filter(function (p) { return p.joined; }) : m.projects;
        tags += shownProjs.map(function (p) {
          var cls = !p.joined ? 'pj' : (p.role === '报名' ? 'pj-mine' : 'pj-must');
          var lead = !p.joined ? '' : (p.role === '报名' ? '已报名　' : '必到　');
          return '<span class="tag ' + cls + '">' + lead + esc(p.name) +
            ' ' + p.taken + '/' + p.need + '</span>';
        }).join('');
        proj = '<button class="cta" data-mid="' + esc(m.id) + '">查看项目 / 报名</button>';
      }

      var leaveNote = m.leave ? '<div class="m" style="margin-top:5px;color:var(--ink2)">请假理由：' + esc(m.leave.reason || '未填') + '</div>' : '';
      var hasPollVote = !!(poll && (poll.myVote || (poll.myOptionIds || []).length || poll.myOtherTime));
      var pollNudge = (poll && poll.open && m.mine && !hasPollVote)
        ? '<div class="poll-nudge"><i></i>还没投票，记得选一个时间</div>' : '';
      var leaveBtns = '';
      if (!m.signed && !m.leave && m.mine && ph !== '已结束' && !leaveClosed(m)) {
        leaveBtns += '<button class="mini" data-leave="' + esc(m.id) + '">申请请假</button>';
      } else if (m.leave && !m.signed && ph !== '已结束') {
        leaveBtns += '<button class="mini" data-cancel-leave="' + esc(m.id) + '">取消请假</button>';
      }
      var pollBtn = poll && poll.open ? '<button class="mini" data-poll="' + esc(m.id) + '">' +
        (m.mine ? (hasPollVote ? '修改投票' : '参与投票') : '投票详情') + '</button>' : '';
      var leaveAct = '';
      if (poll && poll.open) {
        // 投票期间请假按钮变成投票，不允许请假
        leaveAct = '<div class="card-act">' + pollBtn + '</div>';
      } else if (pollBtn || leaveBtns) {
        leaveAct = '<div class="card-act">' + pollBtn + leaveBtns + '</div>';
      }
      var myP = (m.projects || []).filter(function (p) { return p.joined; })[0];
      var whenD = myP ? (myP.date || m.date) : m.date;
      var whenS = myP ? (myP.start || m.start) : m.start;
      var whenE = myP ? (myP.end || m.end) : m.end;
      var dEnd = (!myP && m.endDate && m.endDate !== m.date) ? m.endDate : '';
      var mustCard = !!m.mine || (m.projects || []).some(function (p) { return p.joined && p.role === '指定'; });
      var cardCls = m.leave ? '' : (mustCard ? ' card--must' : (m.myProject ? ' card--mine' : ''));
      if (ph === '进行中' && !m.leave) cardCls += ' card--live';
      var placeText = myP ? (myP.place || '') : (m.type === '拍摄任务' ? '' : (m.place || ''));
      var pollRemain = poll && poll.open ? pollRemainText(poll) : '';
      var timeLine = poll && !poll.result && !poll.resultOptionId
        ? (poll.open ? '时间投票中' + (pollRemain ? ' · <span class="poll-remain" data-until="' + esc(poll.deadline || '') + '">' + esc(pollRemain) + '</span>' : '') : '—')
        : esc(whenD) + ' ' + esc(dayCN(whenD)) + '　' + esc(whenS) + '–' + esc(whenE) +
          (dEnd ? '（' + esc(dEnd) + ' ' + esc(dayCN(dEnd)) + ' 结束）' : '');
      return '<div class="card card--row' + cardCls + '"><div class="when-big">' + timeLine + '</div>' +
        '<div class="card-main">' +
        '<div class="t">' + esc(m.title) + '</div>' +
        '<div class="tags tags--row">' + tags + '</div>' +
        '<div class="m">' + (placeText ? esc(placeText) + '　' : '') + '主持：' + esc(m.host) + '</div>' + proj + leaveNote + pollNudge + '</div>' + leaveAct + '</div>';
    }).join('');
  }

  function openShoot(mid) {
    var m = (data.meetings || []).filter(function (x) { return x.id === mid; })[0];
    if (!m) return;
    var ended = phaseOf(m) === '已结束';
    var rows = (m.projects || []).map(function (p) {
      var taken = p.taken, need = p.need, left = Math.max(0, need - taken);
      var act = '';
      if (p.joined && p.role === '报名') {
        act = '<button class="cancel" data-pid="' + esc(p.id) + '" data-act="cancel">取消报名</button>';
      } else if (p.joined) {
        act = '<span class="tag ok">已指定</span>';
      } else if (m.myProject) {
        act = '<span class="tag">已报其他项目</span>';
      } else if (ended) {
        act = '<span class="tag">已结束</span>';
      } else if (left <= 0) {
        act = '<span class="tag stamp">已满</span>';
      } else {
        act = '<button class="join" data-pid="' + esc(p.id) + '" data-act="join">报名</button>';
      }
      var cardCls = p.joined ? (p.role === '报名' ? ' card--mine' : ' card--must') : '';
      return '<div class="card' + cardCls + '"><div class="t">' + esc(p.name) +
        (p.joined ? (p.role === '报名' ? ' <span class="tag pj-mine">已报名</span>' : ' <span class="tag pj-must">必到</span>') : '') + '</div>' +
        '<div class="m">' + esc(p.date || m.date) + ' ' + esc(dayCN(p.date || m.date)) + '　' + esc((p.start || '') + '–' + (p.end || '')) +
        (p.place ? '　' + esc(p.place) : '') + '<br>需要 ' + need + ' 人，已报 ' + taken + ' 人' +
        (left ? '，还剩 ' + left : '') + '</div>' +
        '<div class="tags">' + act + '</div></div>';
    }).join('');

    sheetbox.innerHTML = '<h3>' + esc(m.title) + '</h3>' +
      '<div class="m" style="color:var(--ink2);margin-bottom:12px">' + (function () {
        var jp = (m.projects || []).filter(function (p) { return p.joined; })[0];
        var sd = jp ? (jp.date || m.date) : m.date;
        return esc(sd) + ' ' + esc(dayCN(sd)) + '　' + esc(jp ? (jp.start || m.start) : m.start) +
          '–' + esc(jp ? (jp.end || m.end) : m.end) + '　同一个活动只能报一个项目';
      })() + '</div>' +
      rows +
      '<div class="gap"></div><div class="row"><button class="btn" id="shut">关闭</button></div>' +
      '<div id="serr"></div>';
    mask.classList.add('on');
    document.getElementById('shut').onclick = function () { mask.classList.remove('on'); };
    [].forEach.call(sheetbox.querySelectorAll('[data-pid]'), function (b) {
      b.onclick = function () { doEnroll(m.id, b.getAttribute('data-pid'), b.getAttribute('data-act')); };
    });
  }

  function doEnroll(mid, pid, act) {
    var btns = sheetbox.querySelectorAll('[data-pid]');
    [].forEach.call(btns, function (b) { b.disabled = true; });
    fetch('/api/enroll', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', meetingId: mid, projectId: pid, action: act })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || '操作失败');
      mask.classList.remove('on');
      load(me.name, me.sid, me.token);
      toast(act === 'cancel' ? '已取消报名' : '报名成功');
    }).catch(function (e) {
      [].forEach.call(btns, function (b) { b.disabled = false; });
      document.getElementById('serr').innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
    });
  }

  function openLeave(mid) {
    var m = (data.meetings || []).filter(function (x) { return x.id === mid; })[0];
    if (!m) return;
    if (phaseOf(m) === '已结束') { toast('活动已结束，不能再申请请假'); return; }
    if (leaveClosed(m)) { toast('请假已截止：活动开始 5 分钟后不能再申请'); return; }
    if (!m.mine) { toast('你不在这次活动的应到名单里'); return; }
    if (m.signed) { toast('你已经签到，不能申请请假'); return; }
    if (m.leave) { toast('你已提交过请假申请'); return; }
    var d = m.date + ' ' + dayCN(m.date) + '　' + (m.start || '') + '–' + (m.end || '');
    sheetbox.innerHTML = '<h3>申请请假</h3>' +
      '<div class="m" style="color:var(--ink2);margin-bottom:12px">' + esc(m.title) + '　' + esc(d) + '</div>' +
      '<div class="q">请假理由</div>' +
      '<textarea id="ltext" maxlength="300" placeholder="写清楚原因"></textarea>' +
      '<div class="gap"></div>' +
      '<div class="row"><button class="btn" id="lshut">取消</button><button class="submit" id="lgo">提交请假</button></div>' +
      '<div id="lerr"></div>';
    mask.classList.add('on');
    document.getElementById('lshut').onclick = function () { mask.classList.remove('on'); };
    document.getElementById('lgo').onclick = function () { doLeave(m.id); };
  }

  function openCancelLeave(mid) {
    var m = (data.meetings || []).filter(function (x) { return x.id === mid; })[0];
    if (!m || !m.leave) return;
    var d = m.date + ' ' + dayCN(m.date) + '　' + (m.start || '') + '–' + (m.end || '');
    sheetbox.innerHTML = '<h3>取消请假</h3>' +
      '<div class="m" style="color:var(--ink2);margin-bottom:10px">' + esc(m.title) + '　' + esc(d) + '</div>' +
      '<div class="m" style="color:var(--ink2);margin-bottom:14px">取消后会恢复成待参加。</div>' +
      '<div class="row"><button class="btn" id="clshut">再想想</button><button class="btn primary" id="clgo">确认取消</button></div>' +
      '<div id="clerr"></div>';
    mask.classList.add('on');
    document.getElementById('clshut').onclick = function () { mask.classList.remove('on'); };
    document.getElementById('clgo').onclick = function () { doCancelLeave(m.id); };
  }

  function openPoll(mid) {
    var m = (data.meetings || []).filter(function (x) { return x.id === mid; })[0];
    if (!m || !m.poll) { toast('这个活动没有时间投票'); return; }
    var p = m.poll;
    var canVote = p.open && m.mine;
    var selected = Array.isArray(p.myOptionIds) ? p.myOptionIds.slice() : [];
    if (!selected.length && p.myVote) selected = [p.myVote];
    var otherTime = String(p.myOtherTime || '').trim();
    if (otherTime) selected = [];
    var options = (p.options || []).map(function (o) {
      var on = selected.indexOf(o.id) >= 0;
      return '<label class="poll-choice' + (on ? ' on' : '') + '">' +
        '<input type="checkbox" name="poll-opt" value="' + esc(o.id) + '"' + (on ? ' checked' : '') + (canVote ? '' : ' disabled') + '>' +
        '<span class="pc-main"><b>' + esc(o.date) + ' ' + esc(dayCN(o.date)) + '</b>' +
        '<span class="pc-sub">' + esc(o.start) + '–' + esc(o.end) + '</span></span>' +
        '<span class="pc-count">' + o.votes + ' 票</span></label>';
    }).join('');
    var otherBlock = (canVote || otherTime) ? ('<div class="poll-choice poll-choice--other' + (otherTime ? ' on' : '') + '" id="poll-other-card">' +
      '<label class="poll-other-head">' +
      '<input type="checkbox" id="poll-other"' + (otherTime ? ' checked' : '') + (canVote ? '' : ' disabled') + '>' +
      '<span class="pc-main"><b>其他</b><span class="pc-sub">上面没有合适的时间</span></span>' +
      '<span class="pc-count">自定义</span></label>' +
      '<div class="poll-other-box' + (otherTime ? ' on' : '') + '" id="poll-other-box">' +
      '<input id="poll-other-time" type="text" inputmode="text" autocomplete="off" maxlength="80" placeholder="写清楚日期和时间，例如 11-13 19:00" value="' + esc(otherTime) + '"' + (canVote ? '' : ' disabled') + '>' +
      '</div></div>') : '';
    var result = '';
    if (!p.open) {
      result = '<div class="poll-result">' +
        (p.result ? '最终时间<b>' + esc(p.result.date) + ' ' + esc(dayCN(p.result.date)) + ' ' + esc(p.result.start) + '–' + esc(p.result.end) + '</b>' :
          '投票已结束<b>等待管理员确认时间</b>') +
        '<div class="poll-tip">' + (p.result ? (p.closeReason === 'all' ? '应到人员全部投完，自动确认。' : '持续时间结束，自动确认。') : '「其他」或没有具体时间段得票，时间待管理员确认。') + '</div></div>';
    }
    var comments = (p.comments || []).map(function (c) {
      return '<div class="one"><b>' + esc(c.name) + '</b>' + esc(c.text).replace(/\n/g, '<br>') + '</div>';
    }).join('');
    var remain = p.open ? pollRemainText(p) : '';
    sheetbox.innerHTML = '<h3>时间投票</h3>' +
      '<div class="m" style="color:var(--ink2);margin-bottom:10px">' + esc(m.title) + '</div>' +
      '<div class="poll-tip">' + (p.open ? '投票进行中' + (remain ? ' · <span class="poll-remain" data-until="' + esc(p.deadline || '') + '">' + esc(remain) + '</span>' : '') + ' · 已投 ' + p.voted + '/' + p.total + ' 人' :
        '已结束 · 已投 ' + p.voted + '/' + p.total + ' 人') + '</div>' +
      result +
      '<div class="q">选择希望参会时间（多选）</div>' +
      (options || '<div class="m" style="color:var(--ink3)">还没有选项</div>') +
      otherBlock +
      (canVote ? '<div class="poll-tip">成员可多选时间段。</div>' :
        '<div class="poll-tip">' + (p.open ? '你不在这次活动的应到名单里，只能查看。' : '投票已结束，可以随时查看。') + '</div>') +
      '<div class="q" style="margin-top:14px">有什么其他想说的</div>' +
      '<textarea id="poll-comment" maxlength="300" placeholder="可选"' + (canVote ? '' : ' disabled') + '>' + esc(p.myComment || '') + '</textarea>' +
      (comments ? '<div class="poll-comments"><div class="q">大家的留言</div>' + comments + '</div>' : '') +
      '<div class="gap"></div>' +
      '<div id="poll-err"></div>' +
      '<div class="row poll-actions"><button class="btn" id="poll-shut">关闭</button>' +
      (canVote ? '<button class="submit" id="poll-go">提交投票</button>' : '') + '</div>';
    mask.classList.add('on');
    if (sheetbox) sheetbox.scrollTop = 0;
    document.getElementById('poll-shut').onclick = function () { mask.classList.remove('on'); };
    var otherInput = document.getElementById('poll-other');
    var otherCard = document.getElementById('poll-other-card');
    var otherBox = document.getElementById('poll-other-box');
    var normalInputs = [].slice.call(document.querySelectorAll('.poll-choice input[name="poll-opt"]'));
    function clearOther() {
      if (!otherInput) return;
      otherInput.checked = false;
      if (otherCard) otherCard.classList.remove('on');
      if (otherBox) otherBox.classList.remove('on');
    }
    normalInputs.forEach(function (input) {
      input.addEventListener('change', function () {
        var el = input.parentNode;
        if (el) el.classList.toggle('on', input.checked);
        if (input.checked) clearOther();
      });
    });
    if (otherInput) {
      otherInput.addEventListener('change', function () {
        if (otherCard) otherCard.classList.toggle('on', otherInput.checked);
        if (otherInput.checked) {
          normalInputs.forEach(function (input) {
            input.checked = false;
            var x = input.parentNode;
            if (x) x.classList.remove('on');
          });
          if (otherBox) otherBox.classList.add('on');
          setTimeout(function () {
            var t = document.getElementById('poll-other-time');
            if (t) t.focus();
          }, 60);
        } else if (otherBox) {
          otherBox.classList.remove('on');
        }
      });
    }
    if (canVote) document.getElementById('poll-go').onclick = function () { submitPoll(m.id); };
  }

  function submitPoll(mid) {
    var picks = [].slice.call(document.querySelectorAll('input[name="poll-opt"]:checked')).map(function (x) { return x.value; });
    var otherInput = document.getElementById('poll-other');
    var otherOn = !!(otherInput && otherInput.checked);
    var otherTime = otherOn ? String((document.getElementById('poll-other-time') || {}).value || '').trim() : '';
    if (otherOn) {
      if (!otherTime) {
        toast('写清楚日期和时间');
        var otherBox = document.getElementById('poll-other-box');
        if (otherBox) otherBox.classList.add('on');
        var otherText = document.getElementById('poll-other-time');
        if (otherText) otherText.focus();
        return;
      }
      picks = [];
    } else if (!picks.length) { toast('先选一个时间'); return; }
    var ta = document.getElementById('poll-comment');
    var btn = document.getElementById('poll-go');
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    fetch('/api/poll', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', meetingId: mid, optionIds: picks, otherTime: otherTime, comment: ta ? ta.value.trim() : '' })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || '投票失败');
      mask.classList.remove('on');
      load(me.name, me.sid, me.token);
      toast(j.closed ? '投票已结束，时间已确认' : (otherOn ? '已提交期望时间' : (picks.length > 1 ? '已提交 ' + picks.length + ' 个时间段' : '投票已提交')));
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = '提交投票'; }
      var box = document.getElementById('poll-err');
      if (box) box.innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
    });
  }

  function doCancelLeave(mid) {
    var btn = document.getElementById('clgo');
    if (btn) { btn.disabled = true; btn.textContent = '取消中…'; }
    fetch('/api/leave', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', meetingId: mid, cancel: true })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (btn) { btn.disabled = false; btn.textContent = '确认取消'; }
      if (!j.ok) throw new Error(j.error || '取消失败');
      mask.classList.remove('on');
      load(me.name, me.sid, me.token);
      toast('已取消请假');
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = '确认取消'; }
      var box = document.getElementById('clerr');
      if (box) box.innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
    });
  }

  function doLeave(mid) {
    var ta = document.getElementById('ltext');
    var text = ta ? ta.value.trim() : '';
    if (!text) { if (ta) ta.focus(); return; }
    var btn = document.getElementById('lgo');
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    fetch('/api/leave', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', meetingId: mid, reason: text })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (btn) { btn.disabled = false; btn.textContent = '提交请假'; }
      if (!j.ok) throw new Error(j.error || '提交失败');
      mask.classList.remove('on');
      load(me.name, me.sid, me.token);
      toast('已提交请假，后台签到页会显示理由');
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = '提交请假'; }
      var box = document.getElementById('lerr');
      if (box) box.innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
    });
  }

  function dutyBlock() {
    var weeks = data.weeks || [];
    if (!weeks.length) return '<div class="empty">未排班</div>';
    var trs = [];
    weeks.forEach(function (w) {
      (w.shifts || []).forEach(function (s) {
        var today = clockText().slice(0, 10);
        var dm = s.done || null;
        var miss = !!(dm && dm.confirmed && dm.result === 'miss');
        var fb = s.mine && dm
          ? '<div class="dutyfb">' + (dm.confirmed
              ? '<b style="color:' + (miss ? 'var(--stamp)' : 'var(--ok)') + '">' + (miss ? '未值日' : '已值日') + '</b>'
              : '已报完成，待确认') +
            (dm.reply ? ' · 反馈：' + esc(dm.reply) : '') + '</div>'
          : '';
        var acts = '';
        if (s.mine) {
          var canOpenDuty = s.date === today || (dm && dm.confirmed);
          acts = '<div class="duty-acts">' +
            (canOpenDuty ? '<button class="mini" data-shift="' + esc(s.shiftId || '') + '">' +
              (dm ? (dm.confirmed ? '查看记录' : '更新记录') : '记录值日') + '</button>' : '') +
            '<button class="mini" data-date="' + esc(s.date) + '">申请调班</button></div>';
        } else {
          acts = '<span style="color:var(--ink3);font-size:12px">—</span>';
        }
        trs.push('<tr class="' + (s.mine ? 'mine ' : '') + (s.date === today ? 'today' : '') + '">' +
          '<td class="num">' + esc(s.date.slice(5)) + '<br><span style="font-size:12px;color:var(--ink3)">' + esc(s.day) + '</span></td>' +
          '<td class="duty-person">' + (s.name ? pWho(s.name, s.dept, s.role) : '<span style="color:var(--ink3)">—</span>') + fb + '</td>' +
          '<td style="text-align:right">' + acts + '</td></tr>');
      });
    });
    return '<table><colgroup><col style="width:17%"><col style="width:41%"><col style="width:42%"></colgroup>' +
      '<thead><tr><th>日期</th><th>值班人</th><th style="text-align:right">操作</th></tr></thead>' +
      '<tbody>' + trs.join('') + '</tbody></table>';
  }

  function reportsBlock() {
    var list = data.reports || [];
    var mineRows = list.length ? list.map(function (r) {
      var cls = r.status === '处理完成' ? 'ok' : r.status === '处理中' ? 'brand' : 'warn';
      return '<div class="card"><div class="m">' + esc(r.at) + '　<span class="tag ' + cls + '">' + esc(r.status) + '</span></div>' +
        '<div class="m" style="color:var(--ink);margin-top:6px">' + esc(r.text) + '</div>' +
        (r.reply ? '<div class="m" style="margin-top:6px;border-left:3px solid #C9E3D8;padding-left:8px">备注：' + esc(r.reply) + '</div>' : '') +
        '</div>';
    }).join('') : '<div class="empty">—</div>';

    var pending = (data.pendingReports || []).filter(function (r) { return !r.mine; });
    var pendingRows = pending.length ? pending.map(function (r) {
      var cls = r.status === '处理中' ? 'brand' : 'warn';
      return '<div class="card"><div class="m"><b style="color:var(--ink)">' + esc(r.name) + '</b>　' +
        '<span class="tag brand">' + esc(r.deptName || '文体部') + '</span>　' +
        '<span class="tag ' + cls + '">' + esc(r.status || '未处理') + '</span></div>' +
        '<div class="m" style="color:var(--ink);margin-top:6px">' + esc(r.text) + '</div>' +
        (r.reply ? '<div class="m" style="margin-top:6px;border-left:3px solid #C9E3D8;padding-left:8px">处理说明：' + esc(r.reply) + '</div>' : '') +
        '<div class="m" style="margin-top:6px">' + esc(r.at) + '</div></div>';
    }).join('') : '<div class="empty">—</div>';

    return '<div class="q">要上报什么</div>' +
      '<textarea id="rtext" placeholder="写清楚时间、设备、现象"></textarea>' +
      '<div class="gap"></div>' +
      '<button class="submit" id="rgo">提交</button>' +
      '<div id="rerr"></div>' +
      '<div class="wk-h" style="margin-top:20px">我提交过的</div>' + mineRows +
      '<div class="wk-h" style="margin-top:20px">已上报</div>' + pendingRows;
  }

  function swapsBlock() {
    var list = data.swaps || [];
    if (!list.length) return '<div class="empty">—</div>';
    return list.map(function (s) {
      var cls = s.status === '已通过' ? 'ok' : s.status === '已驳回' ? 'stamp' : 'warn';
      return '<div class="card"><div class="m">' + esc(s.date) + '　<span class="tag ' + cls + '">' + esc(s.status) + '</span></div>' +
        (s.reason ? '<div class="m">' + esc(s.reason) + '</div>' : '') +
        (s.reply ? '<div class="m" style="border-left:3px solid #C9E3D8;padding-left:8px">' + esc(s.reply) + '</div>' : '') +
        '<div class="m" style="color:var(--ink3)">' + esc(s.at) + '</div></div>';
    }).join('');
  }

  /* ---------- 分页 ---------- */
  function curView() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    return h === 'duty' || h === 'report' || h === 'learn' ? h : 'meet';
  }

  function whoLine() {
    return '<div class="who"><div><b>' + esc(me.name) + '</b><span class="role">' + esc(me.role || '') + '</span></div></div>' +
      (errText ? '<div class="err" style="margin-top:14px"><div class="big">读取失败</div><div class="sm">' + esc(errText) + '</div></div>' : '');
  }

  function pTags(dept, role) {
    var chief = /台长/.test(role || '');
    var d = chief ? '台长' : dept === 'xw' ? '讯' : dept === 'jx' ? '像' : dept ? '体' : '';
    var r = /副部长/.test(role || '') ? '副部' : /部长/.test(role || '') ? '部长' : '干事';
    var rc = /副部长/.test(role || '') ? 'vice' : /部长/.test(role || '') ? 'lead' : 'mem';
    return (d ? '<span class="pchip ' + d + (chief ? ' wide' : '') + '">' + d + '</span>' : '') +
      (chief || !role ? '' : '<span class="pchip wide ' + rc + '">' + r + '</span>');
  }
  function pWho(name, dept, role) {
    return '<span class="nm-fix">' + esc(name) + '</span>' + pTags(dept, role);
  }

  function dayGap(a, b) {
    var t1 = new Date(a + 'T00:00:00').getTime(), t2 = new Date(b + 'T00:00:00').getTime();
    return Math.round((t1 - t2) / 86400000);
  }

  function dutyNotice() {
    var today = String((data && data.now) || '').slice(0, 10);
    if (!today) return '';
    var list = [];
    ((data && data.weeks) || []).forEach(function (w) {
      ((w.shifts) || []).forEach(function (s) {
        if (s.mine && s.date >= today) list.push({ date: s.date, day: s.day, dept: w.deptName || '' });
      });
    });
    if (!list.length) return '';
    list.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var next = list[0], gap = dayGap(next.date, today);
    var urgent = gap <= 1;
    var when = gap <= 0 ? '今天该你值班' : urgent ? '明天该你值班' : gap >= 7 ? '下周你值班' : '本周你值班';
    return '<div class="duty-note' + (urgent ? ' urgent' : '') + '">' +
      '<span><b>' + when + '</b>：' + esc(next.date.slice(5)) + ' ' + esc(next.day) + '</span>' +
      '</div>';
  }

  function viewMeetings() {
    var n = (data.meetings || []).filter(function (m) {
      return !m.archived && phaseOf(m) !== '已结束';
    }).length;
    return dutyNotice() +
      '<div class="sec" style="margin-top:8px">' + (n ? '<div class="sec-h" style="justify-content:flex-start;padding:0;margin:0 0 5px"><span style="font-size:14px;color:var(--ink)">' + n + ' 场</span></div>' : '') + meetingsBlock() + '</div>';
  }

  function viewDuty() {
    return '<div class="sec" style="margin-top:8px">' + dutyBlock() + '</div>' +
      '<div class="sec"><div class="sec-h"><h2>我的调班申请</h2></div>' + swapsBlock() + '</div>';
  }

  function viewReport() {
    return '<div class="sec" style="margin-top:8px">' + reportsBlock() + '</div>';
  }

  function viewLearn() {
    function sec(title, note, rows) {
      return '<div class="kb"><h3>' + title + '</h3>' +
        (note ? '<div class="lead">' + note + '</div>' : '') +
        '<dl>' + rows.map(function (r) {
          return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>';
        }).join('') + '</dl></div>';
    }
    return '<div class="sec" style="margin-top:8px">' +
      '<div class="sub" style="text-align:left;margin:0 0 12px">按电视台官方媒体的标准来：画面稳、信息准、风格克制。先保证拍清楚、拍完整，再谈好看。</div>' +

      sec('一、机位与参数', '开拍前 2 分钟把这几项定好，整场不要来回改。', [
        ['分辨率与帧率', '日常 1080p、25p 或 50p；需要裁切或投大屏用 4K。同一场活动统一帧率，方便后期。'],
        ['快门', '设为帧率的两倍：25p 用 1/50，50p 用 1/100。室内灯光下有频闪，就微调快门或换 50p。'],
        ['光圈与景深', '常用 f/2.8–f/5.6；多人合影、会场全景收小到 f/5.6–f/8，保证前后都清楚。要虚化就开大光圈、拉长焦距、靠近主体。'],
        ['ISO', '优先补光，尽量不超过 1600；暗环境先开大光圈，再升 ISO，宁可略暗也不要满屏噪点。'],
        ['白平衡', '室外日光约 5600K，室内钨丝灯约 3200K，混合光先拍 10 秒白纸做参考。整场统一，后期省事。'],
        ['ND 减光镜', '正午强光下想用大光圈或慢快门时加 ND8 / ND16，不要靠把 ISO 降到最低硬压。'],
        ['对焦', '人物拍眼睛，用峰值辅助手动对焦；走动镜头提前跟焦。自动对焦在暗光、逆光容易拉风箱，正式拍摄少用。'],
        ['收音', '机头麦只作参考。采访、发言用领夹麦或枪麦，戴耳机监听；手动电平，峰值控制在 -12dB 到 -6dB，别爆音。'],
        ['稳定', '三脚架或独脚架优先。手持时双臂贴身体、屏息、用广角，少走路；电子防抖会裁画面，能上架子就别开。']
      ]) +

      sec('二、构图', '先站稳、再对准，画面干净比花样重要。', [
        ['三分法', '打开九宫格，主体放在交叉点附近；人物视线方向多留空间，不要顶着画面边缘。'],
        ['水平', '天地线、建筑边线、桌椅边线用网格对齐。画面歪是学生作品最明显的破绽。'],
        ['景别', '远景交代环境，全景交代人与空间，中景讲故事，近景给情绪，特写给细节。一段内容里景别递进，别来回乱跳。'],
        ['背景', '避开杂物、逆光窗户、抢眼招牌；人物头顶留白少于脚下，画面才不压抑。'],
        ['轴线', '对话、运动保持 180° 轴线，反打机位放在同一侧；必须越轴时，用一个中性镜头过渡。'],
        ['官方感', '少用大斜角、强逆光剪影、前景遮挡；主体完整、表情自然、信息可读。']
      ]) +

      sec('三、运镜', '能用固定镜头讲清楚，就不要动。', [
        ['固定优先', '一条镜头只做一件事。会场的固定机位 + 特写补拍，比一条长镜头乱晃更稳。'],
        ['摇与移', '起幅停 2 秒再动，速度均匀，落幅停稳；一次只朝一个方向，不要来回扫。'],
        ['推拉', '只用于强调重点，一场活动用一两次就够，反复推拉会晕。'],
        ['跟拍', '提前选好路线和落脚点，退着走要注意身后；人多时用广角，别让主体出画。'],
        ['不要炫技', '环绕、甩镜、快速变焦、无人机穿楼这些镜头，除非内容确实需要，否则不用。']
      ]) +

      sec('四、后期', '剪辑是整理信息，不是加特效。', [
        ['素材管理', '当天备份两份，按「日期 + 活动」建文件夹；原始素材不覆盖、不压缩转发。机器吃力时先做代理再剪。'],
        ['剪辑', '先顺一遍内容，再精剪。切口放在动作完成或语气停顿处，去掉口头语、等待和重复；节奏服从信息，不堆快切。'],
        ['调色', '先做一级校正：白平衡、曝光、对比、高光与阴影，把同一场景的多机位调统一；再做局部。肤色要自然，官方画面不套重滤镜，不追青橙、暗角、过饱和。'],
        ['转场', '以硬切为主。叠化只用于时间或地点跨越；旋转、闪白、故障、推拉花式转场不用。'],
        ['字幕', '统一用黑体（思源黑体 / 系统黑体），一屏一行，单行不超过 18 字；放底部安全区，不压人脸。人名、职务、部门逐条核对，标点统一，不留错字。'],
        ['声音', '人声为主，音乐比人声低 6–10dB；只用自制或有授权的音乐；保留现场环境声，整体响度统一。'],
        ['输出', 'H.264、1080p、帧率与拍摄一致、码率 10–20 Mbps；交片前从头到尾完整看一遍，确认没有黑帧、跳帧、错字幕。']
      ]) +

      sec('五、官方媒体底线', '', [
        ['真实性', '不摆拍新闻现场、不补拍已经错过的关键过程、不改变事件顺序；剪辑不能剪掉改变语义的语境。'],
        ['隐私与授权', '未成年人、病房、纠纷、个人信息入镜要先征得同意；不拍与内容无关的私密信息。'],
        ['审核', '发布前核对人名职务、时间地点、领导排序和称谓；成片交给负责人过一遍再发。'],
        ['归档', '原始素材和成片至少保留一个学期，方便复查和二次剪辑。']
      ]) +
      '</div>';
  }

  function paintNav() {
    var v = curView();
    var nav = document.getElementById('nav');
    nav.hidden = !me;
    [].forEach.call(nav.querySelectorAll('button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === v);
    });
  }


  /* ---------- 值日记录 ---------- */
  function compressPhoto(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('请选择照片')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          var scale = Math.min(1, 1280 / Math.max(w, h));
          var cw = Math.round(w * scale), ch = Math.round(h * scale);
          var c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, cw, ch);
          var q = 0.74, data = c.toDataURL('image/jpeg', q);
          while (data.length > 900000 && q > 0.42) {
            q -= 0.08;
            data = c.toDataURL('image/jpeg', q);
          }
          if (data.length > 900000 && Math.max(cw, ch) > 960) {
            var s2 = 960 / Math.max(cw, ch);
            c.width = Math.round(cw * s2); c.height = Math.round(ch * s2);
            ctx.drawImage(img, 0, 0, c.width, c.height);
            data = c.toDataURL('image/jpeg', 0.62);
          }
          URL.revokeObjectURL(url);
          resolve(data);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(new Error('照片处理失败，请重拍'));
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('这张照片打不开，请用相机重拍'));
      };
      img.src = url;
    });
  }

  function showDutyPhoto(id) {
    if (!id) return;
    var view = document.createElement('div');
    view.className = 'photo-view on';
    view.setAttribute('role', 'dialog');
    view.setAttribute('aria-modal', 'true');
    view.innerHTML = '<button class="pv-x" type="button" aria-label="关闭">×</button>' +
      '<div class="pv-load"><span class="spinner"></span></div>' +
      '<img alt="值日照片">';
    function close() { if (view.parentNode) view.parentNode.removeChild(view); }
    var img = view.querySelector('img');
    img.onload = function () { view.querySelector('.pv-load').style.display = 'none'; img.style.opacity = '1'; };
    img.onerror = function () { view.querySelector('.pv-load').style.display = 'none'; img.style.opacity = '1'; };
    img.style.opacity = '0';
    img.src = '/api/duty-photo?id=' + encodeURIComponent(id);
    view.querySelector('.pv-x').onclick = close;
    view.onclick = function (e) { if (e.target === view) close(); };
    document.body.appendChild(view);
    view.querySelector('.pv-x').focus();
  }

  function openDutyReport(key) {
    var sh = null;
    (data.weeks || []).forEach(function (w) {
      (w.shifts || []).forEach(function (x) { if (!sh && x.shiftId === key) sh = x; });
    });
    if (!sh) return;
    var dm = sh.done || null;
    var locked = !!(dm && dm.confirmed);
    var miss = !!(dm && dm.confirmed && dm.result === 'miss');
    var today = String((data && data.now) || '').slice(0, 10) || clockText().slice(0, 10);
    var canPhoto = sh.date === today && !locked;
    if (sh.date !== today && !locked) { toast('只能提交或更新当天的值日记录'); return; }
    var photos = [];
    var uploading = false;
    var photoBox = '<div class="duty-photo-head">现场照片' + (canPhoto ? '<span>仅当天可拍</span>' : '') + '</div>' +
      '<div class="duty-photos" id="dphotos"></div>' +
      (canPhoto
        ? '<button class="btn duty-shot" id="dshot" type="button">拍照上传</button>' +
          '<input id="dfile" type="file" accept="image/*" capture="environment" hidden>' +
          '<div id="dphotoerr"></div>'
        : '');

    var confirmedBox = dm && dm.confirmed
      ? '<div class="card"><div class="m">二次确认：<span class="tag ' + (miss ? 'stamp' : 'ok') + '">' + (miss ? '未值日' : '已值日') + '</span></div>' +
        '<div class="m" style="color:var(--ink);margin-top:8px">' + (dm.text ? esc(dm.text) : '（未填写文字说明）') + '</div>' +
        (dm.reply ? '<div class="m" style="margin-top:6px;border-left:3px solid #C9E3D8;padding-left:8px">管理员反馈：' + esc(dm.reply) + '</div>' : '') +
        '</div>' + photoBox
      : '<div class="q">今天的值日情况</div>' +
        '<textarea id="dnote" placeholder="写一下完成情况，例如：地面已拖干净、设备已清点，一切正常">' + esc(dm ? dm.text : '') + '</textarea>' +
        '<div class="gap"></div>' + photoBox +
        '<div class="gap"></div>' +
        '<div class="row"><button class="btn" id="dcancel">取消</button><button class="btn primary" id="dgo">' +
        (dm ? '更新记录' : '提交记录') + '</button></div>' +
        '<div id="derr"></div>';

    sheetbox.innerHTML = '<h3>值日记录 · ' + esc(sh.date) + ' ' + esc(sh.day || '') + '</h3>' +
      confirmedBox +
      (locked ? '<div class="gap"></div><div class="row"><button class="btn" id="dcancel">关闭</button></div>' : '');
    mask.classList.add('on');

    var box = document.getElementById('dphotos');
    if (box) box.onclick = function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('button[data-photo-id]') : null;
      if (btn) showDutyPhoto(btn.getAttribute('data-photo-id'));
    };
    var shot = document.getElementById('dshot');
    var input = document.getElementById('dfile');
    function paintPhotos() {
      var target = document.getElementById('dphotos');
      if (!target) return;
      if (!photos.length) {
        target.innerHTML = '<div class="duty-photos-empty">' + (canPhoto ? '还没有照片，点下面拍照上传' : '暂无照片') + '</div>';
      } else {
        target.innerHTML = photos.map(function (p) {
          return '<button type="button" class="duty-photo-btn" data-photo-id="' + esc(p.id) + '">' +
            '<img src="/api/duty-photo?id=' + encodeURIComponent(p.id) + '" alt="值日照片" loading="lazy"></button>';
        }).join('');
      }
      if (shot) {
        shot.disabled = uploading || photos.length >= 3;
        shot.textContent = photos.length >= 3 ? '已上传 3 张' : (uploading ? '上传中…' : '拍照上传');
      }
    }
    function loadPhotos() {
      var target = document.getElementById('dphotos');
      if (target) target.innerHTML = '<div class="duty-photos-empty"><span class="spinner"></span>正在读取照片…</div>';
      fetch('/api/duty-photo?shiftId=' + encodeURIComponent(key), { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          photos = (j && j.ok && j.photos) || [];
          paintPhotos();
        })
        .catch(function () {
          var target = document.getElementById('dphotos');
          if (target) target.innerHTML = '<div class="duty-photos-empty">照片读取失败</div>';
        });
    }
    paintPhotos();
    loadPhotos();

    function photoError(msg) {
      var el = document.getElementById('dphotoerr');
      if (el) el.innerHTML = '<div class="err"><div class="sm">' + esc(msg) + '</div></div>';
    }
    function uploadPhoto(file) {
      if (!file || uploading || photos.length >= 3) return;
      uploading = true;
      paintPhotos();
      var err = document.getElementById('dphotoerr');
      if (err) err.innerHTML = '';
      compressPhoto(file).then(function (dataUrl) {
        return fetch('/api/duty-photo', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', shiftId: key, dataUrl: dataUrl })
        }).then(function (r) { return r.json(); });
      }).then(function (j) {
        uploading = false;
        if (!j || !j.ok) throw new Error((j && j.error) || '上传失败');
        photos.push({ id: j.id, at: j.at });
        paintPhotos();
      }).catch(function (e) {
        uploading = false;
        paintPhotos();
        photoError((e && e.message) || '上传失败，请重试');
      });
    }
    if (shot && input) {
      shot.onclick = function () { input.click(); };
      input.onchange = function () {
        var f = input.files && input.files[0];
        input.value = '';
        uploadPhoto(f);
      };
    }

    var cancel = document.getElementById('dcancel');
    if (cancel) cancel.onclick = function () { mask.classList.remove('on'); };
    var go = document.getElementById('dgo');
    if (go) go.onclick = function () {
      var text = document.getElementById('dnote').value.trim();
      if (!text && !photos.length) { document.getElementById('dnote').focus(); return; }
      if (uploading) { photoError('照片还在上传，稍等一下'); return; }
      if (!text) text = '已上传现场照片';
      var btn = this; btn.disabled = true; btn.textContent = '提交中…';
      fetch('/api/duty', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', shiftId: key, text: text })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error || '提交失败');
        mask.classList.remove('on');
        load(me.name, me.sid, me.token);
        toast('已提交，等管理员确认');
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = dm ? '更新记录' : '提交记录';
        document.getElementById('derr').innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
      });
    };
  }

  /* ---------- 调班弹层 ---------- */
  function openSwap(date) {
    sheetbox.innerHTML = '<h3>' + esc(date) + ' 调班申请</h3>' +
      '<textarea id="sreason" placeholder="说明一下原因，例如有课、考试"></textarea>' +
      '<div class="gap"></div>' +
      '<div class="row"><button class="btn" id="scancel">取消</button><button class="btn primary" id="sgo">提交申请</button></div>' +
      '<div id="serr"></div>';
    mask.classList.add('on');
    document.getElementById('scancel').onclick = function () { mask.classList.remove('on'); };
    document.getElementById('sgo').onclick = function () {
      var reason = document.getElementById('sreason').value.trim();
      var btn = this; btn.disabled = true;
      fetch('/api/swap', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', date: date, reason: reason })
      }).then(function (r) { return r.json(); }).then(function (j) {
        btn.disabled = false;
        if (!j.ok) throw new Error(j.error || '提交失败');
        mask.classList.remove('on');
        load(me.name, me.sid, me.token);
        toast('已提交，等管理员审批');
      }).catch(function (e) {
        btn.disabled = false;
        document.getElementById('serr').innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
      });
    };
  }

  function toast(text) {
    var t = document.createElement('div');
    t.textContent = text;
    t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:28px;background:#16201C;color:#fff;' +
      'font-size:14px;padding:10px 16px;border-radius:8px;z-index:30;max-width:80%;text-align:center';
    document.body.appendChild(t);
    setTimeout(function () { document.body.removeChild(t); }, 1800);
  }

  function render() {
    var sheet = document.querySelector('.sheet');
    if (sheet) sheet.classList.toggle('logged', !!me);
    document.body.classList.toggle('login-mode', !me);
    document.getElementById('logoutBtn').hidden = !me;
    document.getElementById('scanBtn').hidden = !me;
    paintNav();
    if (!me) { hideBootSkeleton(); goLogin(errText || ''); return; }
    removeLoginAura();
    var v = curView();
    app.innerHTML = whoLine() + (v === 'duty' ? viewDuty() : v === 'report' ? viewReport() : v === 'learn' ? viewLearn() : viewMeetings());
    [].forEach.call(app.querySelectorAll('.mini, .cta'), function (b) {
      var mid = b.getAttribute('data-mid');
      if (mid) { b.onclick = function () { openShoot(mid); }; return; }
      var sk = b.getAttribute('data-shift');
      if (sk) { b.onclick = function () { openDutyReport(sk); }; return; }
      var lv = b.getAttribute('data-leave');
      if (lv) { b.onclick = function () { openLeave(lv); }; return; }
      var cl = b.getAttribute('data-cancel-leave');
      if (cl) { b.onclick = function () { openCancelLeave(cl); }; return; }
      var pollId = b.getAttribute('data-poll');
      if (pollId) { b.onclick = function () { openPoll(pollId); }; return; }
      b.onclick = function () { openSwap(b.getAttribute('data-date')); };
    });
    var rgo = document.getElementById('rgo');
    if (rgo) rgo.onclick = function () {
      var text = document.getElementById('rtext').value.trim();
      if (!text) { document.getElementById('rtext').focus(); return; }
      var btn = this; btn.disabled = true; btn.textContent = '提交中…';
      fetch('/api/report', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: me.name, sid: me.sid, token: me.token || '', text: text })
      }).then(function (r) { return r.json(); }).then(function (j) {
        btn.disabled = false; btn.textContent = '提交';
        if (!j.ok) throw new Error(j.error || '提交失败');
        load(me.name, me.sid, me.token);
        toast('已提交，管理员处理后会有结果');
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = '提交';
        document.getElementById('rerr').innerHTML = '<div class="err"><div class="sm">' + esc(e.message || '网络不通') + '</div></div>';
      });
    };
    requestAnimationFrame(hideBootSkeleton);
  }

  function memberSig(j) {
    return JSON.stringify({
      me: j.me,
      meetings: j.meetings,
      weeks: j.weeks,
      reports: j.reports,
      pendingReports: j.pendingReports,
      swaps: j.swaps,
      day: String((j.now || '').slice(0, 10))
    });
  }

  function memberAutoTick() {
    if (!me || busy || document.hidden) return;
    if (mask && mask.classList.contains('on')) return;
    var ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    var rt = document.getElementById('rtext');
    if (rt && String(rt.value || '').trim()) return;
    var name = me.name, sid = me.sid, token = me.token || '';
    if (!name || !sid) return;
    var url = '/api/member?name=' + encodeURIComponent(name) + '&sid=' + encodeURIComponent(sid) +
      '&token=' + encodeURIComponent(token);
    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) {
          if (j && j.kicked) kickout(j.error);
          return;
        }
        if (checkBuild(j.build)) return;
        stampRefresh();
        var sig = memberSig(j);
        if (sig === lastMemberSig) { data.now = j.now; return; }
        var y = window.scrollY;
        j.me.token = j.token || token;
        me = j.me; data = j;
        lastMemberSig = sig;
        render();
        window.scrollTo(0, y);
      }).catch(function () { });
  }

  [].forEach.call(document.getElementById('nav').querySelectorAll('button'), function (b) {
    b.onclick = function () {
      var v = b.getAttribute('data-v');
      if (location.hash === '#/' + v) { render(); return; }
      location.hash = '#/' + v;
    };
  });
  window.addEventListener('hashchange', function () { if (me) render(); });

  startClock();
  setInterval(memberAutoTick, 60000);
  setInterval(updatePollRemain, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) memberAutoTick();
  });
  var b = saved();
  if (b && b.name && b.sid) {
    showBootSkeleton();
    if (b.token) load(b.name, b.sid, b.token);
    else login(b.name, b.sid);
  } else render();
  // 兜底：演示页万一没画出来，骨架屏也要收掉，不能一直白屏挡着引导。
  setTimeout(function () { try { hideBootSkeleton(); } catch (e) { } }, 800);
})();
