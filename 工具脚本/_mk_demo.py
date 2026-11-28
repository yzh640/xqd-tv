# -*- coding: utf-8 -*-
import io, os, sys

ROOT = r"E:\桌面\杂项\新起点电视台\网站\public"
ADMIN_SRC = os.path.join(ROOT, "admin.html")
MEMBER_SRC = os.path.join(ROOT, "index.html")
ADMIN_OUT = os.path.join(ROOT, "demo-admin.html")
MEMBER_OUT = os.path.join(ROOT, "demo-member.html")

def read(p):
    with io.open(p, "r", encoding="utf-8") as f:
        return f.read()

def write(p, s):
    with io.open(p, "w", encoding="utf-8", newline="") as f:
        f.write(s)
    print("wrote", p, len(s))

def sub(s, old, new, label):
    if old not in s:
        print("!! MISS:", label)
        sys.exit(1)
    if s.count(old) != 1:
        print("!! NOT UNIQUE (%d): %s" % (s.count(old), label))
        sys.exit(1)
    print("ok:", label)
    return s.replace(old, new)

ADMIN_BOOT_HEAD = '''<script src="demo-data.js"></script>
<script>
window.XQD_DEMO_DISABLE_GUIDE = true;
window.XQD_DEMO_DISABLE_LOGIN_GATE = true;
window.XQD_DEMO_STATE = window.XQD_DEMO.db();
</script>
</head>'''

MEMBER_BOOT_HEAD = '''<script src="demo-data.js"></script>
<script>
window.XQD_DEMO_DISABLE_API = true;
window.XQD_DEMO_DISABLE_LOGIN_GATE = true;
window.XQD_DEMO_DISABLE_GUIDE = true;
window.XQD_DEMO_STATE = window.XQD_DEMO.db();
</script>
</head>'''

# ---------------- admin ----------------
a = read(ADMIN_SRC)
a = sub(a, "</head>", ADMIN_BOOT_HEAD, "admin head inject")

a = sub(
    a,
    "var CLOUD = /^https?:$/.test(location.protocol);   // 部署到线上走云端，双击本地文件走本机",
    "var DEMO = true;                                   // 比赛演示副本：数据全部来自 demo-data.js\nvar CLOUD = false;                                 // 演示固定走本机模式，不读写任何云端数据",
    "admin CLOUD")

a = sub(a, "var KEY = 'hq_console_v1';", "var KEY = 'hq_demo_console_v1';", "admin KEY")

a = sub(a, "var SCOPE_KEY = 'hq_scope_v2';", "var SCOPE_KEY = 'hq_demo_scope_v2';", "admin scope key")

a = sub(
    a,
    "function load() {\n  try {\n    var raw = localStorage.getItem(KEY);",
    "function load() {\n  if (DEMO && window.XQD_DEMO) return window.XQD_DEMO.db();\n  try {\n    var raw = localStorage.getItem(KEY);",
    "admin load")

a = sub(
    a,
    "function reseed() {\n  var s = seed();",
    "function reseed() {\n  if (DEMO && window.XQD_DEMO) return window.XQD_DEMO.db();\n  var s = seed();",
    "admin reseed")

a = sub(
    a,
    "function save(msg) {\n  if (coldGuard()) return;\n  DB.meta.updatedAt = nowStamp();",
    "function save(msg) {\n  if (DEMO) {\n    DB.meta.updatedAt = nowStamp();\n    try { if (window.XQD_DEMO && window.XQD_DEMO.persist) window.XQD_DEMO.persist(DB); } catch (e) { }\n    if (msg) toast(msg);\n    return;\n  }\n  if (coldGuard()) return;\n  DB.meta.updatedAt = nowStamp();",
    "admin save")

a = sub(
    a,
    "function logout() {\n  lockOut('已退出登录');\n}",
    "function logout() {\n  if (DEMO) { location.reload(); return; }\n  lockOut('已退出登录');\n}",
    "admin logout")

a = sub(
    a,
    "} else {\n  DB = load();\n  render();\n}",
    "} else {\n  ADMIN = '演示管理员';\n  try {\n    var dq = (location.search.match(/[?&]dept=(station|wenti|xw|jx)/) || [])[1];\n    if (dq) SCOPE = dq;\n  } catch (e) { }\n  DB = load();\n  render();\n}",
    "admin boot")

a = sub(
    a,
    "    if(location.pathname.indexOf('/preview')===0) return;",
    "    if(window.XQD_DEMO_DISABLE_LOGIN_GATE){ document.documentElement.classList.add('boot-start'); return; }\n    if(location.pathname.indexOf('/preview')===0) return;",
    "admin login gate")

a = sub(
    a,
    "    if (!repRef || !ownMs.some(function (m) { return m.id === repRef; })) repRef = ownMs[0] ? ownMs[0].id : '';",
    """    if (!repRef || !ownMs.some(function (m) { return m.id === repRef; })) {
      var _tt = todayISO();
      var _ended = ownMs.filter(function (m) { return m.date && m.date < _tt; });
      var _pick = _ended[0] || ownMs[0];
      repRef = _pick ? _pick.id : '';
    }""",
    "admin report default")

a = sub(
    a,
    "function show(){\n    if(seen()) return;",
    "function show(){\n    if(window.XQD_DEMO_DISABLE_GUIDE) return;\n    if(seen()) return;",
    "admin guide")

a = sub(
    a,
    "  var devBtn = document.getElementById('railDevices');\n  if (devBtn) devBtn.hidden = !(CLOUD && ADMIN_TOKEN);\n  var devBtnMobile = document.getElementById('railDevicesMobile');\n  if (devBtnMobile) devBtnMobile.hidden = !(CLOUD && ADMIN_TOKEN);\n  var mid = document.getElementById('railMid');\n  if (mid) mid.hidden = !(CLOUD && ADMIN_TOKEN);",
    "  var devBtn = document.getElementById('railDevices');\n  if (devBtn) devBtn.hidden = !(DEMO || (CLOUD && ADMIN_TOKEN));\n  var devBtnMobile = document.getElementById('railDevicesMobile');\n  if (devBtnMobile) devBtnMobile.hidden = !(DEMO || (CLOUD && ADMIN_TOKEN));\n  var mid = document.getElementById('railMid');\n  if (mid) mid.hidden = !(DEMO || (CLOUD && ADMIN_TOKEN));",
    "admin rail devices")

a = sub(
    a,
    "  if (!CLOUD) { toast('本机预览模式没有线上数据可导出'); return; }",
    "  if (DEMO) { toast('演示环境不提供导出，正式后台可一键导出全部数据'); return; }\n  if (!CLOUD) { toast('本机预览模式没有线上数据可导出'); return; }",
    "admin export toast")

write(ADMIN_OUT, a)

# ---------------- member ----------------
m = read(MEMBER_SRC)
m = sub(m, "</head>", MEMBER_BOOT_HEAD, "member head inject")

m = sub(
    m,
    "    if(d&&d.token){ document.documentElement.classList.add('boot-start'); return; }\n  }catch(e){}\n  location.replace('/login?role=member');",
    "    if(window.XQD_DEMO_DISABLE_LOGIN_GATE){ document.documentElement.classList.add('boot-start'); return; }\n    if(d&&d.token){ document.documentElement.classList.add('boot-start'); return; }\n  }catch(e){}\n  if(window.XQD_DEMO_DISABLE_LOGIN_GATE) return;\n  location.replace('/login?role=member');",
    "member redirect gate")

m = sub(
    m,
    "  var me = null, data = null, errText = '', busy = false;\n  var clockOffset = 0;\n  var lastMemberSig = '';",
    """  var me = null, data = null, errText = '', busy = false;
  var clockOffset = 0;
  var lastMemberSig = '';

  /* ---- 演示模式：所有 /api 请求都改为读取本地演示数据，不发真实网络请求 ---- */
  var DEMO_MODE = !!(window.XQD_DEMO && window.XQD_DEMO_DISABLE_API);
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  function demoJson(obj) {
    return Promise.resolve({
      ok: true, status: 200, statusText: 'OK',
      json: function () { return Promise.resolve(obj); },
      text: function () { return Promise.resolve(JSON.stringify(obj)); }
    });
  }
  if (DEMO_MODE) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : ((input && input.url) || '');
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (!url || url.indexOf('/api/') < 0) return realFetch ? realFetch(input, init) : demoJson({ ok: false });
      var path = url.split('?')[0];
      if (path === '/api/health') return demoJson({ ok: true, build: window.XQD_DEMO.build, now: new Date().toISOString() });
      if (path === '/api/member') {
        if (method === 'GET') return demoJson(window.XQD_DEMO.memberView(window.XQD_DEMO_STATE, window.XQD_DEMO.memberId));
        return demoJson({ ok: true, token: 'demo-token' });
      }
      if (path === '/api/duty-photo') {
        return method === 'GET' ? demoJson({ ok: true, photos: [], max: 3, used: 0 })
          : demoJson({ ok: false, error: '演示环境不保存照片' });
      }
      if (path === '/api/sign') return demoJson({ ok: true });
      var body = {};
      try { body = JSON.parse((init && init.body) || '{}') || {}; } catch (e) { }
      var res = window.XQD_DEMO.applyMemberAction(window.XQD_DEMO_STATE, window.XQD_DEMO.memberId, path.replace('/api/', ''), body);
      if (res && res.ok === false) return demoJson({ ok: false, error: res.error || '演示模式：这一步没有生效' });
      try { window.XQD_DEMO.persist(window.XQD_DEMO_STATE); } catch (e) { }
      return demoJson({ ok: true });
    };
  }""",
    "member fetch interceptor")

m = sub(
    m,
    "  function saved() {\n    try { var v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; }\n  }",
    """  function saved() {
    if (window.XQD_DEMO && window.XQD_DEMO_DISABLE_API) {
      return { id: window.XQD_DEMO.memberId, name: window.XQD_DEMO.memberName, sid: window.XQD_DEMO.memberSid, token: 'demo-token' };
    }
    try { var v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }""",
    "member saved")

m = sub(
    m,
    "  function remember(m) { try { localStorage.setItem(KEY, JSON.stringify({ id: m.id, name: m.name, sid: m.sid, token: m.token || '' })); } catch (e) { } }",
    "  function remember(m) { if (window.XQD_DEMO && window.XQD_DEMO_DISABLE_API) return; try { localStorage.setItem(KEY, JSON.stringify({ id: m.id, name: m.name, sid: m.sid, token: m.token || '' })); } catch (e) { } }",
    "member remember")

m = sub(
    m,
    "  function forget() {\n    localStorage.removeItem(KEY);",
    "  function forget() {\n    if (window.XQD_DEMO && window.XQD_DEMO_DISABLE_API) { me = null; data = null; hideRefreshStamp(); return; }\n    localStorage.removeItem(KEY);",
    "member forget")

m = sub(
    m,
    "  function goLogin(msg) {\n    try { if (msg) sessionStorage.setItem('wtb_login_msg', msg); } catch (e) { }\n    location.replace('/login?role=member');\n  }",
    "  function goLogin(msg) {\n    if (window.XQD_DEMO && window.XQD_DEMO_DISABLE_API) { location.reload(); return; }\n    try { if (msg) sessionStorage.setItem('wtb_login_msg', msg); } catch (e) { }\n    location.replace('/login?role=member');\n  }",
    "member goLogin")

m = sub(
    m,
    "  function show(){\n    if(seen()) return;",
    "  function show(){\n    if(window.XQD_DEMO_DISABLE_GUIDE) return;\n    if(seen()) return;",
    "member guide")

write(MEMBER_OUT, m)
print("done")
