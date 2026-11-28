
/* =========================================================
   0. 二维码：统一使用 vendor/qrcode.js（离线）
   ========================================================= */
var QR = {
  toSVG: function (text, opt) {
    opt = opt || {};
    var cell = opt.cellSize || 8;
    var quiet = opt.margin == null ? 2 : opt.margin;
    var qr = window.qrcode(0, 'M');
    qr.addData(String(text), 'Byte');
    qr.make();
    var count = qr.getModuleCount();
    var dim = (count + quiet * 2) * cell;
    var parts = [];
    for (var r = 0; r < count; r++) {
      for (var c = 0; c < count; c++) {
        if (!qr.isDark(r, c)) continue;
        parts.push('<rect x="' + ((c + quiet) * cell) + '" y="' + ((r + quiet) * cell) +
          '" width="' + cell + '" height="' + cell + '"/>');
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + dim + '" height="' + dim +
      '" viewBox="0 0 ' + dim + ' ' + dim +
      '" shape-rendering="crispEdges" role="img" aria-label="签到二维码">' +
      '<rect width="' + dim + '" height="' + dim + '" fill="#fff"/><g fill="#101613">' +
      parts.join('') + '</g></svg>';
  }
};

/* =========================================================
   1. 基础工具
   ========================================================= */
var DAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function uid(p) { return (p || 'i') + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6); }
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function stampAdminRefresh() {
  var el = document.getElementById('railStamp');
  var d = new Date();
  var text = '刷新时间：' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  if (el) { el.hidden = false; el.textContent = text; }
  var mob = document.getElementById('railStampMobile');
  if (mob) { mob.hidden = false; mob.textContent = text; }
}
function hideAdminRefresh() {
  var el = document.getElementById('railStamp');
  if (el) el.hidden = true;
  var mob = document.getElementById('railStampMobile');
  if (mob) mob.hidden = true;
}
function iso(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function todayISO() { return iso(new Date()); }
function parseISO(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDays(s, n) { var d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); }
function mondayOf(s) { var d = parseISO(s), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return iso(d); }
function weekDates(startISO) { var out = []; for (var i = 0; i < 7; i++) out.push(addDays(startISO, i)); return out; }
function dayCN(s) { return DAY_CN[parseISO(s).getDay()]; }
function md(s) { var p = String(s).split('-'); return p[1] + '-' + p[2]; }
function weekNo(s) {
  var d = parseISO(s), t = new Date(d.getFullYear(), 0, 1);
  var days = Math.floor((d - t) / 86400000) + 1;
  return Math.ceil(days / 7);
}
function money0(n) { return String(Math.round(n)); }
function nowStamp() {
  var d = new Date();
  return iso(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function stampPlusMinutes(stamp, mins) {
  var d = new Date(String(stamp).replace(' ', 'T') + ':00');
  d.setMinutes(d.getMinutes() + mins);
  return iso(d) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function dateStamp() {
  var d = new Date();
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
}
function initials(name) { return String(name || '').slice(-2); }
function toast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { t.classList.remove('on'); }, 2200);
}
function toggleArr(arr, v) { var i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }

/* =========================================================
   2. 数据层（localStorage；后续接入云端只需替换 load/save）
   ========================================================= */
var KEY = 'hq_admin_guide_v4';
var KEY_ADMIN = 'hq_admin_key_v1';
var KEY_ADMIN_TOKEN = 'hq_admin_token_v1';
var KEY_ADMIN_DEVICE = 'hq_admin_device_v1';
var KEY_ADMIN_EXPIRES = 'hq_admin_expires_v1';
var ADMIN_EXPIRES_AT = 0;
var EXPIRY_TIMER = null, EXPIRY_TICK = null, EXPIRY_LOCK = false;
var CLOUD = false;   // 预览版：只读写本机 localStorage，不碰线上数据
var ADMIN = '';
var ADMIN_TOKEN = '';
var ADMIN_DEVICE = '';
var ADMIN_EVICTED = false;
var DEPTS = [
  { id: 'station', name: '全台' },
  { id: 'wenti', name: '文体部' },
  { id: 'xw', name: '影讯部' },
  { id: 'jx', name: '影像部' }
];
var SCOPE = 'station';
var SCOPE_KEY = 'hq_admin_guide_scope_v4';
var PEEK = '';
var SEED_ID = 'roster-20261106b';
var DB = null;
var CLIENT_BUILD = '20261114-admin-guide';
var ADMIN_RELOAD_KEY = 'wtb_admin_reload_v1';
var adminReloading = false;

// 部署版本变化时让已登录的后台自动换成新页面；登录令牌和当前设备号不动。
function checkBuild(build) {
  if (!build || build === CLIENT_BUILD || adminReloading) return false;
  try {
    if (sessionStorage.getItem(ADMIN_RELOAD_KEY) === build) return false;
    sessionStorage.setItem(ADMIN_RELOAD_KEY, build);
  } catch (e) { }
  adminReloading = true;
  try {
    var u = new URL(location.href);
    u.searchParams.set('_v', build);
    location.replace(u.toString());
  } catch (e) {
    location.reload();
  }
  return true;
}

function seed() {
  var people = [
    { id: 'p0', name: '林一', role: '台长', group: '2024级', phone: '', sid: 'DEMO0001', dept: 'wenti', active: true },
    { id: 'p1', name: '周宁', role: '部长', group: '2025级', phone: '', sid: 'DEMO0002', dept: 'wenti', active: true },
    { id: 'p2', name: '许知', role: '副部长', group: '2024级', phone: '', sid: 'DEMO0003', dept: 'wenti', active: true },
    { id: 'p3', name: '顾南', role: '副部长', group: '2025级', phone: '', sid: 'DEMO0004', dept: 'wenti', active: true },
    { id: 'p4', name: '沈禾', role: '副部长', group: '2024级', phone: '', sid: 'DEMO0005', dept: 'wenti', active: true },
    { id: 'p5', name: '陈默', role: '干事', group: '2026级', phone: '', sid: 'DEMO0006', dept: 'wenti', active: true },
    { id: 'p6', name: '苏晓', role: '干事', group: '2026级', phone: '', sid: 'DEMO0007', dept: 'wenti', active: true },
    { id: 'p7', name: '叶青', role: '干事', group: '2026级', phone: '', sid: 'DEMO0008', dept: 'wenti', active: true },
    { id: 'p8', name: '唐果', role: '干事', group: '2026级', phone: '', sid: 'DEMO0009', dept: 'wenti', active: true },
    { id: 'p9', name: '罗一', role: '干事', group: '2026级', phone: '', sid: 'DEMO0010', dept: 'wenti', active: true },
    { id: 'p10', name: '江白', role: '干事', group: '2026级', phone: '', sid: 'DEMO0011', dept: 'wenti', active: true },
    { id: 'p11', name: '余夏', role: '干事', group: '2026级', phone: '', sid: 'DEMO0012', dept: 'wenti', active: true },
    { id: 'p12', name: '何川', role: '干事', group: '2026级', phone: '', sid: 'DEMO0013', dept: 'wenti', active: true },
    { id: 'p13', name: '方圆', role: '干事', group: '2026级', phone: '', sid: 'DEMO0014', dept: 'wenti', active: true },
    { id: 'x1', name: '郑野', role: '部长', group: '2025级', phone: '', sid: 'DEMO0015', dept: 'xw', active: true },
    { id: 'x2', name: '白露', role: '副部长', group: '2025级', phone: '', sid: 'DEMO0016', dept: 'xw', active: true },
    { id: 'x3', name: '程屿', role: '副部长', group: '2025级', phone: '', sid: 'DEMO0017', dept: 'xw', active: true },
    { id: 'x4', name: '林深', role: '副部长', group: '2025级', phone: '', sid: 'DEMO0018', dept: 'xw', active: true },
    { id: 'x5', name: '韩川', role: '干事', group: '2026级', phone: '', sid: 'DEMO0019', dept: 'xw', active: true },
    { id: 'x6', name: '成员X6', role: '干事', group: '2023级', phone: '', sid: 'DEMO0020', dept: 'xw', active: true },
    { id: 'x7', name: '成员X7', role: '干事', group: '2026级', phone: '', sid: 'DEMO0021', dept: 'xw', active: true },
    { id: 'x8', name: '成员X8', role: '干事', group: '2026级', phone: '', sid: 'DEMO0022', dept: 'xw', active: true },
    { id: 'x9', name: '成员X9', role: '干事', group: '2026级', phone: '', sid: 'DEMO0023', dept: 'xw', active: true },
    { id: 'x10', name: '成员X10', role: '干事', group: '2026级', phone: '', sid: 'DEMO0024', dept: 'xw', active: true },
    { id: 'x11', name: '成员X11', role: '干事', group: '2026级', phone: '', sid: 'DEMO0025', dept: 'xw', active: true },
    { id: 'x12', name: '成员X12', role: '干事', group: '2026级', phone: '', sid: 'DEMO0026', dept: 'xw', active: true },
    { id: 'x13', name: '成员X13', role: '干事', group: '2026级', phone: '', sid: 'DEMO0027', dept: 'xw', active: true },
    { id: 'x14', name: '成员X14', role: '干事', group: '2024级', phone: '', sid: 'DEMO0028', dept: 'xw', active: true },
    { id: 'j1', name: '高远', role: '部长', group: '2025级', phone: '', sid: 'DEMO0029', dept: 'jx', active: true },
    { id: 'j2', name: '苏木', role: '副部长', group: '2025级', phone: '', sid: 'DEMO0030', dept: 'jx', active: true },
    { id: 'j3', name: '陆宁', role: '副部长', group: '2024级', phone: '', sid: 'DEMO0031', dept: 'jx', active: true },
    { id: 'j4', name: '何夕', role: '副部长', group: '2024级', phone: '', sid: 'DEMO0032', dept: 'jx', active: true },
    { id: 'j5', name: '方也', role: '干事', group: '2026级', phone: '', sid: 'DEMO0033', dept: 'jx', active: true },
    { id: 'j6', name: '成员J6', role: '干事', group: '2025级', phone: '', sid: 'DEMO0034', dept: 'jx', active: true },
    { id: 'j7', name: '成员J7', role: '干事', group: '2026级', phone: '', sid: 'DEMO0035', dept: 'jx', active: true },
    { id: 'j8', name: '成员J8', role: '干事', group: '2026级', phone: '', sid: 'DEMO0036', dept: 'jx', active: true },
    { id: 'j9', name: '成员J9', role: '干事', group: '2026级', phone: '', sid: 'DEMO0037', dept: 'jx', active: true },
    { id: 'j10', name: '成员J10', role: '干事', group: '2026级', phone: '', sid: 'DEMO0038', dept: 'jx', active: true },
    { id: 'j11', name: '成员J11', role: '干事', group: '2026级', phone: '', sid: 'DEMO0039', dept: 'jx', active: true },
    { id: 'j12', name: '成员J12', role: '干事', group: '2026级', phone: '', sid: 'DEMO0040', dept: 'jx', active: true },
    { id: 'j13', name: '成员J13', role: '干事', group: '2026级', phone: '', sid: 'DEMO0041', dept: 'jx', active: true },
    { id: 'j14', name: '成员J14', role: '干事', group: '2026级', phone: '', sid: 'DEMO0042', dept: 'jx', active: true }
  ];
  var posts = [
    { id: 'd1', name: '日常值班', place: '文体部办公室', slots: ['全天'], days: [1, 2, 3, 4, 5, 6, 7] }
  ];
  return {
    meta: { demo: false, seedId: SEED_ID, org: '电视台 / 文体部', owner: '周宁', contact: '',
      createdAt: nowStamp(), updatedAt: nowStamp() },
    people: people,
    posts: posts,
    meetings: [],
    duty: { weeks: [] },
    assets: { spaces: [], equipment: [] },
    reports: [],
    swaps: [],
    logs: [{ at: nowStamp(), action: '初始化名单：42 人 · 三个部门' }]
  };
}

/* 值班日：默认七天都排，可在轮值表的「排班设置」里取消某些日子 */
function dutyDays(db) {
  var p = ((db || DB).posts || [])[0];
  return (p && p.days && p.days.length) ? p.days : [1, 2, 3, 4, 5, 6, 7];
}
function weekDayNo(d) { return ((parseISO(d).getDay() + 6) % 7) + 1; }

/* 值班：勾中的日子每天一名干事；按“上次值班最早优先”轮转，长期均衡 */
function buildWeek(db, startISO, dept) {
  dept = dept || 'wenti';
  var sel = dutyDays(db);
  var dates = weekDates(startISO).filter(function (d) { return sel.indexOf(weekDayNo(d)) >= 0; });
  var inDept = function (p) { return (p.dept || 'wenti') === dept; };
  var gan = (db.people || []).filter(function (p) { return p.active && p.role === '干事' && inDept(p); });
  var pool = gan.length ? gan
    : (db.people || []).filter(function (p) { return p.active && inDept(p) && !isChief(p); });
  if (!pool.length) pool = (db.people || []).filter(function (p) { return p.active && inDept(p); });
  var last = {};
  ((db.duty && db.duty.weeks) || []).forEach(function (w) {
    (w.shifts || []).forEach(function (s) {
      if (!s.personId) return;
      if (!last[s.personId] || s.date > last[s.personId]) last[s.personId] = s.date;
    });
  });
  var order = pool.slice().sort(function (a, b) {
    var la = last[a.id] || '', lb = last[b.id] || '';
    if (la !== lb) return la < lb ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  });
  var post = (db.posts || [])[0] || { id: '', slots: ['全天'] };
  var shifts = dates.map(function (d, i) {
    var pick = order.length ? order[i % order.length] : null;
    return {
      id: uid('sh'), postId: post.id, slot: (post.slots || ['全天'])[0], date: d,
      personId: pick ? pick.id : ''
    };
  });
  return {
    id: uid('wk'), dept: dept, start: startISO, end: addDays(startISO, 6),
    shifts: shifts, swaps: [], handovers: [], createdAt: nowStamp()
  };
}

function load() {
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var d = JSON.parse(raw);
      // 名单版本变了就换成当前名单（旧版演示数据自动清理）
      if (d && d.meta && d.meta.seedId !== SEED_ID) return reseed();
      return d;
    }
  } catch (e) { /* 读到损坏数据时回落到初始名单 */ }
  return reseed();
}
function reseed() {
  var s = seed();
  if (CLOUD) { DB = s; cloudPut(); return s; }
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { }
  return s;
}
function save(msg) {
  DB.meta.updatedAt = nowStamp();
  DB.meta.demo = false;
  if (CLOUD) {
    cloudPut().then(function (r) {
      if (r.status === 401) { lockOut('云端口令失效，请重新输入'); }
      else if (!r.ok) { toast('云端保存失败（HTTP ' + r.status + '）'); }
    }).catch(function () {
      toast('云端保存失败：这条网络连不上，改动只在这台设备的页面上');
    });
  } else {
    try {
      localStorage.setItem(KEY, JSON.stringify(DB));
    } catch (e) {
      toast('本机存储写入失败：' + e.message);
    }
  }
  lastCloudSig = cloudStateSig(DB);
  if (msg) toast(msg);
  paintRailFoot();
}
function logKeep(action) {
  if (!action) return false;
  // 管理员补请假必须留痕，活动标题里出现过滤词也不能丢
  if (/活动补请假/.test(action)) return true;
  if (!/活动|值日|设备/.test(action)) return false;
  return !/人员|部门|备份|导入|清空|恢复|设置|排班|调整|补排|留空/.test(action);
}
function logAct(action) {
  if (!logKeep(action)) return;
  DB.logs = DB.logs || [];
  DB.logs.unshift({ at: nowStamp(), device: adminDeviceId(), action: action });
  if (DB.logs.length > 200) DB.logs.length = 200;
}

/* 便捷查询 */
function isChief(p) { return /台长/.test((p && p.role) || ''); }
function chiefIds() {
  return (DB.people || []).filter(isChief).map(function (p) { return p.id; });
}
function checkGroups(list, itemFn, dept) {
  return groupByDept(list, dept).map(function (g) {
    return '<div class="ck-grp"><div class="ck-grp-h"><span>分组</span>' + esc(groupLabel(g.dept)) + '</div>' +
      '<div class="checkline">' + g.items.map(itemFn).join('') + '</div></div>';
  }).join('');
}
function person(id) {
  var p = (DB.people || []).filter(function (x) { return x.id === id; })[0];
  return p || { id: id, name: '（已移除）', role: '', group: '' };
}
function pName(id) { return id ? person(id).name : '—'; }
function deptChar(p) {
  if (isChief(p)) return { t: '台长', c: 'station' };
  var d = (p && p.dept) || 'wenti';
  return d === 'xw' ? { t: '讯', c: 'xw' } : d === 'jx' ? { t: '像', c: 'jx' } : { t: '体', c: 'wenti' };
}
function roleChar(p) {
  var r = (p && p.role) || '';
  return /副部长/.test(r) ? { t: '副部', c: 'vice' } : /部长/.test(r) ? { t: '部长', c: 'lead' } : { t: '干事', c: 'mem' };
}
function pTags(id) {
  var p = person(id);
  if (!p || !p.id) return '';
  var d = deptChar(p), r = roleChar(p);
  return '<span class="pchip pchip--' + d.c + (isChief(p) ? ' pchip--wide' : '') + '">' + d.t + '</span>' +
    (isChief(p) ? '' : '<span class="pchip pchip--wide pchip--' + r.c + '">' + r.t + '</span>');
}
function pWho(id) {
  if (!id) return '—';
  return '<span class="nm-fix">' + esc(pName(id)) + '</span>' + pTags(id);
}
function deptOfPerson(p) { return isChief(p) ? 'station' : ((p && p.dept) || 'wenti'); }
function peopleInDept(dept, forMeeting) {
  dept = dept || 'wenti';
  return (DB.people || []).filter(function (p) {
    if (!p.active || isChief(p)) return false;
    if (dept === 'station') return true;
    return deptOfPerson(p) === dept;
  });
}
function groupByDept(list, dept) {
  var order = ['station', 'wenti', 'xw', 'jx'];
  if (dept && dept !== 'station') order = [dept];
  var out = [];
  order.forEach(function (dp) {
    var items = list.filter(function (p) { return deptOfPerson(p) === dp; });
    if (!items.length) return;
    out.push({ dept: dp, items: items });
  });
  // 台长属于全台，必须单独成组，不能混进影讯部。
  var rest = list.filter(function (p) { return order.indexOf(deptOfPerson(p)) < 0; });
  var chiefs = rest.filter(isChief);
  if (chiefs.length && order.indexOf('station') < 0) {
    out.unshift({ dept: 'station', items: chiefs });
  }
  var others = rest.filter(function (p) { return !isChief(p); });
  if (others.length) out.push({ dept: 'xw', items: others, mixed: true });
  return out;
}
function meeting(id) { return (DB.meetings || []).filter(function (m) { return m.id === id; })[0] || null; }
function postOf(id) { return (DB.posts || []).filter(function (p) { return p.id === id; })[0] || { name: '', place: '' }; }
function weekOfDept(startISO, dept) {
  dept = dept || 'wenti';
  return (DB.duty.weeks || []).filter(function (w) {
    return w.start === startISO && (w.dept || 'wenti') === dept;
  })[0] || null;
}
function weekOf(startISO) { return (DB.duty.weeks || []).filter(function (w) { return w.start === startISO; })[0] || null; }
function curWeek() { return weekOf(mondayOf(todayISO())); }
function meetPhase(m) {
  // 按活动当天的时间点算：开始前=待开始，进行中=开始到结束之间，结束后=已结束；已归档一律算结束
  if (m && m.archived) return { label: '已结束', kind: 'ok' };
  var day = m.date || '';
  var st = (m.start || '00:00').slice(0, 5);
  var en = (m.end || m.start || '23:59').slice(0, 5);
  var t0 = new Date(day + 'T' + st + ':00').getTime();
  var t1 = new Date(day + 'T' + en + ':00').getTime();
  if (isNaN(t0)) return { label: '待开始', kind: '' };
  if (t1 <= t0) t1 = t0 + 3600000;
  var now = Date.now();
  if (now < t0) return { label: '待开始', kind: '' };
  if (now < t1) return { label: '进行中', kind: 'ok' };
  return { label: '已结束', kind: 'ok' };
}

function meetEnded(m) {
  if (!m || !m.end) return false;
  var day = m.endDate || m.date || '';
  if (!day) return false;
  return nowStamp() > (day + ' ' + m.end);
}
function meetStats(m) {
  var att = m.attendance || {}, leave = 0, present = 0, late = 0, absent = 0;
  (m.expected || []).forEach(function (id) {
    var st = att[id] || 'absent';
    if (st === 'leave') leave++;
    else if (st === 'present') present++;
    else if (st === 'late') { present++; late++; }
    else absent++;
  });
  // 请假的人不计入应到人数，签到率也只按实际应到的人算；没有应到人员时不显示 0%
  var total = (m.expected || []).length - leave;
  var rate = total ? Math.round(present * 100 / total) : null;
  return { total: total, present: present, late: late, leave: leave, absent: absent,
    rate: rate, rateText: rate === null ? '—' : rate + '%' };
}

/* =========================================================
   2b. 部门与视图范围
   ========================================================= */
function deptName(id) {
  var d = DEPTS.filter(function (x) { return x.id === id; })[0];
  return d ? d.name : '文体部';
}
function groupLabel(id) {
  return id === 'station' ? '台长' : deptName(id);
}
function curScopeName() { return SCOPE === 'station' ? '全台' : deptName(SCOPE); }
var DEPT_META_DEFAULT = {
  station: { org: '电视台', owner: '成员P0', contact: '' },
  wenti: { org: '电视台 / 文体部', owner: '周宁', contact: '' },
  xw: { org: '电视台 / 影讯部', owner: '成员X1', contact: '' },
  jx: { org: '电视台 / 影像部', owner: '成员J1', contact: '' }
};
function deptMeta(dp) {
  dp = dp || 'wenti';
  DB.meta = DB.meta || {};
  DB.meta.depts = DB.meta.depts || {};
  if (!DB.meta.depts[dp]) {
    var base = DEPT_META_DEFAULT[dp] || DEPT_META_DEFAULT.wenti;
    if (dp === 'wenti' && (DB.meta.org || DB.meta.owner || DB.meta.contact)) {
      base = { org: DB.meta.org || base.org, owner: DB.meta.owner || base.owner, contact: DB.meta.contact || base.contact };
    }
    DB.meta.depts[dp] = { org: base.org, owner: base.owner, contact: base.contact };
  }
  return DB.meta.depts[dp];
}
function deptChiefName(dp) {
  dp = dp || 'wenti';
  var people = (DB && DB.people) || [];
  for (var i = 0; i < people.length; i++) {
    var p = people[i];
    if (!p || p.active === false) continue;
    if (dp === 'station') {
      if (p.role === '台长') return p.name || '';
    } else if ((p.dept || 'wenti') === dp && p.role === '部长') {
      return p.name || '';
    }
  }
  return '';
}
function stationName() {
  var org = String((DB && DB.meta && DB.meta.org) || '电视台 / 文体部');
  return (org.split(/[·\/]/)[0] || '电视台').trim() || '电视台';
}
function pDeptOf(id) { var p = person(id); return (p && p.dept) || 'wenti'; }
function deptOfByName(name) {
  var p = (DB.people || []).filter(function (x) { return x.name === name; })[0];
  return p ? (p.dept || 'wenti') : 'wenti';
}
function normDB() {
  mergeDutyWeeks();
  (DB.people || []).forEach(function (p) {
    if (isChief(p)) { p.dept = ''; return; }
    if (!p.dept || p.dept === 'chief' || p.dept === 'station') p.dept = 'wenti';
  });
  (DB.meetings || []).forEach(function (m) { if (!m.dept) m.dept = 'wenti'; });
  (DB.reports || []).forEach(function (r) { if (!r.dept) r.dept = r.personId ? pDeptOf(r.personId) : deptOfByName(r.name); });
  (DB.swaps || []).forEach(function (s) { if (!s.dept) s.dept = deptOfByName(s.name); });
  ((DB.duty && DB.duty.weeks) || []).forEach(function (w) { if (!w.dept) w.dept = 'wenti'; });
}
function scopePeople() {
  // 台长属于全台，三个部门的名单里都要有他
  var ppl = (DB.people || []).filter(function (p) { return p.active !== false; });
  if (SCOPE === 'station') return ppl;
  return ppl.filter(function (p) { return (p.dept || 'wenti') === SCOPE || isChief(p); });
}
function scopeMeetings() {
  return (DB.meetings || []).filter(function (m) {
    var d = m.dept || 'wenti';
    if (SCOPE === 'station') return d === 'station';
    return d === SCOPE || d === 'station';   // 部门这边也能看到全台发布的
  });
}
function canEditMeeting(m) {
  // 全台可以看/改所有部门的活动（签到码、签到状态都在内）；部门只能动自己发布的
  if (!m) return false;
  return SCOPE === 'station' || (m.dept || 'wenti') === SCOPE;
}
function recDept(x) {
  if (x && x.personId) {
    var p = (DB.people || []).filter(function (y) { return y.id === x.personId; })[0];
    if (p) return deptOfPerson(p);
  }
  return x.dept || deptOfByName(x.name);
}
function inScopeRec(x) { return SCOPE === 'station' ? true : recDept(x) === SCOPE; }

function peekDept(id) { PEEK = (id === SCOPE ? '' : id); render(); }
function deptChips() {
  if (SCOPE !== 'station') return '';
  return '<div class="scope-tabs">' + DEPTS.map(function (d) {
    var on = (PEEK || SCOPE) === d.id;
    return '<button class="scope-tab' + (on ? ' on' : '') + '" onclick="peekDept(\'' + d.id + '\')">' + d.name +
      (d.id === 'station' ? '发布' : '') + '</button>';
  }).join('') + '</div>';
}
function savedScope() { try { return localStorage.getItem(SCOPE_KEY) || ''; } catch (e) { return ''; } }
function setScope(id) {
  SCOPE = id; PEEK = '';
  repKind = ''; repRef = ''; repFrom = ''; repTo = '';
  try { localStorage.setItem(SCOPE_KEY, id); } catch (e) { }
  closeModal();
  go('/home');
  render();
  toast('已切到「' + (id === 'station' ? '全台' : deptName(id)) + '」');
}
function openScope() {
  if (!ADMIN) { unlockScreen('先输入管理员口令'); return; }
  modal('选择视图',
    '<div class="hintline">同一个口令。全台：发全台大会与拍摄任务、管全台人员；部门：只管本部门的活动与人员。</div>' +
    '<div class="scope-pick">' + DEPTS.map(function (d) {
      return '<button class="scope-opt' + (d.id === SCOPE ? ' on' : '') + '" onclick="setScope(\'' + d.id + '\')">' +
        '<b>' + d.name + '</b><span>' + (d.id === 'station' ? '全台大会 · 拍摄任务 · 全台人员' : '本部门的活动与人员') +
        '</span></button>';
    }).join('') + '</div>',
    '',
    { center: true, noX: true });
}

/* =========================================================
   3. 视图路由
   ========================================================= */
function narrow() {
  try { return window.matchMedia('(max-width:699px)').matches; } catch (e) { return window.innerWidth < 700; }
}
var lastNarrow = narrow();
window.addEventListener('resize', function () {
  var n = narrow();
  if (n !== lastNarrow) { lastNarrow = n; if (typeof render === 'function') render(); }
});

var VIEWS = [
  { key: 'home', label: '总览' },
  { key: 'meetings', label: '活动发起与管理' },
  { key: 'duty', label: '轮值表' },
  { key: 'reports', label: '报告中心' },
  { key: 'inbox', label: '申请上报' },
  { key: 'admin', label: '人员与设置' }
];
var PARTS = [];

function go(path) {
  var t = '#' + path;
  if (location.hash === t) { render(); return; }   // 已经在目标页时也要重绘
  location.hash = t;
}
function bindNav() {
  var nav = document.getElementById('nav');
  var down = null, lastTap = 0;
  nav.addEventListener('pointerdown', function (e) {
    var a = e.target.closest ? e.target.closest('a') : null;
    down = a ? { a: a, x: e.clientX, y: e.clientY } : null;
  }, true);
  nav.addEventListener('pointerup', function (e) {
    var rec = down; down = null;
    if (!rec || !rec.a) return;
    if (Math.abs(e.clientX - rec.x) > 8 || Math.abs(e.clientY - rec.y) > 8) return;
    var href = rec.a.getAttribute('href') || '';
    if (href.charAt(0) !== '#') return;
    lastTap = Date.now();
    e.preventDefault();
    go(href.slice(1));
  }, true);
  nav.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a') : null;
    if (!a || !nav.contains(a)) return;
    var href = a.getAttribute('href') || '';
    if (href.charAt(0) !== '#') return;
    e.preventDefault();
    if (Date.now() - lastTap < 500) return;
    go(href.slice(1));
  }, true);
}
function parseRoute() {
  var h = (location.hash || '#/home').replace(/^#/, '');
  return h.split('/').filter(function (s) { return s.length; });
}
function curView() {
  var p = PARTS[0] || 'home';
  if (p === 'meet') return 'meetings';
  if (p === 'sign') return 'meetings';
  return p;
}
function paintNav() {
  var cur = curView();
  var nav = document.getElementById('nav');
  var sig = VIEWS.map(function (v) { return v.key; }).join(',');
  if (nav.getAttribute('data-sig') !== sig || !nav.children.length) {
    nav.setAttribute('data-sig', sig);
    nav.innerHTML = VIEWS.map(function (v) {
      return '<a href="#/' + v.key + '">' + v.label + '</a>';
    }).join('');
  }
  for (var i = 0; i < nav.children.length; i++) {
    var a = nav.children[i];
    var key = (a.getAttribute('href') || '').replace('#/', '');
    if (key === cur) a.classList.add('on'); else a.classList.remove('on');
  }
}
function paintRailFoot() {
  if (!DB) return;
  var rail = document.querySelector('.rail');
  if (rail) rail.classList.toggle('rail--locked', !ADMIN);
  document.getElementById('railName').textContent =
    (!ADMIN) ? stationName() : (SCOPE === 'station' ? stationName() : curScopeName());
  var devBtn = document.getElementById('railDevices');
  if (devBtn) devBtn.hidden = !(CLOUD && ADMIN_TOKEN);
  var devBtnMobile = document.getElementById('railDevicesMobile');
  if (devBtnMobile) devBtnMobile.hidden = !(CLOUD && ADMIN_TOKEN);
  var mid = document.getElementById('railMid');
  if (mid) mid.hidden = !(CLOUD && ADMIN_TOKEN);
  var sc = document.getElementById('scopeChip');
  if (sc) sc.textContent = curScopeName() + '视图 · 切换';
}
function render() {
  if (!DB) return;
  if (CLOUD && !ADMIN) { hideBootSkeleton(); unlockScreen(''); return; }
  removeLoginAura();
  PARTS = parseRoute();
  document.body.setAttribute('data-view', curView());
  paintNav();
  var app = document.getElementById('app');
  var html = '';
  var v = PARTS[0] || 'home';
  if (v === 'home') html = viewHome();
  else if (v === 'meetings') html = viewMeetings();
  else if (v === 'meet') html = viewMeeting(PARTS[1]);
  else if (v === 'duty') html = viewDuty(PARTS[1]);
  else if (v === 'reports') html = viewReports();
  else if (v === 'inbox') html = viewInbox();
  else if (v === 'admin') html = viewAdmin();
  else html = '<div class="empty">页面不存在。<br><a href="#/home">回到总览</a></div>';
  app.innerHTML = html;
  balancePhActs();
  var fitMeet = !!app.querySelector('.roster-sec');
  app.classList.toggle('app--meet', fitMeet);
  var mainEl = document.querySelector('.main');
  if (mainEl) mainEl.classList.toggle('main--meet', fitMeet);
  paintRailFoot();
  requestAnimationFrame(hideBootSkeleton);
}

/* 手机端页头按钮：每行最多 3 个，按行均分；单个「新建活动」保持原样 */
function balancePhActs() {
  if (window.innerWidth > 699) return;
  Array.prototype.forEach.call(document.querySelectorAll('.ph-acts'), function (box) {
    var kids = Array.prototype.slice.call(box.children);
    if (kids.length < 2) return;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < kids.length; i += 3) {
      var row = document.createElement('div');
      row.className = 'ph-row';
      for (var j = i; j < Math.min(i + 3, kids.length); j++) row.appendChild(kids[j]);
      frag.appendChild(row);
    }
    box.innerHTML = '';
    box.appendChild(frag);
  });
}

/* 弹窗 */
function modal(title, body, footer, opts) {
  opts = opts || {};
  var mask = document.getElementById('mask');
  var foot = footer === undefined ? '<button class="btn" onclick="closeModal()">关闭</button>' : footer;
  mask.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' +
    '<div class="modal-h"><h3>' + title + '</h3>' + (opts.noX ? '' : '<button class="x" onclick="closeModal()" aria-label="关闭">×</button>') + '</div>' +
    '<div class="modal-b">' + body + '</div>' +
    (foot ? '<div class="modal-f">' + foot + '</div>' : '') + '</div>';
  mask.classList.toggle('mask--center', !!opts.center);
  mask.classList.add('on');
}
function closeModal() {
  if (EXPIRY_LOCK) return;
  var mask = document.getElementById('mask');
  mask.classList.remove('on');
  mask.classList.remove('mask--center');
  mask.innerHTML = '';
}
document.getElementById('mask').addEventListener('click', function (e) {
  if (EXPIRY_LOCK) return;
  if (e.target === this) closeModal();
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !EXPIRY_LOCK) closeModal(); });

/* 管理员会话到期：弹窗倒计时 10 秒；点「继续工作」再延长 1 天，否则强制重新登录 */
function applyAdminExpiry(iso) {
  var t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return;
  ADMIN_EXPIRES_AT = t;
  try { localStorage.setItem(KEY_ADMIN_EXPIRES, String(t)); } catch (e) { }
}

function clearAdminExpiryWatch() {
  if (EXPIRY_TIMER) { clearTimeout(EXPIRY_TIMER); EXPIRY_TIMER = null; }
  if (EXPIRY_TICK) { clearInterval(EXPIRY_TICK); EXPIRY_TICK = null; }
  EXPIRY_LOCK = false;
}

function closeExpiryModal() {
  EXPIRY_LOCK = false;
  if (EXPIRY_TICK) { clearInterval(EXPIRY_TICK); EXPIRY_TICK = null; }
  var mask = document.getElementById('mask');
  if (mask) { mask.classList.remove('on'); mask.innerHTML = ''; }
}

function scheduleAdminExpiry() {
  clearAdminExpiryWatch();
  if (!CLOUD || !ADMIN_TOKEN || !ADMIN_EXPIRES_AT) return;
  var wait = ADMIN_EXPIRES_AT - Date.now();
  if (wait <= 0) { showAdminExpiryModal(); return; }
  EXPIRY_TIMER = setTimeout(function () { checkAdminExpiry(); }, wait);
  // 后台标签页的定时器可能被节流，额外低频检查一次；切回页面时 autoRefreshTick 也会检查
  EXPIRY_TICK = setInterval(checkAdminExpiry, 15000);
}

function checkAdminExpiry() {
  if (!CLOUD || !ADMIN_TOKEN || !ADMIN_EXPIRES_AT) return false;
  if (Date.now() < ADMIN_EXPIRES_AT) return false;
  if (!EXPIRY_LOCK) showAdminExpiryModal();
  return true;
}

function showAdminExpiryModal() {
  if (!ADMIN_TOKEN || EXPIRY_LOCK) return;
  EXPIRY_LOCK = true;
  if (EXPIRY_TIMER) { clearTimeout(EXPIRY_TIMER); EXPIRY_TIMER = null; }
  if (EXPIRY_TICK) { clearInterval(EXPIRY_TICK); EXPIRY_TICK = null; }
  var left = 10;
  var mask = document.getElementById('mask');
  mask.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' +
    '<div class="modal-h"><h3>登录已满一天</h3></div>' +
    '<div class="modal-b"><div class="hintline">登录已持续 1 天，<b id="expCount">10</b> 秒后将退出，需要重新输入口令。</div>' +
    '<div class="hintline" style="margin-top:8px">点击「继续工作」可再延长 1 天。</div></div>' +
    '<div class="modal-f"><button class="btn btn--primary" id="expBtn" onclick="extendAdminSession()">继续工作</button></div></div>';
  mask.classList.add('on');
  EXPIRY_TICK = setInterval(function () {
    left--;
    var el = document.getElementById('expCount');
    if (left <= 0) {
      if (EXPIRY_TICK) { clearInterval(EXPIRY_TICK); EXPIRY_TICK = null; }
      forceAdminRelogin();
      return;
    }
    if (el) el.textContent = String(left);
  }, 1000);
}

function extendAdminSession() {
  var btn = document.getElementById('expBtn');
  if (btn) { btn.disabled = true; btn.textContent = '正在延长…'; }
  fetch('/api/admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': ADMIN },
    body: JSON.stringify({ token: ADMIN_TOKEN, device: adminDeviceId(), extend: true })
  }).then(function (r) {
    return r.text().then(function (t) {
      var j = {};
      try { j = JSON.parse(t) || {}; } catch (e) { }
      if (!r.ok || !j.expiresAt) throw new Error(j.error || ('HTTP ' + r.status));
      return j;
    });
  }).then(function (j) {
    applyAdminExpiry(j.expiresAt);
    closeExpiryModal();
    scheduleAdminExpiry();
    toast('已延长 1 天');
  }).catch(function () {
    forceAdminRelogin();
  });
}

function forceAdminRelogin() {
  clearAdminExpiryWatch();
  var mask = document.getElementById('mask');
  if (mask) { mask.classList.remove('on'); mask.innerHTML = ''; }
  lockOut('登录已满一天，请重新登录');
}

/* 管理员登录设备：普通文字入口 + 简单列表；只展示设备编号、最后活跃和到期时间 */
function fmtSessionTime(v) {
  var s = String(v || '').trim();
  if (!s) return '—';
  if (!/[Zz]|[+-]\d{2}:?\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
  var t = Date.parse(s);
  if (!Number.isFinite(t)) return '—';
  var d = new Date(t);
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function openAdminSessions() {
  if (!CLOUD) { toast('预览页面不读取线上设备'); return; }
  if (!ADMIN_TOKEN) { toast('登录后才能查看登录设备'); return; }
  modal('登录设备',
    '<div id="sessList" class="hintline"><span class="spinner"></span> 正在读取设备…</div>',
    '<button class="btn" onclick="loadAdminSessions()">刷新</button><button class="btn" onclick="closeModal()">关闭</button>');
  loadAdminSessions();
}

function loadAdminSessions() {
  var box = document.getElementById('sessList');
  if (!box) return;
  box.innerHTML = '<div class="hintline"><span class="spinner"></span> 正在读取设备…</div>';
  fetch('/api/admin?list=1', { headers: adminHeaders({ 'cache-control': 'no-store' }) })
    .then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = JSON.parse(t) || {}; } catch (e) { }
        if (r.status === 401) { closeModal(); lockOut('会话已失效，请重新登录'); throw new Error('session'); }
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    })
    .then(renderAdminSessions)
    .catch(function () { });
}

function renderAdminSessions(j) {
  var box = document.getElementById('sessList');
  if (!box) return;
  var list = (j.sessions || []).slice();
  list.sort(function (a, b) {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return String(b.at || '').localeCompare(String(a.at || ''));
  });
  if (!list.length) {
    box.innerHTML = '<div class="hintline">没有可显示的登录设备。</div>';
    return;
  }
  var online = Number(j.online);
  if (!Number.isFinite(online)) online = list.filter(function (s) { return !!s.online; }).length;
  box.innerHTML = '<div class="hintline" style="margin-bottom:2px">当前 ' + Number(j.active || list.length) + ' 台，' + online + ' 台在线，最多 ' + Number(j.limit || 8) + ' 台。</div>' +
    list.map(function (s) {
      var did = String(s.deviceId || '');
      var current = !!s.current || did === String(j.currentDeviceId || '');
      var tail = did.length > 8 ? did.slice(-6) : did;
      var expired = !!s.expired;
      var online = !!s.online && !expired;
      var label = String(s.deviceLabel || '').trim();
      var title = current ? '当前设备' : (label || ('设备 · ' + tail));
      var meta = [];
      if (current && label) meta.push(label);
      if (!current && label) meta.push('编号 ' + tail);
      meta.push('最近活跃 ' + fmtSessionTime(s.at));
      meta.push(expired ? '已过期' : ('到期 ' + fmtSessionTime(s.expiresAt)));
      return '<div class="sess-row"><div class="sess-main">' +
        '<b>' + esc(title) + '</b>' +
        (current ? ' ' + chip('ok', '本机') : '') +
        ' ' + (expired ? chip('', '已过期') : (online ? chip('ok', '在线') : chip('', '已下线'))) +
        '<div class="sess-meta">' + esc(meta.join('　·　')) + '</div>' +
        '</div><div class="sess-act">' +
        (current ? '' : '<button class="btn--link" onclick="kickAdminSession(\'' + esc(did) + '\')">踢下线</button>') +
        '</div></div>';
    }).join('');
}

function kickAdminSession(deviceId) {
  if (!deviceId) return;
  if (!window.confirm('把这台设备踢下线？它需要重新登录后才能继续使用。')) return;
  var h = adminHeaders({ 'content-type': 'application/json', 'x-admin-key': ADMIN });
  fetch('/api/admin', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ kick: deviceId })
  }).then(function (r) {
    return r.text().then(function (t) {
      var j = {};
      try { j = JSON.parse(t) || {}; } catch (e) { }
      if (r.status === 401) { closeModal(); lockOut('会话已失效，请重新登录'); throw new Error('session'); }
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      return j;
    });
  }).then(function () {
    toast('已踢下线');
    loadAdminSessions();
  }).catch(function (e) {
    if (e && e.message !== 'session') toast(e.message || '操作失败');
  });
}

function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
function pick(id) { var e = document.getElementById(id); return e ? e.checked : false; }

/* =========================================================
   4. 通用渲染零件
   ========================================================= */
function peopleOptions(sel, onlyActive, onlyRole, dept) {
  var list = (DB.people || []).filter(function (p) {
    if (onlyActive && !p.active) return false;
    if (onlyRole && p.role !== onlyRole && p.id !== sel) return false;
    if (dept && dept !== 'station' && deptOfPerson(p) !== dept && p.id !== sel) return false;
    return true;
  });
  return groupByDept(list, dept).map(function (g) {
    return '<optgroup label="' + esc(groupLabel(g.dept)) + '">' + g.items.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('') + '</optgroup>';
  }).join('');
}
/* 任意人员列表 → 按部门分组的 optgroup */
function listOptions(list, sel) {
  return groupByDept(list, '').map(function (g) {
    return '<optgroup label="' + esc(groupLabel(g.dept)) + '">' + g.items.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('') + '</optgroup>';
  }).join('');
}
function who(id) {
  var p = person(id);
  return '<span class="who"><span class="avatar">' + esc(initials(p.name)) + '</span><span><span class="nm-fix">' + esc(p.name) + '</span>' + pTags(p.id) + '</span></span>';
}
function chip(tone, text) {
  var t = tone ? ' chip--' + tone : '';
  return '<span class="chip' + t + '">' + esc(text) + '</span>';
}
function attChip(st) {
  if (st === 'present') return chip('ok', '已到');
  if (st === 'late') return chip('warn', '迟到');
  if (st === 'leave') return chip('', '请假');
  return chip('bad', '未到');
}
function demoNote() { return ''; }
function hasHandover(wk, s) {
  return dutyResult(wk, s) === 'done';
}
function signedInfo(m) {
  var att = m.attendance || {};
  return (m.expected || []).filter(function (id) { return att[id] === 'present' || att[id] === 'late'; });
}

/* =========================================================
   5. 总览
   ========================================================= */
function homeWeeks() {
  return [{ dept: 'station', wk: weekShell(mondayOf(todayISO())) }];
}

function viewHome() {
  var today = todayISO();
  var packs = homeWeeks();
  var todayShifts = [];
  packs.forEach(function (p) {
    (p.wk.shifts || []).forEach(function (s) { if (s.date === today && s.personId) todayShifts.push({ dept: p.dept, s: s, wk: p.wk }); });
  });
  var filled = packs.reduce(function (n, p) { return n + (p.wk.shifts || []).filter(function (s) { return s.personId; }).length; }, 0);

  var todayCard = todayShifts.length ? todayShifts.map(function (it) {
    var owner = deptOfPerson(person(it.s.personId));
    var canOperate = SCOPE === 'station' || owner === SCOPE;
    return '<div class="duty-today">' +
      '<div class="who-big">' + pWho(it.s.personId) + '</div>' +
      (canOperate ? '<div class="acts">' + dutyStateChip(it.wk, it.s) +
        '<button class="btn btn--sm btn--primary" onclick="openHandover(\'' + it.s.id + '\')">值日确认</button>' +
      '</div>' : '') + '</div>';
  }).join('') : '<div class="hintline">今天无人值班</div>';

  var weekCells = weekDates(mondayOf(today)).map(function (d) {
    var names = [];
    packs.forEach(function (p) {
      (p.wk.shifts || []).filter(function (s) { return s.date === d; }).forEach(function (s) {
        names.push(pName(s.personId));
      });
    });
    return '<div class="week-cell' + (d === today ? ' today' : '') + '">' +
      '<div class="wd">' + md(d) + '　' + dayCN(d) + '</div>' +
      '<div class="wn">' + (names.length ? esc(names.join('、')) : '<span class="muted">—</span>') + '</div></div>';
  }).join('');

  return `
  <div class="ph">
    <div>
      <h1>总览</h1>
      <div class="sub">${esc(today)} ${dayCN(today)} · 第 ${weekNo(today)} 周</div>
    </div>
  </div>
  ${DB.meta.demo ? demoNote() : ''}

  ${reportPendingBlock()}

  ${upcomingBlock()}

  <div class="sec-title"><h2>今日值班</h2></div>
  <div class="panel"><div class="panel-b">${todayCard}</div></div>

  <div class="panel">
      <div class="panel-h"><h3>本周轮值一览</h3></div>
      <div class="panel-b tight"><div class="week-grid">${weekCells}</div></div>
  </div>`;
}

/* =========================================================
   6. 活动列表
   ========================================================= */
function meetRowHTML(m) {
  var st = meetStats(m);
  var ph = meetPhase(m);
  return `<tr${ph.label === '进行中' ? ' class="row-live"' : ''} onclick="go('/meet/${m.id}')" style="cursor:pointer">
    <td class="num" style="white-space:nowrap">${pollTimePending(m) ? '—' : esc(m.date.slice(5)) + ' ' + esc(dayCN(m.date)) + ' <span class="muted">' + esc(m.start) + '–' + esc(m.end) + '</span>'}</td>
    <td><b class="meet-title">${esc(m.title)}</b><br><span class="muted">${esc(m.place)}</span></td>
    <td>${chip('type', m.type)}${((m.dept || 'wenti') === 'station' && SCOPE !== 'station') ? ' <span class="chip chip--type chip--ok">全台</span>' : ''}</td>
    <td>${pWho(m.host)}</td>
    <td class="num">${st.present}/${st.total}</td>
    <td>${st.rateText}${st.late ? ' <span class="chip chip--warn">迟到' + st.late + '</span>' : ''}</td>
    <td>${m.archived ? '<span class="stamp">已归档</span>' : chip(ph.kind, ph.label)}</td>
  </tr>`;
}

function meetCardHTML(m) {
  var st = meetStats(m), ph = meetPhase(m);
  var whenText = pollTimePending(m) ? '—' : esc(m.date.slice(5)) + ' ' + esc(dayCN(m.date)) + ' ' + esc(m.start) + '–' + esc(m.end);
  return '<div class="mcard mcard--meet' + (ph.label === '进行中' ? ' mcard--live' : '') + '" onclick="go(\'/meet/' + m.id + '\')" style="cursor:pointer">' +
    '<div class="mcard-when">' + whenText + '</div>' +
    '<div class="mcard-t mcard-t--meet"><b>' + esc(m.title) + '</b><span class="mcard-t-tags">' + (m.type ? chip('type', m.type) : '') +
    (((m.dept || 'wenti') === 'station' && SCOPE !== 'station') ? '<span class="chip chip--type chip--ok">全台</span>' : '') +
    (m.archived ? '<span class="stamp">已归档</span>' : chip(ph.kind, ph.label)) + '</span></div>' +
    '<div class="mcard-m">' + (m.place ? esc(m.place) + '　' : '') + '主持：' + pWho(m.host) + '　实到 ' + st.present + '/' + st.total + '　签到率 ' + st.rateText +
    (st.late ? '　迟到 ' + st.late : '') + '</div></div>';
}

function viewMeetings() {
  var want = PEEK || SCOPE;
  var scopeLabel = want === 'station' ? '电视台全体' : deptName(want);
  var readOnlyDept = !!(PEEK && PEEK !== SCOPE);
  var emptyHint = readOnlyDept ? '前往各分部门新建' : '点右上角新建第一场会';
  var list = (DB.meetings || []).filter(function (m) {
    var d = m.dept || 'wenti';
    if (PEEK && PEEK !== 'station') return d === PEEK;          // 全台视图下点部门标签：只看那个部门
    if (want === 'station') return d === 'station';
    return d === want || d === 'station';                       // 部门视图：本部门 + 全台
  })
    .slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  var active = list.filter(function (m) { return meetPhase(m).label !== '已结束'; });
  var ended = list.filter(function (m) { return meetPhase(m).label === '已结束'; });

  function meetTableBox(groupRows) {
    return '<div class="panel"><div class="panel-b tight"><div class="tbl-wrap"><table class="tbl">' +
      '<colgroup><col style="width:18%"><col style="width:22%"><col style="width:10%"><col style="width:14%"><col style="width:9%"><col style="width:12%"><col style="width:13%"></colgroup>' +
      '<thead><tr><th>日期</th><th>活动</th><th>类型</th><th>主持人</th><th>实到</th><th>签到率</th><th>状态</th></tr></thead>' +
      '<tbody>' + groupRows + '</tbody></table></div></div></div>';
  }
  function meetCardBox(group) {
    return '<div class="panel"><div class="panel-b" style="padding:0">' + group.map(meetCardHTML).join('') + '</div></div>';
  }
  function meetSection(title, group) {
    return '<div class="sec-title" style="margin-top:18px"><h2>' + title + '</h2><span>' + group.length + ' 场</span></div>' +
      (narrow() ? meetCardBox(group) : meetTableBox(group.map(meetRowHTML).join('')));
  }

  var topBox = active.length ? meetSection('进行中与未来活动', active)
    : (ended.length ? '<div class="sec-title" style="margin-top:18px"><h2>进行中与未来活动</h2><span>0 场</span></div><div class="panel"><div class="panel-b"><div class="hintline">现在没有进行中或待开始的活动。</div></div></div>' : '');
  var endedBox = ended.length ? meetSection('已结束的活动', ended) : '';
  var listBox = topBox + endedBox ||
    '<div class="panel"><div class="panel-b"><div class="hintline">还没有活动，' + emptyHint + '。</div></div></div>';

  return `
  <div class="ph">
    <div><h1>活动发起与管理</h1><div class="sub">${esc(scopeLabel)} · 共 ${list.length} 场</div></div>
    <div class="ph-acts">${(PEEK && PEEK !== SCOPE) ? '' : '<button class="btn btn--primary" onclick="openNewMeeting()">新建活动</button>'}</div>
  </div>
  ${deptChips()}
  ${(SCOPE !== 'station' && PEEK && PEEK !== SCOPE) ? '<div class="note">只读：这是「' + esc(deptName(PEEK)) + '」的活动，回到「' + esc(curScopeName()) + '」才能改。</div>' : ''}
  ${DB.meta.demo ? demoNote() : ''}
  ${listBox}
`;
}

var PROJ = [];
var PROJ_DEPT = '';
var PROJ_ARM = -1;
function projTone(i) { return ['proj--blue', 'proj--yellow', 'proj--green'][i % 3]; }
function emptyProj() { return { name: '', need: 2, date: '', start: '', end: '', place: '', people: [] }; }

function projRowHTML(p, i) {
  var cand = peopleInDept(PROJ_DEPT || SCOPE);
  var ppl = checkGroups(cand, function (x) {
    var on = (p.people || []).indexOf(x.id) >= 0;
    return '<label><input type="checkbox" class="pr-p" value="' + x.id + '"' + (on ? ' checked' : '') + '> ' + esc(x.name) + pTags(x.id) + '</label>';
  });
  return '<div class="proj ' + projTone(i) + '">' +
    '<div class="proj-h"><b>任务 ' + (i + 1) + '</b><span class="proj-del">' +
    (PROJ_ARM === i
      ? '<button type="button" class="btn btn--danger btn--sm" onclick="delProj(' + i + ')">确认删除</button>' +
        '<button type="button" class="btn btn--sm" onclick="cancelDelProj()">取消</button>'
      : '<button type="button" class="btn--link" onclick="delProj(' + i + ')">删除</button>') +
    '</span></div>' +
    '<div class="frow"><div class="field"><label>任务名称</label><div class="proj-name-row">' +
    '<input class="inp pr-name" value="' + esc(p.name) + '" placeholder="如：主机位拍摄">' +
    '</div></div>' +
    '<div class="field"><label>需要人数</label><input class="inp pr-need" type="number" min="1" max="30" value="' + (p.need || 2) + '"></div></div>' +
    '<div class="nm-base" style="margin-top:9px">' +
    '<div class="field"><label>日期</label><input class="inp pr-date" type="date" value="' + esc(p.date) + '"></div>' +
    '<div class="field"><label>开始</label><input class="inp pr-start" type="time" value="' + esc(p.start) + '"></div>' +
    '<div class="field"><label>结束</label><input class="inp pr-end" type="time" value="' + esc(p.end) + '"></div>' +
    '<div class="field"><label>地点</label><input class="inp pr-place" value="' + esc(p.place) + '" placeholder="如：W606"></div></div>' +
    '<div class="field" style="margin-top:9px"><label>指定人员<span class="hintline" style="display:inline;margin-left:6px;font-weight:400">——可先指定人员——剩余名额供自由报名</span></label><div class="checkline boxed">' + ppl + '</div></div>' +
    '</div>';
}

function readProj() {
  return [].slice.call(document.querySelectorAll('#nm-proj .proj')).map(function (r) {
    var ppl = [].slice.call(r.querySelectorAll('.pr-p')).filter(function (c) { return c.checked; })
      .map(function (c) { return c.value; });
    return {
      name: (r.querySelector('.pr-name').value || '').trim(),
      need: Math.max(1, parseInt(r.querySelector('.pr-need').value, 10) || 1),
      date: r.querySelector('.pr-date').value,
      start: r.querySelector('.pr-start').value,
      end: r.querySelector('.pr-end').value,
      place: (r.querySelector('.pr-place').value || '').trim(),
      people: ppl
    };
  });
}
function renderProj() {
  var box = document.getElementById('nm-proj');
  if (!box) return;
  box.innerHTML = PROJ.map(projRowHTML).join('');
}
function addProj() {
  PROJ = readProj();
  PROJ_ARM = -1;
  var p = emptyProj();
  p.date = val('nm-date'); p.start = val('nm-start'); p.end = val('nm-end');
  PROJ.push(p);
  renderProj();
}
function cancelDelProj() { PROJ = readProj(); PROJ_ARM = -1; renderProj(); }
function delProj(i) {
  PROJ = readProj();
  if (PROJ_ARM !== i) { PROJ_ARM = i; renderProj(); return; }
  PROJ.splice(i, 1);
  PROJ_ARM = -1;
  if (!PROJ.length) PROJ = [emptyProj()];
  renderProj();
}

function isShoot() { return val('nm-type') === '拍摄任务'; }
var LASTDT = { date: '', start: '', end: '' };
var TIME_MODE = 'manual';
var POLL_OPTS = [];

function pollDefaultOpts() {
  var today = todayISO();
  return [
    { date: addDays(today, 1), start: '19:30', end: '20:30' },
    { date: addDays(today, 2), start: '19:30', end: '20:30' }
  ];
}
function pollOptRow(o, i) {
  return '<div class="poll-opt ' + projTone(i) + '" data-i="' + i + '">' +
    '<div class="field poll-date"><label>日期</label><input class="inp po-date" type="date" value="' + esc(o.date || '') + '"></div>' +
    '<div class="field"><label>开始</label><input class="inp po-start" type="time" value="' + esc(o.start || '') + '"></div>' +
    '<div class="field"><label>结束</label><input class="inp po-end" type="time" value="' + esc(o.end || '') + '"></div>' +
    '<button type="button" class="btn btn--ghost btn--sm poll-del" onclick="removePollOption(' + i + ')">删除</button>' +
  '</div>';
}
function renderPollOptions() {
  var box = document.getElementById('nm-poll-options');
  if (!box) return;
  box.innerHTML = POLL_OPTS.map(pollOptRow).join('');
}
function readPollOptions() {
  var rows = [].slice.call(document.querySelectorAll('#nm-poll-options .poll-opt'));
  return rows.map(function (row) {
    return {
      date: (row.querySelector('.po-date') || {}).value || '',
      start: (row.querySelector('.po-start') || {}).value || '',
      end: (row.querySelector('.po-end') || {}).value || ''
    };
  });
}
function addPollOption() {
  POLL_OPTS = readPollOptions();
  var last = POLL_OPTS[POLL_OPTS.length - 1] || { date: todayISO(), start: '19:30', end: '20:30' };
  POLL_OPTS.push({ date: last.date || todayISO(), start: last.start || '19:30', end: last.end || '20:30' });
  renderPollOptions();
}
function removePollOption(i) {
  POLL_OPTS = readPollOptions();
  if (POLL_OPTS.length <= 1) { toast('至少保留一个时间段'); return; }
  POLL_OPTS.splice(i, 1);
  renderPollOptions();
}
function setTimeMode(mode) {
  if (isShoot()) mode = 'manual';
  TIME_MODE = mode === 'poll' ? 'poll' : 'manual';
  [].forEach.call(document.querySelectorAll('#nm-time-seg button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-tm') === TIME_MODE);
  });
  ['nm-date', 'nm-start', 'nm-end'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.parentNode.hidden = TIME_MODE === 'poll';
  });
  var pw = document.getElementById('nm-poll-wrap');
  if (pw) pw.hidden = TIME_MODE !== 'poll';
  var tw = document.getElementById('nm-time-wrap');
  if (tw) tw.hidden = TIME_MODE === 'poll';
}

// 活动时间改了：项目时间里仍然等于旧活动时间的，跟着一起改
function onMeetTime(k) {
  if (!isShoot()) return;
  var now = val(k === 'date' ? 'nm-date' : k === 'start' ? 'nm-start' : 'nm-end');
  PROJ = readProj();
  PROJ.forEach(function (p) {
    if (!p[k] || p[k] === LASTDT[k]) p[k] = now;
  });
  LASTDT[k] = now;
  renderProj();
}

function onTypeChange() {
  var shoot = isShoot();
  var tseg = document.getElementById('nm-time-seg');
  if (tseg) tseg.parentNode.hidden = shoot;
  setTimeMode(shoot ? 'manual' : TIME_MODE);
  var tw = document.getElementById('nm-time-wrap');
  if (tw) tw.hidden = shoot || TIME_MODE === 'poll';
  if (shoot) {
    PROJ = readProj();
    PROJ.forEach(function (p) {
      if (!p.date) p.date = val('nm-date');
      if (!p.start) p.start = val('nm-start');
      if (!p.end) p.end = val('nm-end');
    });
    LASTDT = { date: val('nm-date'), start: val('nm-start'), end: val('nm-end') };
    renderProj();
  }
  document.getElementById('nm-place-wrap').hidden = shoot;
  document.getElementById('nm-att-wrap').hidden = shoot;
  document.getElementById('nm-proj-wrap').hidden = !shoot;
}

function typeOptions() {
  var list = SCOPE === 'station' ? ['全台大会', '拍摄任务'] : ['例会', '临时会议', '拍摄任务'];
  return list.map(function (t) { return '<option>' + t + '</option>'; }).join('');
}

function openNewMeeting() {
  var today = todayISO();
  var allPeople = peopleInDept(SCOPE === 'station' ? 'station' : SCOPE);
  var chief = (DB.people || []).filter(isChief)[0];
  var defHost = (SCOPE === 'station' && chief) ? chief.id : (allPeople[0] && allPeople[0].id);
  var defRec = (SCOPE === 'station' && chief) ? chief.id : (allPeople[1] && allPeople[1].id);
  PROJ_DEPT = SCOPE === 'station' ? 'station' : SCOPE;
  PROJ = [emptyProj()];
  PROJ_ARM = -1;
  TIME_MODE = 'manual';
  POLL_OPTS = pollDefaultOpts();
  modal('新建活动', `
    <div class="frow">
      <div class="field"><label for="nm-title">活动题目</label><input class="inp" id="nm-title" placeholder="如：第 12 周文体部例会"></div>
      <div class="field"><label for="nm-type">类型</label><select class="inp" id="nm-type" onchange="onTypeChange()">
        ${typeOptions()}</select></div>
    </div>
    <div class="nm-time-head" style="margin-top:11px">
      <div class="field"><label>时间安排</label>
        <div class="seg" id="nm-time-seg">
          <button type="button" class="on" data-tm="manual" onclick="setTimeMode('manual')">手动设定</button>
          <button type="button" data-tm="poll" onclick="setTimeMode('poll')">发起投票</button>
        </div>
      </div>
      <div class="field" id="nm-place-wrap"><label for="nm-place">地点</label><input class="inp" id="nm-place" placeholder="如：文体部办公室"></div>
    </div>
    <div class="nm-base" style="margin-top:11px" id="nm-time-wrap">
      <div class="field"><label for="nm-date">日期</label><input class="inp" id="nm-date" type="date" value="${today}" onchange="onMeetTime('date')"></div>
      <div class="field"><label for="nm-start">开始</label><input class="inp" id="nm-start" type="time" value="19:30" onchange="onMeetTime('start')"></div>
      <div class="field"><label for="nm-end">结束</label><input class="inp" id="nm-end" type="time" value="20:30" onchange="onMeetTime('end')"></div>
    </div>
    <div id="nm-poll-wrap" hidden style="margin-top:11px">
      <div class="field">
        <div class="poll-head"><label>投票选项</label><button type="button" class="btn--link" onclick="addPollOption()">＋ 添加时间段</button></div>
        <div id="nm-poll-options"></div>
      </div>
      <div class="field" style="margin-top:10px"><label>投票持续</label>
        <div class="nm-dur">
          <div class="field"><label for="nm-poll-days">天</label><input class="inp" id="nm-poll-days" type="number" inputmode="numeric" min="0" max="30" value="1"></div>
          <div class="field"><label for="nm-poll-hours">小时</label><input class="inp" id="nm-poll-hours" type="number" inputmode="numeric" min="0" max="23" value="0"></div>
          <div class="field"><label for="nm-poll-minutes">分钟</label><input class="inp" id="nm-poll-minutes" type="number" inputmode="numeric" min="0" max="59" value="0"></div>
        </div>
      </div>
      <div class="hintline">成员可多选时间段。持续时间结束或所有参与人都已投票时，取票数最多的时间。同票时选较早的时间。</div>
    </div>
    <div class="frow" style="margin-top:11px">
      <div class="field"><label for="nm-host">主持人</label><select class="inp" id="nm-host">${peopleOptions(defHost, true, '', SCOPE === 'station' ? '' : SCOPE)}</select></div>
      <div class="field"><label for="nm-rec">记录人</label><select class="inp" id="nm-rec">${peopleOptions(defRec, true, '', SCOPE === 'station' ? '' : SCOPE)}</select></div>
    </div>
    <div class="field" style="margin-top:11px" id="nm-att-wrap"><label>应到人员（取消勾选即为本次不参加）</label>
      <div class="checkline boxed">
        ${checkGroups(allPeople, function (p) {
          return '<label><input type="checkbox" class="nm-att" value="' + p.id + '" checked> ' + esc(p.name) + pTags(p.id) + '</label>';
        })}
      </div>
    </div>
    <div class="field" style="margin-top:11px" id="nm-proj-wrap" hidden>
      <div class="poll-head">
        <label>任务</label>
        <button type="button" class="btn--link" onclick="addProj()">＋ 添加任务</button>
      </div>
      <div id="nm-proj"></div>
    </div>
  `, '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="createMeeting()">创建活动</button>');
  renderPollOptions();
  renderProj();
  onTypeChange();
}

function projTaken(p) { return (p.assigned || []).length + (p.signups || []).length; }
function shootMembers(m) {
  var ids = [];
  (m.projects || []).forEach(function (p) {
    ((p.assigned || []).concat(p.signups || [])).forEach(function (id) {
      if (ids.indexOf(id) < 0) ids.push(id);
    });
  });
  return ids;
}
function syncExpected(m) {
  if (m.type !== '拍摄任务') return;
  var chief = chiefIds();
  m.expected = shootMembers(m).filter(function (id) { return chief.indexOf(id) < 0; });
}
function spanMs(d, st, en) {
  var a = Date.parse(d + 'T' + (st || '00:00') + ':00');
  if (isNaN(a)) return null;
  var b = Date.parse(d + 'T' + (en || st || '00:00') + ':00');
  if (isNaN(b) || b <= a) b = a + 3600000;
  return [a, b];
}
function overlapRatio(a, b) {
  if (!a || !b) return 1;
  var lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
  if (hi <= lo) return 0;
  return (hi - lo) / Math.min(a[1] - a[0], b[1] - b[0]);
}
// 拍摄活动的时间：最早项目的开始 → 最晚项目的结束
function syncMeetSpan(m) {
  if (!m || m.type !== '拍摄任务') return;
  var ps = (m.projects || []).filter(function (p) { return p.date; });
  if (!ps.length) return;
  var sorted = ps.slice().sort(function (a, b) {
    var ka = a.date + ' ' + (a.start || '00:00'), kb = b.date + ' ' + (b.start || '00:00');
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  m.date = sorted[0].date;
  m.start = sorted[0].start || m.start || '';
  var last = sorted.slice().sort(function (a, b) {
    var ka = a.date + ' ' + (a.end || '00:00'), kb = b.date + ' ' + (b.end || '00:00');
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  }).pop();
  m.end = last.end || m.end || '';
  m.endDate = (last.date && last.date !== m.date) ? last.date : '';
}

function createMeeting() {
  var title = val('nm-title');
  if (!title) { toast('先填活动题目'); return; }
  var type = val('nm-type');
  var chief = chiefIds();
  var timeMode = type === '拍摄任务' ? 'manual' : TIME_MODE;
  var m = {
    id: uid('m'), code: 'M' + dateStamp().slice(2) + String((DB.meetings || []).length + 1).padStart(2, '0'),
    title: title, type: type, date: val('nm-date'), start: val('nm-start'), end: val('nm-end'),
    place: '', host: val('nm-host'), recorder: val('nm-rec'), dept: SCOPE,
    expected: [], attendance: {}, agenda: [], decisions: [], timeMode: timeMode,
    archived: false, archiveLog: [], createdAt: nowStamp(), updatedAt: nowStamp()
  };
  if (type === '拍摄任务') {
    var ps = readProj().filter(function (p) { return p.name; });
    if (!ps.length) { toast('至少填一个项目的任务名称'); return; }
    var tooMany = ps.filter(function (p) { return p.people.length > p.need; });
    if (tooMany.length) { toast('「' + tooMany[0].name + '」指定的人超过需要人数'); return; }
    var dup = '', seen = {};
    ps.forEach(function (p) {
      p.people.forEach(function (id) { if (seen[id]) dup = dup || pName(id); seen[id] = 1; });
    });
    if (dup) { toast(dup + ' 被指定到两个项目，一个人只能参加一个项目'); return; }
    m.projects = ps.map(function (p, i) {
      return {
        id: 'p' + (i + 1), name: p.name, need: p.need,
        date: p.date || m.date, start: p.start || m.start, end: p.end || m.end,
        place: p.place, assigned: p.people, signups: []
      };
    });
    syncExpected(m);
    syncMeetSpan(m);
  } else if (timeMode === 'poll') {
    var opts = readPollOptions();
    var clean = opts.filter(function (o) { return o.date && o.start; });
    if (clean.length < 2) { toast('时间投票至少要设置两个完整的时间段'); return; }
    var bad = clean.filter(function (o) { return o.end && o.end <= o.start; });
    if (bad.length) { toast('结束时间要晚于开始时间'); return; }
    var nowMin = nowStamp().replace(' ', 'T');
    var past = clean.filter(function (o) { return (o.date + 'T' + o.start) < nowMin; });
    if (past.length) { toast('投票选项不能早于现在'); return; }
    var keys = {}, repeat = '';
    clean.forEach(function (o) {
      var k = o.date + ' ' + o.start + ' ' + (o.end || '');
      if (keys[k]) repeat = repeat || (o.date + ' ' + o.start);
      keys[k] = 1;
    });
    if (repeat) { toast('有两个投票选项的时间完全一样（' + repeat + '）'); return; }
    var durDays = Math.max(0, Math.floor(Number(val('nm-poll-days')) || 0));
    var durHours = Math.max(0, Math.floor(Number(val('nm-poll-hours')) || 0));
    var durMinutes = Math.max(0, Math.floor(Number(val('nm-poll-minutes')) || 0));
    if (durDays > 30 || durHours > 23 || durMinutes > 59) { toast('投票持续时间不超过 30 天，小时 0–23，分钟 0–59'); return; }
    var durTotal = durDays * 1440 + durHours * 60 + durMinutes;
    if (durTotal <= 0) { toast('投票持续时间要大于 0'); return; }
    var deadline = stampPlusMinutes(nowStamp(), durTotal);
    m.schedulePoll = {
      options: clean.map(function (o, i) {
        return { id: 'o' + (i + 1), date: o.date, start: o.start, end: o.end || '' };
      }),
      deadline: deadline,
      duration: { days: durDays, hours: durHours, minutes: durMinutes, totalMinutes: durTotal },
      status: 'open',
      votes: {},
      createdAt: nowStamp(),
      createdBy: curScopeName()
    };
    m.date = clean[0].date;
    m.start = clean[0].start;
    m.end = clean[0].end || '';
    m.place = val('nm-place');
    m.expected = [].slice.call(document.querySelectorAll('.nm-att')).filter(function (c) { return c.checked && chief.indexOf(c.value) < 0; })
      .map(function (c) { return c.value; });
  } else {
    m.place = val('nm-place');
    m.expected = [].slice.call(document.querySelectorAll('.nm-att')).filter(function (c) { return c.checked && chief.indexOf(c.value) < 0; })
      .map(function (c) { return c.value; });
  }
  DB.meetings.push(m);
  logAct('新建活动：' + title + (m.schedulePoll ? '（发起投票）' : ''));
  save('活动已创建');
  closeModal();
  go('/meet/' + m.id);
}

/* 签到材料 */
function signPayload(m) {
  return location.origin + '/sign.html?c=' + encodeURIComponent(m.code);
}

/* =========================================================
   7. 单场活动（签到 / 纪要）
   ========================================================= */
var meetTab = 'sign';
function setMeetTab(t) { meetTab = t; render(); }

function viewMeeting(id) {
  var m = meeting(id);
  if (!m) return '<div class="empty"><b>找不到这场活动</b>可能已被删除。<br><a href="#/meetings">返回活动列表</a></div>';
  if (!canEditMeeting(m)) return viewMeetingRO(m);
  var st = meetStats(m);
  var tabs = [['sign', '签到与二维码'], ['min', '活动相关信息']];
  if (m.schedulePoll) tabs.splice(1, 0, ['poll', '时间投票']);
  if (m.type === '拍摄任务') tabs.push(['proj', '项目与报名']);
  if (!tabs.some(function (t) { return t[0] === meetTab; })) meetTab = tabs[0][0];
  var pollOpen = m.schedulePoll && m.schedulePoll.status === 'open';
  var pollDur = pollDurationText(m.schedulePoll);
  var timeText = pollTimePending(m) ? '—' : esc(m.date) + ' ' + dayCN(m.date) + ' ' + esc(m.start) + '–' + esc(m.end);
  return `
  <div class="crumb"><a href="#/meetings">返回</a></div>
  <div class="ph ph--stack">
    <div>
      <h1 class="meet-title">${esc(m.title)}</h1>
      <div class="sub">${pollOpen ? '时间投票中' + (pollDur ? ' · 持续 ' + esc(pollDur) : '') + ' · ' : ''}${timeText} · ${esc(m.place || (m.type === '拍摄任务' ? '各项目地点见下' : ''))} · 主持 ${pWho(m.host)} · 记录 ${pWho(m.recorder)}</div>
    </div>
    <div class="ph-acts">
      <button class="btn" onclick="printSignSheet('${m.id}')">打印签到表</button>
      <button class="btn btn--primary" onclick="printMinutes('${m.id}')">生成纪要报告</button>
      <button class="btn btn--ghost" onclick="toggleArchive('${m.id}')">${m.archived ? '取消归档' : '归档'}</button>
      ${m.archived ? '' : '<button class="btn btn--danger btn--sm" onclick="delMeeting(\'' + m.id + '\')">删除</button>'}
    </div>
  </div>
  <div class="tabs">${tabs.map(function (t) {
    return '<button class="' + (meetTab === t[0] ? 'on' : '') + '" onclick="setMeetTab(\'' + t[0] + '\')">' + t[1] + '</button>';
  }).join('')}</div>
  ${meetTab === 'min' ? minutesPanel(m, st) : meetTab === 'proj' ? projectPanel(m) : meetTab === 'poll' ? pollPanel(m) : signPanel(m, st)}`;
}

function viewMeetingRO(m) {
  var st = meetStats(m);
  var owner = (m.dept === 'station') ? '全台' : deptName(m.dept);
  var planned = (m.projects || []).length ? (m.projects || []).map(function (p, i) {
    var taken = projTaken(p), left = Math.max(0, p.need - taken);
    var names = (p.assigned || []).concat(p.signups || []).map(function (id) { return pWho(id); }).join('、') || '还没人';
    return '<div class="projcard ' + projTone(i) + '"><div class="proj-h"><b>' + esc(p.name) + '</b>' +
      chip(left ? '' : 'ok', '已报 ' + taken + '/' + p.need + (left ? '　还剩 ' + left : '　已满')) + '</div>' +
      '<div class="hintline">' + esc(p.date || m.date) + ' ' + esc(dayCN(p.date || m.date)) + ' ' + esc((p.start || '') + '–' + (p.end || '')) +
      (p.place ? '　' + esc(p.place) : '') + '</div>' +
      '<div class="tags" style="margin-top:8px"><span class="chip">' + names + '</span></div></div>';
  }).join('') : '';
  var roPollOpen = m.schedulePoll && m.schedulePoll.status === 'open';
  var roPollDur = pollDurationText(m.schedulePoll);
  var roTimeText = pollTimePending(m) ? '—' : esc(m.date) + ' ' + dayCN(m.date) + ' ' + esc(m.start) + '–' + esc(m.end);
  return `
  <div class="crumb"><a href="#/meetings">返回</a></div>
  <div class="ph">
    <div><h1 class="meet-title">${esc(m.title)}</h1>
      <div class="sub">${roPollOpen ? '时间投票中' + (roPollDur ? ' · 持续 ' + esc(roPollDur) : '') + ' · ' : ''}${roTimeText} · ${esc(m.place || (m.type === '拍摄任务' ? '各项目地点见下' : ''))} · 主持 ${pWho(m.host)}</div></div>
    <div class="ph-acts"><button class="btn" onclick="printSignSheet('${m.id}')">打印签到表</button></div>
  </div>
  <div class="note">这是${esc(owner)}发布的活动，${esc(curScopeName())}这边只能看、不能改；要报名到成员端。</div>
  ${m.schedulePoll ? pollPanel(m) : ''}
  <div class="stats">
    <div class="stat"><div class="k">应到</div><div class="v">${st.total}<small>人</small></div></div>
    <div class="stat"><div class="k">已到</div><div class="v">${st.present}<small>人</small></div></div>
  </div>
  ${planned ? '<div class="sec-title"><h2>项目与报名</h2><span>' + (m.projects || []).length + ' 个项目</span></div>' +
    '<div class="panel"><div class="panel-b">' + planned + '</div></div>' : ''}
  <div class="roster-sec">
  <div class="sec-title"><h2>应到名单</h2><span>${st.present}/${st.total} 已到</span></div>
  <div class="panel roster-panel"><div class="panel-b roster-body">
    <div class="tags roster-tags">${(m.expected || []).map(function (id) {
      var att = m.attendance && m.attendance[id];
      var lv = (m.leaves || {})[id];
      var state = att === 'present' || att === 'late' ? ' · 已到' : att === 'leave' ? ' · 请假' : '';
      var why = att === 'leave' && lv && lv.reason ? '（' + esc(lv.reason) + '）' : '';
      return '<span class="chip">' + pName(id) + pTags(id) + state + why + '</span>';
    }).join('') || '<span class="hintline">没有应到名单</span>'}</div>
  </div></div></div>`;
}

function projectPanel(m) {
  var lock = !!m.archived;
  var projects = m.projects || [];
  var freePeople = peopleInDept(m.dept || 'wenti').filter(function (p) {
    return shootMembers(m).indexOf(p.id) < 0;
  });
  var cards = projects.map(function (p, i) {
    var taken = projTaken(p), left = Math.max(0, p.need - taken);
    var whoChips = (p.assigned || []).concat(p.signups || []).map(function (id) {
      var tag = (p.assigned || []).indexOf(id) >= 0 ? '指定' : '报名';
      return '<span class="chip">' + pName(id) + pTags(id) + ' · ' + tag +
        (lock ? '' : ' <button class="btn--link" style="padding:0 2px" onclick="projRemove(\'' + m.id + '\',\'' + p.id + '\',\'' + id + '\')">×</button>') +
        '</span>';
    }).join(' ') || '<span class="muted">还没人</span>';
    var addBox = (lock || !left) ? '' : '<div class="codebar proj-add-row" style="margin-top:10px">' +
      '<select class="inp" id="sel-' + p.id + '">' +
      (freePeople.length ? listOptions(freePeople, '') : '<option value="">没有可指定的人</option>') +
      '</select><button class="btn btn--sm" onclick="projAdd(\'' + m.id + '\',\'' + p.id + '\')">加为指定</button></div>';
    return '<div class="projcard ' + projTone(i) + '">' +
      '<div class="proj-h"><b>项目 ' + (i + 1) + '　' + esc(p.name) + '</b>' +
      '<div class="proj-h-acts">' +
      chip(left ? '' : 'ok', '已报 ' + taken + '/' + p.need + (left ? '　还剩 ' + left : '　已满')) +
      (lock ? '' : '<button class="btn--link" onclick="openEditProj(\'' + m.id + '\',\'' + p.id + '\')">编辑</button>') +
      '</div></div>' +
      '<div class="hintline">' + esc(p.date || m.date) + ' ' + esc(dayCN(p.date || m.date)) + ' ' + esc((p.start || '') + '–' + (p.end || '')) +
      (p.place ? '　' + esc(p.place) : '') + '</div>' +
      '<div class="tags" style="margin-top:8px">' + whoChips + '</div>' + addBox +
      '</div>';
  }).join('');
  var addBtn = lock ? '' : '<div style="margin-top:4px"><button class="btn btn--sm" onclick="openAddProj(\'' + m.id + '\')">＋ 添加项目</button></div>';
  return `
  <div class="note">${lock ? '已归档 · 不能改名单' : '指定的人占名额，剩下的名额由成员自己报名'}</div>
  <div class="panel"><div class="panel-b">${cards || '<div class="hintline">这个活动没有项目</div>'}${addBtn}</div></div>`;
}

function pVoteIds(v) {
  if (!v) return [];
  var raw = Array.isArray(v.optionIds) ? v.optionIds : (v.optionId ? [v.optionId] : []);
  var seen = {}, out = [];
  raw.forEach(function (id) {
    id = String(id || '');
    if (id && !seen[id]) { seen[id] = 1; out.push(id); }
  });
  return out;
}

function pHasVote(v) {
  return pVoteIds(v).length > 0 || !!(v && String(v.otherTime || '').trim());
}

function pollDurationText(p) {
  var d = p && p.duration;
  if (!d) return '';
  var parts = [];
  if (+d.days) parts.push(+d.days + ' 天');
  if (+d.hours) parts.push(+d.hours + ' 小时');
  if (+d.minutes) parts.push(+d.minutes + ' 分钟');
  return parts.join(' ');
}

function pollTimePending(m) {
  var p = m && m.schedulePoll;
  return !!(p && !p.result && !p.resultOptionId && !p.manualAdjustedAt);
}

function pollPanel(m) {
  var p = m.schedulePoll;
  if (!p) return '<div class="empty"><b>这个活动没有时间投票</b></div>';
  var voters = (m.expected || []).filter(function (id) { return (m.attendance || {})[id] !== 'leave'; });
  var tally = {};
  (p.options || []).forEach(function (o) { tally[o.id] = 0; });
  Object.keys(p.votes || {}).forEach(function (id) {
    pVoteIds(p.votes[id]).forEach(function (optionId) {
      if (tally[optionId] !== undefined) tally[optionId] += 1;
    });
  });
  var voted = voters.filter(function (id) { return pHasVote((p.votes || {})[id]); }).length;
  var notVoted = voters.filter(function (id) { return !pHasVote((p.votes || {})[id]); });
  var maxVotes = 1;
  (p.options || []).forEach(function (o) { maxVotes = Math.max(maxVotes, tally[o.id] || 0); });
  var open = p.status === 'open';
  var manualAdjusted = !!p.manualAdjustedAt;
  var reason = open ? '投票进行中' :
    p.result ? (p.closeReason === 'all' ? '应到人员全部投完，已自动确认' : '持续时间结束，已自动确认') :
    (p.closeReason === 'all' ? '应到人员全部投完，等待管理员确认时间' : '持续时间结束，等待管理员确认时间');
  var durText = pollDurationText(p);
  var finalText = p.result ? (p.result.date + ' ' + dayCN(p.result.date) + ' ' + (p.result.start || '') + '–' + (p.result.end || '')) : '';
  var options = (p.options || []).map(function (o) {
    var n = tally[o.id] || 0;
    var isWin = p.resultOptionId === o.id;
    var who = voters.filter(function (id) { return pVoteIds((p.votes || {})[id]).indexOf(o.id) >= 0; })
      .map(function (id) { return pName(id); }).join('、') || '还没人投';
    return '<div class="poll-row' + (isWin ? ' poll-row--win' : '') + '">' +
      '<div class="poll-row-h"><b>' + esc(o.date) + ' ' + esc(dayCN(o.date)) + ' ' + esc(o.start) + '–' + esc(o.end) + '</b>' +
      '<span class="chip' + (isWin ? ' chip--ok' : '') + '">' + (isWin ? '最终时间 · ' : '') + n + ' 票</span></div>' +
      '<div class="poll-bar"><i style="width:' + Math.round(n / maxVotes * 100) + '%"></i></div>' +
      '<div class="poll-names">' + who + '</div></div>';
  }).join('');
  var otherVotes = voters.map(function (id) {
    var v = (p.votes || {})[id];
    var t = v && String(v.otherTime || '').trim();
    return t ? '<b>' + esc(pName(id)) + '</b> ' + esc(t) : '';
  }).filter(Boolean);
  var otherHtml = otherVotes.length
    ? '<div class="poll-row"><div class="poll-row-h"><b>其他期望时间</b><span class="chip">' + otherVotes.length + ' 人</span></div>' +
      '<div class="poll-names">' + otherVotes.join('；') + '</div></div>'
    : '';
  var waiting = !open && !p.result;
  var waitHtml = waiting ? '<div class="panel"><div class="panel-h"><h3>等待确认时间</h3><span class="hint">' +
    (otherVotes.length ? '「其他」' + otherVotes.length + ' 人' : '没有具体时间段得票') +
    '</span></div><div class="panel-b"><div class="hintline">' +
    (otherVotes.length ? '「其他」是自由填写，无法自动折算成时间。' : '没有具体时间段获得票数。') +
    '请到「活动相关信息」里手动填写最终时间。</div></div></div>' : '';
  var comments = voters.map(function (id) {
    var v = (p.votes || {})[id];
    if (!v || !v.comment) return '';
    return '<div class="poll-comment"><b>' + pName(id) + '</b><div>' + esc(v.comment).replace(/\n/g, '<br>') + '</div></div>';
  }).filter(Boolean).join('');
  return `
  <div class="note${open ? '' : ' warn'}">${open ? '投票进行中' + (durText ? ' · 持续 ' + esc(durText) : '') : '投票已结束 · ' + esc(reason)}</div>
  ${waitHtml}
  ${p.result ? '<div class="panel"><div class="panel-h"><h3>' + (manualAdjusted ? '当前活动时间' : '已确认时间') + '</h3><span class="hint">' + (manualAdjusted ? '投票结束后由管理员手动调整' : '按票数最多；票数相同取较早') + '</span></div><div class="panel-b"><b style="font-size:18px">' + esc(finalText) + '</b></div></div>' : ''}
  <div class="panel">
    <div class="panel-h"><h3>选项票数</h3><span class="hint">可多选 · 已投 ${voted}/${voters.length} 人</span></div>
    <div class="panel-b">${options || '<div class="hintline">没有投票选项</div>'}${otherHtml}</div>
  </div>
  <div class="cols2">
    <div class="panel"><div class="panel-h"><h3>还没投</h3><span class="hint">${notVoted.length} 人</span></div><div class="panel-b">
      ${notVoted.length ? notVoted.map(function (id) { return '<span class="chip">' + pName(id) + pTags(id) + '</span>'; }).join(' ') : '<div class="hintline">— 全部投完</div>'}
    </div></div>
    <div class="panel"><div class="panel-h"><h3>其他想说的</h3><span class="hint">${voters.filter(function (id) { return (p.votes || {})[id] && p.votes[id].comment; }).length} 条</span></div><div class="panel-b">
      ${comments || '<div class="hintline">— 还没有留言</div>'}
    </div></div>
  </div>`;
}

function openAddProj(mid) {
  var m = meeting(mid);
  if (!m || m.archived) return;
  var free = peopleInDept(m.dept || 'wenti').filter(function (p) {
    return shootMembers(m).indexOf(p.id) < 0;
  });
  var ppl = free.length ? free.map(function (p) {
    return '<label><input type="checkbox" class="ap-p" value="' + p.id + '"> ' +
      esc(p.name) + '（' + esc(p.role || '干事') + '）</label>';
  }).join('') : '<div class="hintline">这个活动的人都排满了，新项目只能留给成员自己报名</div>';
  var body = `
    <div class="field"><label for="ap-name">任务名称</label>
      <input class="inp" id="ap-name" placeholder="如：主机位拍摄"></div>
    <div class="frow" style="margin-top:9px">
      <div class="field"><label for="ap-need">需要人数</label>
        <input class="inp" id="ap-need" type="number" min="1" max="30" value="2"></div>
    </div>
    <div class="frow--3" style="margin-top:9px">
      <div class="field"><label for="ap-date">日期</label>
        <input class="inp" id="ap-date" type="date" value="${esc(m.date || '')}"></div>
      <div class="field"><label for="ap-start">开始</label>
        <input class="inp" id="ap-start" type="time" value="${esc(m.start || '')}"></div>
      <div class="field"><label for="ap-end">结束</label>
        <input class="inp" id="ap-end" type="time" value="${esc(m.end || '')}"></div>
    </div>
    <div class="field" style="margin-top:9px"><label for="ap-place">项目地点</label>
      <input class="inp" id="ap-place" placeholder="如：田径场"></div>
    <div class="field" style="margin-top:9px"><label>指定人员</label>
      <div class="checkline boxed">${ppl}</div></div>`;
  modal('追加项目', body,
    '<button class="btn" onclick="closeModal()">取消</button>' +
    '<button class="btn btn--primary" onclick="saveNewProj(\'' + m.id + '\')">添加</button>');
}

function saveNewProj(mid) {
  var m = meeting(mid);
  if (!m || m.archived) return;
  var name = val('ap-name');
  if (!name) { toast('先填任务名称'); return; }
  var need = parseInt(val('ap-need'), 10);
  if (!(need >= 1 && need <= 30)) { toast('需要人数填 1–30'); return; }
  var ppl = [].slice.call(document.querySelectorAll('.ap-p')).filter(function (c) { return c.checked; })
    .map(function (c) { return c.value; });
  if (ppl.length > need) { toast('指定了 ' + ppl.length + ' 人，超过需要人数'); return; }
  var busy = shootMembers(m);
  var dup = ppl.filter(function (id) { return busy.indexOf(id) >= 0; })[0];
  if (dup) { toast(pName(dup) + ' 已经在这个活动的某个项目里'); return; }

  var maxN = 0;
  (m.projects || []).forEach(function (p) {
    var n = parseInt(String(p.id || '').replace(/^p/, ''), 10);
    if (n > maxN) maxN = n;
  });
  m.projects = m.projects || [];
  m.projects.push({
    id: 'p' + (maxN + 1),
    name: name,
    need: need,
    date: val('ap-date') || m.date,
    start: val('ap-start') || m.start,
    end: val('ap-end') || m.end,
    place: val('ap-place'),
    assigned: ppl,
    signups: []
  });
  syncExpected(m);
  syncMeetSpan(m);
  m.updatedAt = nowStamp();
  logAct('追加项目：' + m.title + ' · ' + name);
  save();
  closeModal();
  render();
  toast('已添加项目');
}

function openEditProj(mid, pid) {
  var m = meeting(mid);
  if (!m || m.archived) return;
  var p = (m.projects || []).filter(function (x) { return x.id === pid; })[0];
  if (!p) return;
  var taken = projTaken(p);
  var body = `
    <div class="field"><label for="ep-name">任务名称</label>
      <input class="inp" id="ep-name" value="${esc(p.name)}"></div>
    <div class="frow" style="margin-top:9px">
      <div class="field"><label for="ep-need">需要人数</label>
        <input class="inp" id="ep-need" type="number" min="${taken || 1}" max="30" value="${p.need}"></div>
    </div>
    <div class="frow--3" style="margin-top:9px">
      <div class="field"><label for="ep-date">日期</label>
        <input class="inp" id="ep-date" type="date" value="${esc(p.date || m.date || '')}"></div>
      <div class="field"><label for="ep-start">开始</label>
        <input class="inp" id="ep-start" type="time" value="${esc(p.start || m.start || '')}"></div>
      <div class="field"><label for="ep-end">结束</label>
        <input class="inp" id="ep-end" type="time" value="${esc(p.end || m.end || '')}"></div>
    </div>
    <div class="field" style="margin-top:9px"><label for="ep-place">项目地点</label>
      <input class="inp" id="ep-place" placeholder="如：田径场" value="${esc(p.place || '')}"></div>
    <div class="hintline" style="margin-top:8px">已经在这个项目里的 ${taken} 人不受影响。</div>`;
  modal('编辑项目', body,
    '<button class="btn" onclick="closeModal()">取消</button>' +
    '<button class="btn btn--primary" onclick="saveEditProj(\'' + m.id + '\',\'' + p.id + '\')">保存</button>');
}

function mergeLatestSignups(mid, pid, p, next) {
  if (!CLOUD) { next(); return; }
  fetch('/api/state', { headers: adminHeaders(), cache: 'no-store' }).then(function (r) {
    return r.ok ? r.json() : null;
  }).then(function (j) {
    var sm = ((j && j.state && j.state.meetings) || []).filter(function (x) { return x.id === mid; })[0];
    var sp = sm && (sm.projects || []).filter(function (x) { return x.id === pid; })[0];
    if (sp) {
      var have = (p.assigned || []).concat(p.signups || []);
      var gone = p.removedSignups || [];
      (sp.signups || []).forEach(function (id) {
        if (have.indexOf(id) < 0 && gone.indexOf(id) < 0) { p.signups = p.signups || []; p.signups.push(id); }
      });
    }
  }).catch(function () { }).then(next);
}
function saveEditProj(mid, pid) {
  var m = meeting(mid);
  if (!m || m.archived) return;
  var p = (m.projects || []).filter(function (x) { return x.id === pid; })[0];
  if (!p) return;
  var name = val('ep-name');
  if (!name) { toast('任务名称不能空着'); return; }
  var need = parseInt(val('ep-need'), 10);
  if (!(need >= 1 && need <= 30)) { toast('需要人数填 1–30'); return; }
  var taken = projTaken(p);
  if (need < taken) { toast('已经报了 ' + taken + ' 人，人数不能少于这个数'); return; }
  var d = val('ep-date'), st = val('ep-start'), en = val('ep-end');
  if (d && st && en && en <= st) { toast('结束时间要晚于开始时间'); return; }
  var oldSpan = spanMs(p.date || m.date, p.start || m.start, p.end || m.end);
  var newSpan = spanMs(d || m.date, st || m.start, en || m.end);
  var apply = function () {
    p.name = name;
    p.need = need;
    p.date = d || m.date;
    p.start = st || m.start;
    p.end = en || m.end;
    p.place = val('ep-place');
    var cleared = false;
    if ((p.signups || []).length && overlapRatio(oldSpan, newSpan) < 0.5) {
      p.removedSignups = p.removedSignups || [];
      p.signups.forEach(function (id) { if (p.removedSignups.indexOf(id) < 0) p.removedSignups.push(id); });
      p.signups = [];
      cleared = true;
    }
    syncExpected(m);
    syncMeetSpan(m);
    m.updatedAt = nowStamp();
    logAct('编辑项目：' + m.title + ' · ' + name);
    save();
    closeModal();
    render();
    toast(cleared ? '项目时间改动较大，原报名已清空' : '项目已更新');
  };
  showBusySpin();
  mergeLatestSignups(mid, pid, p, function () {
    hideBusySpin();
    apply();
  });
}

function projRemove(mid, pid, id) {
  var m = meeting(mid);
  if (!m || m.archived) return;
  (m.projects || []).forEach(function (p) {
    if (p.id !== pid) return;
    var i = (p.assigned || []).indexOf(id);
    if (i >= 0) p.assigned.splice(i, 1);
    var j = (p.signups || []).indexOf(id);
    if (j >= 0) {
      p.signups.splice(j, 1);
      p.removedSignups = p.removedSignups || [];
      if (p.removedSignups.indexOf(id) < 0) p.removedSignups.push(id);
    }
  });
  syncExpected(m);
  syncMeetSpan(m);
  m.updatedAt = nowStamp();
  logAct('调整项目名单：' + m.title);
  save(); render();
}

function projAdd(mid, pid) {
  var m = meeting(mid);
  if (!m || m.archived) return;
  var sel = document.getElementById('sel-' + pid);
  var id = sel ? sel.value : '';
  if (!id) { toast('没有可指定的人'); return; }
  var p = (m.projects || []).filter(function (x) { return x.id === pid; })[0];
  if (!p) return;
  if (projTaken(p) >= p.need) { toast('这个项目名额已满'); return; }
  if (shootMembers(m).indexOf(id) >= 0) { toast(pName(id) + ' 已经在这个活动的某个项目里'); return; }
  p.assigned = p.assigned || [];
  p.assigned.push(id);
  syncExpected(m);
  m.updatedAt = nowStamp();
  logAct('调整项目名单：' + m.title);
  save(); render();
}

function signPanel(m, st) {
  var payload = signPayload(m);
  var lock = !!m.archived;
  var ended = meetEnded(m);
  var narrowMode = narrow();
  function attRow(pid) {
    var cur = (m.attendance || {})[pid] || 'absent';
    var at = (m.signAt || {})[pid] || '';
    var lv = (m.leaves || {})[pid];
    var reason = cur === 'leave' && lv && lv.reason ? lv.reason : '';
    var opts = [['present', '已到'], ['late', '迟到'], ['leave', '请假'], ['absent', '未到']];
    var curLabel = cur === 'present' ? '已到' : cur === 'late' ? '迟到' : cur === 'leave' ? '请假' : '未到';
    var segs = lock ? chip(cur === 'present' || cur === 'late' ? 'ok' : '', curLabel)
      : '<div class="seg">' + opts.map(function (o) {
        return '<button class="' + (cur === o[0] ? 'on' : '') + '" onclick="setAtt(\'' + m.id + '\',\'' + pid + '\',\'' + o[0] + '\')">' + o[1] + '</button>';
      }).join('') + '</div>';
    var signCell = esc(at) + (reason ? (at ? '<br>' : '') + '请假理由：' + esc(reason) : '');
    if (narrowMode) {
      return '<div class="mcard"><div class="mcard-t mcard-t--center"><b>' + esc(person(pid).name) + pTags(pid) + '</b>' + segs + '</div>' +
        '<div class="mcard-m">' + esc(person(pid).group || '') + (at ? '　' + esc(at) : '') +
        (reason ? '　请假理由：' + esc(reason) : '') + '</div></div>';
    }
    return '<tr><td class="att-name">' + who(pid) + '</td><td class="muted">' + esc(person(pid).group || '') + '</td>' +
      '<td>' + segs + '</td><td class="muted">' + signCell + '</td></tr>';
  }

  var groups = [];
  if (m.type === '拍摄任务' && (m.projects || []).length) {
    var expected = m.expected || [];
    var seen = {};
    (m.projects || []).forEach(function (p, i) {
      var ids = [];
      expected.forEach(function (pid) {
        if (seen[pid]) return;
        if (((p.assigned || []).concat(p.signups || [])).indexOf(pid) >= 0) {
          ids.push(pid);
          seen[pid] = 1;
        }
      });
      if (!ids.length) return;
      var meta = (p.place ? p.place + '　' : '') + ids.length + ' 人';
      groups.push({ title: '项目 ' + (i + 1) + ' · ' + (p.name || '未命名项目'), meta: meta, rows: ids.map(attRow).join('') });
    });
    var rest = expected.filter(function (pid) { return !seen[pid]; });
    if (rest.length) groups.push({ title: '未分项目', meta: rest.length + ' 人', rows: rest.map(attRow).join('') });
  } else {
    groups.push({ title: '', meta: '', rows: (m.expected || []).map(attRow).join('') });
  }
  var rows = groups.map(function (g) {
    if (!g.title) return g.rows;
    return narrowMode
      ? '<div class="att-group-h"><b>' + esc(g.title) + '</b><span>' + esc(g.meta) + '</span></div>' + g.rows
      : '<tr class="att-group"><td colspan="4"><div class="att-group-h"><b>' + esc(g.title) + '</b><span>' + esc(g.meta) + '</span></div></td></tr>' + g.rows;
  }).join('');

  var leaveList = (m.expected || []).map(function (pid) {
    var lv = (m.leaves || {})[pid];
    return lv && lv.reason ? { id: pid, reason: lv.reason, at: lv.at || '' } : null;
  }).filter(Boolean).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  var leaveBlock = leaveList.length ? `
  <div class="sec-title"><h2>请假申请</h2><span>${leaveList.length} 条</span></div>
  <div class="panel"><div class="panel-b tight" style="padding:0">
    <div class="tbl-wrap"><table class="tbl">
    <colgroup><col style="width:18%"><col style="width:36%"><col style="width:46%"></colgroup>
    <thead><tr><th>姓名</th><th>提交时间</th><th>请假理由</th></tr></thead>
    <tbody>${leaveList.map(function (x) {
      return '<tr><td>' + esc(person(x.id).name) + '</td><td class="num muted" style="white-space:nowrap">' + esc(x.at) + '</td><td>' + esc(x.reason) + '</td></tr>';
    }).join('')}</tbody></table></div>
  </div></div>` : '';

  return `
  <div class="qr-box">
    <div class="qr-code" id="qrCode">${ended ? '<div class="qr-off"><b>签到已结束</b></div>' : QR.toSVG(payload)}</div>
    <div class="qr-side">
      <div class="codebar">
        ${ended ? '<span class="chip chip--bad">签到码已失效</span>' : '<button class="btn btn--sm" onclick="openQR(\'' + m.id + '\')">全屏二维码</button>'}
      </div>
      <div class="stats" style="margin-top:14px">
        <div class="stat"><div class="k">应到</div><div class="v">${st.total}<small>人</small></div></div>
        <div class="stat"><div class="k">已到</div><div class="v">${st.present}<small>人</small></div></div>
        <div class="stat"><div class="k">请假</div><div class="v">${st.leave}<small>人</small></div></div>
        <div class="stat"><div class="k">签到率</div><div class="v">${st.rate === null ? '—' : st.rate + '<small>%</small>'}</div></div>
      </div>

    </div>
  </div>
  ${leaveBlock}

  <div class="sec-title"><h2>到场名单</h2><span>${st.present} / ${st.total} 已到</span></div>
  <div class="panel"><div class="panel-b ${narrowMode ? '' : 'tight'}" style="padding:0">
    ${narrowMode ? (rows || '<div class="hintline" style="padding:12px">这场活动没有应到人员</div>')
      : `<div class="tbl-wrap"><table class="tbl">
    <colgroup><col style="width:30%"><col style="width:16%"><col style="width:24%"><col style="width:30%"></colgroup>
    <thead><tr><th>姓名</th><th>年级／组别</th><th>签到状态</th><th>签到时间</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4" class="empty"><b>这场活动没有应到人员</b>在纪要页补上名单</td></tr>'}</tbody>
  </table></div>`}
  </div></div>`;
}

function setAtt(mid, pid, st) {
  var m = meeting(mid);
  if (!m) return;
  if (m.archived) { toast('已归档，取消归档后才能改'); return; }
  if (st === 'leave') { askAdminLeave(mid, pid); return; }
  m.attendance = m.attendance || {};
  m.signAt = m.signAt || {};
  if (st === 'absent') { delete m.attendance[pid]; delete m.signAt[pid]; }
  else {
    m.attendance[pid] = st;
    if (!m.signAt[pid]) m.signAt[pid] = nowStamp().slice(11);
  }
  if (m.leaves && m.leaves[pid]) delete m.leaves[pid];
  m.updatedAt = nowStamp();
  save(); render();
}
function askAdminLeave(mid, pid) {
  var m = meeting(mid);
  var p = person(pid);
  if (!m || !p) return;
  var cur = (m.leaves || {})[pid];
  modal('补记请假 · ' + esc(p.name),
    '<div class="field"><label for="admin-leave-reason">请假理由</label>' +
      '<textarea class="inp" id="admin-leave-reason" maxlength="300" style="width:100%;min-height:84px" placeholder="写清原因，提交后会显示在签到表和请假申请里">' +
      esc((cur && cur.reason) || '') + '</textarea></div>' +
      '<div class="hintline" style="margin-top:8px">管理员补记不受「活动开始 5 分钟」限制，但必须填写理由，并会记入操作日志。</div>',
    '<button class="btn" onclick="closeModal()">取消</button>' +
    '<button class="btn btn--primary" onclick="saveAdminLeave(\'' + m.id + '\',\'' + pid + '\')">确认请假</button>');
}
function saveAdminLeave(mid, pid) {
  var m = meeting(mid);
  var p = person(pid);
  if (!m || !p) return;
  var el = document.getElementById('admin-leave-reason');
  var reason = el ? String(el.value || '').trim() : '';
  if (!reason) { toast('请填写请假理由'); if (el) el.focus(); return; }
  if (reason.length > 300) { toast('理由太长了，收在 300 字以内'); return; }
  var at = nowStamp();
  m.attendance = m.attendance || {};
  m.signAt = m.signAt || {};
  m.leaves = m.leaves || {};
  m.leaveCancels = m.leaveCancels || {};
  delete m.leaveCancels[pid];
  m.leaves[pid] = { reason: reason, at: at, name: p.name, source: 'admin', by: '管理员' };
  m.attendance[pid] = 'leave';
  delete m.signAt[pid];
  m.updatedAt = at;
  logAct('活动补请假：' + m.title + ' · ' + p.name);
  save('已补记请假');
  closeModal();
  render();
}
function copyText(txt, msg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(function () { toast(msg || '已复制'); },
      function () { toast('复制失败，请手动选中'); });
  } else { toast('当前浏览器不支持自动复制'); }
}
function openQR(mid) {
  var m = meeting(mid);
  if (!m) return;
  if (meetEnded(m) || m.archived) { toast('活动已结束，签到码已失效'); return; }
  var mask = document.getElementById('qrMask');
  mask.innerHTML = QR.toSVG(signPayload(m)) + '<button class="qr-x" aria-label="关闭" onclick="closeQR()">✕</button>';
  mask.classList.add('on');
}
function closeQR() {
  var mask = document.getElementById('qrMask');
  mask.classList.remove('on');
  mask.innerHTML = '';
}

/* ---- 纪要 ---- */
function pollTimeLocked(m) {
  var p = m && m.schedulePoll;
  if (!p || p.status === 'closed') return false;
  return true;
}
function minutesPanel(m, st) {
  var lock = !!m.archived;
  var dis = lock ? ' disabled' : '';
  var disTime = (lock || pollTimeLocked(m)) ? ' disabled' : '';
  var items = (m.agenda || []).map(function (a, i) {
    return `<li><div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
      <b style="font-size:14px">${i + 1}. ${esc(a.topic)}</b>
      <span style="white-space:nowrap">
        ${lock ? '' : '<button class="btn--link" onclick="editAgenda(\'' + m.id + '\',\'' + a.id + '\')">编辑</button><button class="btn--link" onclick="delAgenda(\'' + m.id + '\',\'' + a.id + '\')">删除</button>'}</span></div>
      <div class="hintline" style="margin-top:2px">${esc(a.points).replace(/\n/g, '<br>') || '<span class="muted">（还没写要点）</span>'}</div></li>`;
  }).join('');
  var decs = (m.decisions || []).map(function (d, i) {
    return `<li><span class="idx">${pad2(i + 1)}</span><span style="flex:1">${esc(d.text)}</span>
      <span style="white-space:nowrap">${lock ? '' : '<button class="btn--link" onclick="editDecision(\'' + m.id + '\',\'' + d.id + '\')">编辑</button><button class="btn--link" onclick="delDecision(\'' + m.id + '\',\'' + d.id + '\')">删除</button>'}</span></li>`;
  }).join('');
  var pendingTime = pollTimePending(m);
  var shownDate = pendingTime ? '' : esc(m.date);
  var shownStart = pendingTime ? '' : esc(m.start);
  var shownEnd = pendingTime ? '' : esc(m.end);

  return `
  <div class="note">${m.archived ? '已归档 · ' + esc((m.archivedAt || '').slice(0, 16)) + '　已锁定' : '未归档'}</div>
  <div class="panel">
    <div class="panel-h"><h3>活动信息</h3><span class="hint">活动号 ${esc(m.code)}</span></div>
    <div class="panel-b">
      <div class="frow">
        <div class="field"><label for="mi-title">活动题目</label><input class="inp" id="mi-title" value="${esc(m.title)}"${dis}></div>
        <div class="field"><label for="mi-type">类型</label><select class="inp" id="mi-type"${dis}>
          ${['例会', '全台大会', '临时会议', '拍摄任务'].map(function (t) { return '<option' + (m.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('')}
        </select></div>
      </div>
      <div class="nm-base nm-base--4" style="margin-top:11px">
        <div class="field"><label for="mi-date">日期</label><input class="inp" id="mi-date" type="date" value="${shownDate}"${disTime}></div>
        <div class="field"><label for="mi-start">开始</label><input class="inp" id="mi-start" type="time" value="${shownStart}"${disTime}></div>
        <div class="field"><label for="mi-end">结束</label><input class="inp" id="mi-end" type="time" value="${shownEnd}"${disTime}></div>
        <div class="field"><label for="mi-place">地点</label><input class="inp" id="mi-place" value="${esc(m.place)}"${dis}></div>
      </div>
      ${m.schedulePoll ? '<div class="hintline" style="margin-top:6px">' + (pollTimeLocked(m) ? '时间由「时间投票」决定，投票结束后可手动调整。' : '投票已结束，可按实际需要调整时间。') + '</div>' : ''}
      <div class="frow" style="margin-top:11px">
        <div class="field"><label for="mi-host">主持人</label><select class="inp" id="mi-host"${dis}>${peopleOptions(m.host)}</select></div>
        <div class="field"><label for="mi-rec">记录人</label><select class="inp" id="mi-rec"${dis}>${peopleOptions(m.recorder)}</select></div>
      </div>
      ${lock ? '<div class="hintline">已归档，取消归档后可修改</div>' : `<div class="codebar" style="margin-top:12px">
        <button class="btn btn--primary" onclick="saveMeetInfo('${m.id}')">保存活动信息</button>
        <button class="btn btn--ghost" onclick="editExpected('${m.id}')">调整应到名单</button>
      </div>`}
    </div>
  </div>

  <div class="cols2">
    <div>
      <div class="sec-title"><h2>讨论事项</h2><span>${(m.agenda || []).length} 条</span>
        ${lock ? '' : '<button class="btn btn--sm" style="margin-left:auto" onclick="editAgenda(\'' + m.id + '\',\'\')">添加事项</button>'}</div>
      <div class="panel"><div class="panel-b">${items ? '<ul class="list-flat">' + items + '</ul>' :
        '<div class="hintline">—</div>'}</div></div>

      <div class="sec-title"><h2>形成的决定</h2><span>${(m.decisions || []).length} 条</span>
        ${lock ? '' : '<button class="btn btn--sm" style="margin-left:auto" onclick="editDecision(\'' + m.id + '\',\'\')">添加决定</button>'}</div>
      <div class="panel"><div class="panel-b">${decs ? '<ul class="list-flat">' + decs + '</ul>' :
        '<div class="hintline">—</div>'}</div></div>
    </div>
    <div>
      <div class="panel">
        <div class="panel-h"><h3>参会情况</h3><span class="hint">${st.rateText}</span></div>
        <div class="panel-b">
          <dl class="kv">
            <dt>应到</dt><dd>${st.total} 人</dd>
            <dt>实到</dt><dd>${st.present} 人${st.late ? '（迟到 ' + st.late + '）' : ''}</dd>
            <dt>请假</dt><dd>${st.leave} 人</dd>
            <dt>未到</dt><dd>${st.absent} 人</dd>
          </dl>
          <div class="hintline" style="margin-top:10px">${esc(signedInfo(m).map(function (id) { return pName(id); }).join('、') || '暂无签到记录')}</div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-h"><h3>留痕</h3></div>
        <div class="panel-b">
          <dl class="kv">
            <dt>创建</dt><dd>${esc(m.createdAt || '')}</dd>
            <dt>更新</dt><dd>${esc(m.updatedAt || '')}</dd>
            <dt>归档</dt><dd>${m.archived ? '已归档 ' + esc((m.archivedAt || '').slice(0, 16)) : '未归档'}</dd>
            ${(m.archiveLog || []).map(function (x, i) { return '<dt>' + esc(x.type) + ' ' + (i + 1) + '</dt><dd>' + esc(x.at) + '</dd>'; }).join('')}
          </dl>
        </div>
      </div>
    </div>
  </div>`;
}

function toggleArchive(mid) {
  var m = meeting(mid);
  if (!m) return;
  if (!m.archived && meetPhase(m).label !== '已结束') { toast('活动还没结束，结束后才能归档'); return; }
  var t = m.archived ? '取消归档' : '归档';
  m.archived = !m.archived;
  m.archiveLog = m.archiveLog || [];
  m.archiveLog.push({ type: t, at: nowStamp() });
  if (m.archived) m.archivedAt = nowStamp(); else m.unarchivedAt = nowStamp();
  m.updatedAt = nowStamp();
  logAct(t + '：' + m.title);
  save(m.archived ? '已归档，内容已锁定' : '已取消归档，可以继续修改');
  render();
}

function saveMeetInfo(mid) {
  var m = meeting(mid);
  if (m.archived) { toast('已归档，取消归档后才能改'); return; }
  m.title = val('mi-title') || m.title;
  m.type = val('mi-type');
  if (!pollTimeLocked(m)) {
    var poll = m.schedulePoll;
    var nd = val('mi-date') || m.date;
    var ns = val('mi-start');
    var ne = val('mi-end');
    if (poll && (nd !== m.date || ns !== m.start || ne !== m.end)) {
      if (poll.status !== 'closed') {
        poll.status = 'closed';
        poll.closeReason = 'deadline';
        poll.closedAt = nowStamp();
      }
      poll.manualAdjustedAt = new Date().toISOString();
      poll.result = { id: 'manual', date: nd, start: ns, end: ne };
      poll.resultOptionId = '';
    }
    m.date = nd;
    m.start = ns;
    m.end = ne;
  }
  m.place = val('mi-place');
  m.host = val('mi-host');
  m.recorder = val('mi-rec');
  m.updatedAt = nowStamp();
  logAct('更新活动信息：' + m.title);
  save('活动信息已保存');
  render();
}

function editExpected(mid) {
  var m = meeting(mid);
  if (m.archived) { toast('已归档，取消归档后才能改'); return; }
  modal('调整应到名单', `
    <div style="max-height:300px;overflow:auto;border:1px solid var(--line);padding:10px">
      ${checkGroups(peopleInDept(m.dept || 'wenti'), function (p) {
        var on = (m.expected || []).indexOf(p.id) >= 0;
        return '<label><input type="checkbox" class="exp-cb" value="' + p.id + '"' + (on ? ' checked' : '') + '> ' +
          esc(p.name) + pTags(p.id) + '<span class="muted" style="font-size:12px">' + esc(p.group || '') + '</span></label>';
      })}
    </div>`,
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doEditExpected(\'' + mid + '\')">保存名单</button>');
}
function doEditExpected(mid) {
  var m = meeting(mid);
  if (m.archived) { toast('已归档，取消归档后才能改'); return; }
  var chief = chiefIds();
  m.expected = [].slice.call(document.querySelectorAll('.exp-cb')).filter(function (c) { return c.checked && chief.indexOf(c.value) < 0; })
    .map(function (c) { return c.value; });
  m.updatedAt = nowStamp();
  save('应到名单已更新');
  closeModal();
  render();
}

function editAgenda(mid, aid) {
  var m = meeting(mid);
  if (m && m.archived) { toast('已归档，取消归档后才能改'); return; }
  var it = (m.agenda || []).filter(function (a) { return a.id === aid; })[0] || { topic: '', points: '' };
  modal(aid ? '编辑讨论事项' : '添加讨论事项', `
    <div class="field"><label for="ag-topic">事项</label><input class="inp" id="ag-topic" value="${esc(it.topic)}" placeholder="如：上周轮值执行情况"></div>
    <div class="field" style="margin-top:11px"><label for="ag-points">讨论要点</label>
      <textarea class="inp" id="ag-points" placeholder="写了什么、谁提的、争议在哪">${esc(it.points)}</textarea></div>`,
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doAgenda(\'' + mid + '\',\'' + aid + '\')">保存</button>');
}
function doAgenda(mid, aid) {
  var m = meeting(mid), topic = val('ag-topic');
  if (!topic) { toast('事项标题不能空'); return; }
  m.agenda = m.agenda || [];
  if (aid) {
    var it = m.agenda.filter(function (a) { return a.id === aid; })[0];
    it.topic = topic; it.points = val('ag-points');
  } else {
    m.agenda.push({ id: uid('a'), topic: topic, points: val('ag-points') });
  }
  m.updatedAt = nowStamp();
  save('讨论事项已保存');
  closeModal(); render();
}
function delAgenda(mid, aid) {
  var m = meeting(mid);
  m.agenda = (m.agenda || []).filter(function (a) { return a.id !== aid; });
  save(); render();
}
function editDecision(mid, did) {
  var m = meeting(mid);
  if (m && m.archived) { toast('已归档，取消归档后才能改'); return; }
  var d = (m.decisions || []).filter(function (x) { return x.id === did; })[0] || { text: '' };
  modal(did ? '编辑决定' : '添加决定', `
    <div class="field"><label for="dc-text">决定内容</label>
      <textarea class="inp" id="dc-text" placeholder="如：器材室钥匙改为双人共管">${esc(d.text)}</textarea></div>`,
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doDecision(\'' + mid + '\',\'' + did + '\')">保存</button>');
}
function doDecision(mid, did) {
  var m = meeting(mid), txt = val('dc-text');
  if (!txt) { toast('决定内容不能空'); return; }
  m.decisions = m.decisions || [];
  if (did) {
    m.decisions.filter(function (x) { return x.id === did; })[0].text = txt;
  } else {
    m.decisions.push({ id: uid('dc'), text: txt });
  }
  m.updatedAt = nowStamp();
  save('决定已保存');
  closeModal(); render();
}
function delDecision(mid, did) {
  var m = meeting(mid);
  m.decisions = (m.decisions || []).filter(function (x) { return x.id !== did; });
  save(); render();
}

/* =========================================================
   9. 每周轮值表
   ========================================================= */
function weekShell(startISO) {
  var wk = weekAt(startISO);
  return wk || { id: '', dept: 'station', start: startISO, end: addDays(startISO, 6), shifts: [], swaps: [], handovers: [] };
}
function ensureWeek(startISO) {
  var wk = weekAt(startISO);
  if (wk) return wk;
  wk = { id: uid('wk'), dept: 'station', start: startISO, end: addDays(startISO, 6), shifts: [], swaps: [], handovers: [], createdAt: nowStamp() };
  DB.duty = DB.duty || { weeks: [] };
  DB.duty.weeks = DB.duty.weeks || [];
  DB.duty.weeks.push(wk);
  DB.duty.weeks.sort(function (a, b) { return a.start < b.start ? -1 : 1; });
  return wk;
}
function ensureShift(startISO, date) {
  var wk = ensureWeek(startISO);
  var s = wk.shifts.filter(function (x) { return x.date === date; })[0];
  if (!s) {
    s = { id: uid('sh'), postId: (DB.posts[0] || {}).id || '', slot: '全天', date: date, personId: '' };
    wk.shifts.push(s);
    wk.shifts.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  return s;
}

/* 全台共用一张轮值表：一周 7 天，每天全台只排一名干事 */
function weekAt(startISO) {
  return ((DB.duty && DB.duty.weeks) || []).filter(function (w) { return w.start === startISO; })[0] || null;
}
function mergeDutyWeeks() {
  if (!DB.duty || !DB.duty.weeks) return;
  var byStart = {};
  DB.duty.weeks.forEach(function (w) {
    if (!byStart[w.start]) { byStart[w.start] = w; return; }
    var keep = byStart[w.start];
    (w.shifts || []).forEach(function (s) {
      var has = keep.shifts.some(function (x) { return x.date === s.date; });
      if (!has) keep.shifts.push(s);
      else if (!keep.shifts.filter(function (x) { return x.date === s.date; })[0].personId) {
        keep.shifts = keep.shifts.filter(function (x) { return x.date !== s.date; }).concat([s]);
      }
    });
    keep.swaps = (keep.swaps || []).concat(w.swaps || []);
    keep.handovers = (keep.handovers || []).concat(w.handovers || []);
    keep.shifts.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  });
  DB.duty.weeks = Object.keys(byStart).sort().map(function (k) { return byStart[k]; });
}

function dutyResult(wk, s) {
  if (!wk || !s) return '';
  if (s.date > todayISO()) return 'notstarted';
  var dm = s.done;
  if (dm && dm.confirmed) return dm.result === 'miss' ? 'miss' : 'done';
  var hs = (wk.handovers || []).filter(function (h) { return h.shiftId === s.id; });
  if (hs.length) {
    var last = hs[hs.length - 1];
    return last.result === 'miss' ? 'miss' : 'done';
  }
  return 'pending';
}
function dutyStateChip(wk, s) {
  var res = dutyResult(wk, s);
  if (res === 'done') return chip('ok', '已值日');
  if (res === 'miss') return chip('bad', '未值日');
  if (res === 'pending') return s.done ? chip('brand', '已报完成') : chip('brand', '未确认');
  if (res === 'notstarted') return chip('', '未开始');
  return '';
}

function dutyOwner(startISO, date) {
  var wk = weekAt(startISO);
  if (!wk) return '';
  var s = (wk.shifts || []).filter(function (x) { return x.date === date; })[0];
  if (!s || !s.personId) return '';
  return deptOfPerson(person(s.personId));
}

function dutyBlock(start, today, narrowMode) {
  var wk = weekShell(start);
  var filled = wk.shifts.filter(function (x) { return x.personId; }).length;
  var hasOwnShift = SCOPE === 'station' || wk.shifts.some(function (x) {
    return x.personId && deptOfPerson(person(x.personId)) === SCOPE;
  });
  var showOps = SCOPE === 'station' || hasOwnShift;

  var rows = weekDates(start).map(function (d) {
    var s = wk.shifts.filter(function (x) { return x.date === d; })[0];
    var sw = s ? (wk.swaps || []).filter(function (x) { return x.shiftId === s.id && x.status === '待确认'; })[0] : null;
    var dm = s ? s.done : null;
    var res = s ? dutyResult(wk, s) : '';
    var owner = s && s.personId ? deptOfPerson(person(s.personId)) : '';
    var rowCanOperate = SCOPE === 'station' || (owner && owner === SCOPE);
    var state = (rowCanOperate && s && s.personId)
      ? dutyStateChip(wk, s) + (sw ? ' ' + chip('brand', '待确认') : '')
      : '';
    var acts = (rowCanOperate && s && s.personId)
      ? '<button class="btn btn--sm" onclick="openSwap(\'' + s.id + '\')">调班</button> ' +
        '<button class="btn btn--sm" onclick="openHandover(\'' + s.id + '\')">' + (res === 'done' || res === 'miss' ? '修改确认' : '值日确认') + '</button>'
      : '';
    var locked = owner && SCOPE !== 'station' && owner !== SCOPE;
    var sel;
    if (locked) {
      sel = '<div class="duty-hold">已被 ' + esc(deptName(owner)) + ' 排班 · ' + pName(s.personId) + pTags(s.personId) + '</div>';
    } else {
      sel = '<select class="inp duty-sel" onchange="setShiftPerson(\'' + start + '\',\'' + d + '\',this.value)">' +
        '<option value=""' + (s && s.personId ? '' : ' selected') + '>—</option>' +
        peopleOptions(s ? s.personId : '', true, '干事', SCOPE === 'station' ? '' : SCOPE) + '</select>';
    }
    if (narrowMode) {
      return '<div class="mcard' + (d === today ? ' today-row' : '') + '">' +
        '<div class="mcard-t"><b>' + md(d) + ' ' + dayCN(d) + '</b>' + state + '</div>' +
        '<div class="duty-line">' + sel + acts + '</div></div>';
    }
    return '<tr' + (d === today ? ' class="today-row"' : '') + '>' +
      '<td class="num">' + md(d) + '<br><span class="muted">' + dayCN(d) + '</span></td>' +
      '<td>' + sel + '</td>' +
      (showOps ? '<td>' + state + '</td><td style="white-space:nowrap">' + acts + '</td>' : '') + '</tr>';
  }).join('');

  var swaps = (wk.swaps || []).map(function (sw) {
    var shift = (wk.shifts || []).filter(function (x) { return x.id === sw.shiftId; })[0];
    var swOwner = shift && shift.personId ? deptOfPerson(person(shift.personId)) : '';
    var canOperateSwap = SCOPE === 'station' || (swOwner && swOwner === SCOPE);
    var info = pWho(sw.fromId) + ' → ' + pWho(sw.toId) + '（' + esc(md(sw.date)) + '）';
    if (!canOperateSwap) return '<li><span style="flex:1">' + info + '</span></li>';
    return '<li><span class="idx">' + (sw.status === '已确认' ? '✓' : '·') + '</span>' +
      '<span style="flex:1">' + info + '</span>' +
      '<span style="white-space:nowrap">' + (sw.status === '待确认' ?
        '<button class="btn btn--sm" onclick="confirmSwap(\'' + sw.id + '\')">确认</button>' :
        chip('ok', '已调班')) + '</span></li>';
  }).join('');

  var hos = (wk.handovers || []).map(function (h) {
    return '<li><span class="idx">' + esc(md(h.date)) + '</span><span style="flex:1">' +
      pWho(h.fromId) + ' ' + (h.result === 'miss' ? chip('bad', '未值日') : chip('ok', '已值日')) +
      (h.note ? '<br><span class="hintline">记录：' + esc(h.note) + '</span>' : '') +
      (h.reply ? '<br><span class="hintline">反馈：' + esc(h.reply) + '</span>' : '') + '</span>' +
      '<span class="hintline">' + esc((h.at || '').slice(11)) + '</span></li>';
  }).join('');

  var table = narrowMode ? rows : `<div class="tbl-wrap"><table class="tbl duty-tbl">
    <colgroup>${showOps ? '<col style="width:16%"><col style="width:38%"><col style="width:18%"><col style="width:28%">' : '<col style="width:22%"><col style="width:78%">'}</colgroup>
    <thead><tr><th>日期</th><th>值班人</th>${showOps ? '<th>值日</th><th>操作</th>' : ''}</tr></thead>
    <tbody>${rows || `<tr><td colspan="${showOps ? 4 : 2}" class="empty">本周还没有排班，从上面的日期里选人即可。</td></tr>`}</tbody>
  </table></div>`;

  return {
    panel: `<div class="panel"><div class="panel-b" style="padding:0">${table}</div></div>`,
    extras: `<div class="panel">
        <div class="panel-h"><h3>调班申请</h3><span class="hint">${(wk.swaps || []).length}</span></div>
        <div class="panel-b">${swaps ? '<ul class="list-flat">' + swaps + '</ul>' : '<div class="hintline">—</div>'}</div>
      </div>`,
    count: filled
  };
}

function viewDuty(startISO) {
  var today = todayISO();
  var start = startISO || mondayOf(today);
  var b = dutyBlock(start, today, narrow());
  return `
  <div class="ph ph--stack">
    <div><h1>轮值表</h1><div class="sub">${esc(start)} — ${esc(addDays(start, 6))}</div></div>
    <div class="ph-acts">
      <button class="btn" onclick="go('/duty/${addDays(start, -7)}')">上一周</button>
      <button class="btn" onclick="go('/duty/${mondayOf(todayISO())}')">本周</button>
      <button class="btn" onclick="go('/duty/${addDays(start, 7)}')">下一周</button>
      <button class="btn" onclick="printDutySheet('${start}')">打印本周签到表</button>
      <button class="btn" onclick="publishWeek('${start}')">公布值班表</button>
    </div>
  </div>
  ${b.panel}
  ${swapPendingBlock()}
  ${b.extras}`;
}

function weekByShift(shiftId) {
  var found = null;
  (DB.duty.weeks || []).forEach(function (w) {
    if (!found && w.shifts.some(function (s) { return s.id === shiftId; })) found = w;
  });
  return found;
}
function shiftById(week, id) { return week.shifts.filter(function (s) { return s.id === id; })[0]; }
function shiftOwner(shiftId) {
  var wk = weekByShift(shiftId);
  var s = wk && shiftById(wk, shiftId);
  return s && s.personId ? deptOfPerson(person(s.personId)) : '';
}

function setShiftPerson(startISO, date, pid) {
  var owner = dutyOwner(startISO, date);
  if (owner && SCOPE !== 'station' && owner !== SCOPE) {
    toast('这一天已被 ' + deptName(owner) + ' 排班，要去全台或该部门取消');
    render();
    return;
  }
  var wk = ensureWeek(startISO), s = ensureShift(startISO, date);
  s.personId = pid;
  if (!pid) { clearShiftMarks(wk, s.id); }
  logAct('值日安排：' + md(date) + ' ' + (pid ? pName(pid) : '留空'));
  save();
  render();
}
function clearShiftMarks(wk, shiftId) {
  if (!wk) return;
  wk.handovers = (wk.handovers || []).filter(function (h) { return h.shiftId !== shiftId; });
  wk.swaps = (wk.swaps || []).filter(function (x) { return x.shiftId !== shiftId; });
}

function swapPendingBlock() {
  var list = swapPending().filter(inScopeRec).slice().sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
  if (!list.length) return '';
  var narrowMode = narrow();
  var cards = list.map(function (x) {
    return '<div class="mcard"><div class="mcard-t"><b>' + pWho(x.personId) + '</b>' + chip('warn', '待审批') + '</div>' +
      '<div class="mcard-m">' + esc(x.date) + '　提交 ' + esc((x.at || '').slice(5, 16)) + '</div>' +
      (x.reason ? '<div class="mcard-m">' + esc(x.reason) + '</div>' : '') +
      '<div class="mcard-a"><button class="btn btn--sm btn--primary" onclick="openApproveSwap(\'' + x.id + '\')">通过</button>' +
      '<button class="btn btn--sm" onclick="openRejectSwap(\'' + x.id + '\')">驳回</button></div></div>';
  }).join('');
  var rows = list.map(function (x) {
    return '<tr><td class="num">' + esc(x.date.slice(5)) + '</td><td>' + pWho(x.personId) + '</td>' +
      '<td>' + (x.reason ? esc(x.reason) : '<span class="muted">没写原因</span>') + '</td>' +
      '<td class="num muted">' + esc((x.at || '').slice(5, 16)) + '</td>' +
      '<td style="white-space:nowrap"><button class="btn btn--sm btn--primary" onclick="openApproveSwap(\'' + x.id + '\')">通过</button> ' +
      '<button class="btn btn--sm" onclick="openRejectSwap(\'' + x.id + '\')">驳回</button></td></tr>';
  }).join('');
  return `<div class="sec-title"><h2>调班申请</h2><span>${list.length} 条待审批</span></div>
  <div class="panel"><div class="panel-b" style="padding:0">
    ${narrowMode ? cards : `<div class="tbl-wrap"><table class="tbl" style="table-layout:fixed">
      <colgroup><col style="width:12%"><col style="width:18%"><col style="width:38%"><col style="width:14%"><col style="width:18%"></colgroup>
      <thead><tr><th>日期</th><th>申请人</th><th>事由</th><th>提交</th><th>操作</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`}
  </div></div>`;
}

function pendingBlock() {
  var reports = reportPending().filter(inScopeRec).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  var swaps = swapPending().filter(inScopeRec).slice().sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
  if (!reports.length && !swaps.length) return '';
  var narrowMode = narrow();
  var rpCards = reports.map(function (x) {
    var cls = x.status === '处理中' ? 'brand' : 'warn';
    return '<div class="mcard"><div class="mcard-t"><b>' + pWho(x.personId) + '</b>' + chip(cls, x.status || '未处理') + '</div>' +
      '<div class="mcard-m">' + esc((x.at || '').slice(5, 16)) + '</div>' +
      '<div class="mcard-m">' + esc(x.text) + '</div>' +
      '<div class="mcard-a"><button class="btn btn--sm btn--primary" onclick="openHandleReport(\'' + x.id + '\')">处理</button></div></div>';
  }).join('');
  var rpRows = reports.map(function (x) {
    var cls = x.status === '处理中' ? 'brand' : 'warn';
    return '<tr><td>' + pWho(x.personId) + '</td><td class="num muted">' + esc((x.at || '').slice(5, 16)) + '</td>' +
      '<td>' + esc(x.text) + '</td><td>' + chip(cls, x.status || '未处理') + '</td>' +
      '<td style="white-space:nowrap"><button class="btn btn--sm btn--primary" onclick="openHandleReport(\'' + x.id + '\')">处理</button></td></tr>';
  }).join('');
  var swCards = swaps.map(function (x) {
    return '<div class="mcard"><div class="mcard-t"><b>' + pWho(x.personId) + '</b>' + chip('warn', '待审批') + '</div>' +
      '<div class="mcard-m">' + esc(x.date) + '　提交 ' + esc((x.at || '').slice(5, 16)) + '</div>' +
      (x.reason ? '<div class="mcard-m">' + esc(x.reason) + '</div>' : '') +
      '<div class="mcard-a"><button class="btn btn--sm btn--primary" onclick="openApproveSwap(\'' + x.id + '\')">通过</button>' +
      '<button class="btn btn--sm" onclick="openRejectSwap(\'' + x.id + '\')">驳回</button></div></div>';
  }).join('');
  var swRows = swaps.map(function (x) {
    return '<tr><td class="num">' + esc(x.date.slice(5)) + '</td><td>' + pWho(x.personId) + '</td>' +
      '<td>' + (x.reason ? esc(x.reason) : '<span class="muted">没写原因</span>') + '</td>' +
      '<td class="num muted">' + esc((x.at || '').slice(5, 16)) + '</td>' +
      '<td style="white-space:nowrap"><button class="btn btn--sm btn--primary" onclick="openApproveSwap(\'' + x.id + '\')">通过</button> ' +
      '<button class="btn btn--sm" onclick="openRejectSwap(\'' + x.id + '\')">驳回</button></td></tr>';
  }).join('');
  var body = '';
  if (reports.length) {
    body += '<div class="sec-title"><h2>异常上报</h2><span>' + reports.length + ' 条未完成</span></div>' +
      (narrowMode ? rpCards : '<div class="tbl-wrap"><table class="tbl" style="table-layout:fixed">' +
        '<colgroup><col style="width:18%"><col style="width:14%"><col style="width:46%"><col style="width:12%"><col style="width:10%"></colgroup>' +
        '<thead><tr><th>提交人</th><th>时间</th><th>内容</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rpRows + '</tbody></table></div>');
  }
  if (swaps.length) {
    body += '<div class="sec-title"><h2>调班申请</h2><span>' + swaps.length + ' 条待审批</span></div>' +
      (narrowMode ? swCards : '<div class="tbl-wrap"><table class="tbl" style="table-layout:fixed">' +
        '<colgroup><col style="width:12%"><col style="width:18%"><col style="width:38%"><col style="width:14%"><col style="width:18%"></colgroup>' +
        '<thead><tr><th>日期</th><th>申请人</th><th>事由</th><th>提交</th><th>操作</th></tr></thead><tbody>' + swRows + '</tbody></table></div>');
  }
  return '<div class="sec-title"><h2>待处理</h2><span>' + (reports.length + swaps.length) + ' 条未完成</span></div>' +
    '<div class="panel"><div class="panel-b" style="padding:0">' + body + '</div></div>';
}

function reportPendingBlock(heading) {
  heading = heading || '异常上报';
  var list = reportPending().filter(inScopeRec).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  if (!list.length) return '';
  var narrowMode = narrow();
  var cards = list.map(function (x) {
    var cls = x.status === '处理中' ? 'brand' : 'warn';
    return '<div class="mcard"><div class="mcard-t"><b>' + pWho(x.personId) + '</b>' + chip(cls, x.status || '未处理') + '</div>' +
      '<div class="mcard-m">' + esc((x.at || '').slice(5, 16)) + '</div>' +
      '<div class="mcard-m">' + esc(x.text) + '</div>' +
      '<div class="mcard-a"><button class="btn btn--sm btn--primary" onclick="openHandleReport(\'' + x.id + '\')">处理</button></div></div>';
  }).join('');
  var rows = list.map(function (x) {
    var cls = x.status === '处理中' ? 'brand' : 'warn';
    return '<tr><td>' + pWho(x.personId) + '</td><td class="num muted">' + esc((x.at || '').slice(5, 16)) + '</td>' +
      '<td>' + esc(x.text) + '</td><td>' + chip(cls, x.status || '未处理') + '</td>' +
      '<td style="white-space:nowrap"><button class="btn btn--sm btn--primary" onclick="openHandleReport(\'' + x.id + '\')">处理</button></td></tr>';
  }).join('');
  return `<div class="sec-title"><h2>${heading}</h2><span>${list.length} 条未完成</span></div>
  <div class="panel"><div class="panel-b" style="padding:0">
    ${narrowMode ? cards : `<div class="tbl-wrap"><table class="tbl" style="table-layout:fixed">
      <colgroup><col style="width:18%"><col style="width:14%"><col style="width:46%"><col style="width:12%"><col style="width:10%"></colgroup>
      <thead><tr><th>提交人</th><th>时间</th><th>内容</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`}
  </div></div>`;
}

var DUTY_ITEMS = ['签到', '完成扫地拖地', '清点设备齐全'];

var hoSyncAt = 0;
function openHandover(shiftId) {
  if (SCOPE !== 'station' && shiftOwner(shiftId) !== SCOPE) { toast('只能确认本部门的值日'); return; }
  if (Date.now() - hoSyncAt > 3000) {
    hoSyncAt = Date.now();
    showBusySpin();
    cloudGet().then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.state && JSON.stringify(j.state) !== JSON.stringify(DB)) {
        DB = j.state;
        normDB();
        render();
      }
    }).catch(function () { }).then(function () {
      hideBusySpin();
      openHandover(shiftId);
    });
    return;
  }
  var wk = weekByShift(shiftId);
  if (!wk) { toast('先安排值班人'); return; }
  var s = shiftById(wk, shiftId);
  if (!s || !s.personId) { toast('先安排值班人'); return; }
  var dm = s.done;
  var res = dutyResult(wk, s);
  var memberBox = dm
    ? '<div class="note" style="margin-bottom:12px"><b>' + (dm.confirmed ? '已二次确认' : '成员已报告完成值日') + '</b>' + (dm.at ? '（' + esc(dm.at) + '）' : '') + '<br>' +
      (dm.text ? esc(dm.text) : '（成员未填写文字说明）') +
      (dm.confirmed && dm.reply ? '<br>反馈：' + esc(dm.reply) : '') + '</div>'
    : '<div class="hintline" style="margin-bottom:12px">成员还没有提交值日记录；仍可根据签到表现场确认。</div>';
  var photoBox = '<div class="field" style="margin-top:12px"><label>现场照片</label><div id="ho-photos" class="ho-photos"><div class="hintline"><span class="spinner"></span> 加载中…</div></div></div>';
  modal('值日确认 · ' + md(s.date) + ' ' + dayCN(s.date), `
    ${memberBox}
    ${photoBox}
    <div class="field" style="margin-top:12px"><label>二次确认</label>
      <div class="checkline">
        <label class="ho-opt${res === 'done' ? ' on' : ''}"><input type="radio" class="ho-item" name="ho-result" value="done"${res === 'done' ? ' checked' : ''}> 已值日</label>
        <label class="ho-opt${res === 'miss' ? ' on' : ''}"><input type="radio" class="ho-item" name="ho-result" value="miss"${res === 'miss' ? ' checked' : ''}> 未值日</label>
      </div>
    </div>
    <div class="field" style="margin-top:12px"><label for="ho-reply">文字反馈（可留空）</label>
      <textarea class="inp" id="ho-reply" placeholder="如：签到表已核对，值日完成；或说明未值日原因">${dm ? esc(dm.reply || '') : ''}</textarea></div>
    <div class="codebar" style="margin-top:16px">
      <button class="btn" onclick="closeModal()">取消</button>
      <button class="btn btn--primary" id="ho-go"${res ? '' : ' disabled'} onclick="doHandover('${shiftId}')">保存确认</button>
    </div>`, '');
  bindDutyChecks();
  loadHandoverPhotos(shiftId);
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
function loadHandoverPhotos(shiftId) {
  var box = document.getElementById('ho-photos');
  if (!box) return;
  box.onclick = function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('button[data-photo-id]') : null;
    if (btn) showDutyPhoto(btn.getAttribute('data-photo-id'));
  };
  if (!CLOUD) {
    box.innerHTML = '<div class="hintline">预览版不读取线上照片</div>';
    return;
  }
  fetch('/api/duty-photo?shiftId=' + encodeURIComponent(shiftId), { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (j) {
      var list = (j && j.ok && j.photos) || [];
      if (!list.length) {
        box.innerHTML = '<div class="hintline">暂无现场照片</div>';
        return;
      }
      box.innerHTML = list.map(function (p) {
        return '<button type="button" class="ho-photo-btn" data-photo-id="' + esc(p.id) + '">' +
          '<img src="/api/duty-photo?id=' + encodeURIComponent(p.id) + '" alt="值日照片" loading="lazy"></button>';
      }).join('');
    })
    .catch(function () {
      box.innerHTML = '<div class="hintline">照片读取失败</div>';
    });
}
function bindDutyChecks() {
  var boxes = [].slice.call(document.querySelectorAll('.ho-item'));
  function upd() {
    var picked = boxes.filter(function (c) { return c.checked; })[0];
    boxes.forEach(function (c) {
      var lab = c.parentNode;
      if (lab && lab.classList) lab.classList.toggle('on', c.checked);
    });
    var b = document.getElementById('ho-go');
    if (b) b.disabled = !picked;
  }
  boxes.forEach(function (c) { c.onchange = upd; });
  upd();
}
function doHandover(shiftId) {
  var wk = weekByShift(shiftId), s = shiftById(wk, shiftId);
  var picked = [].slice.call(document.querySelectorAll('.ho-item')).filter(function (c) { return c.checked; })[0];
  if (!picked) { toast('请选择已值日或未值日'); return; }
  var result = picked.value === 'miss' ? 'miss' : 'done';
  var reply = val('ho-reply');
  if (!s.done) s.done = { at: '', text: '' };
  wk.handovers = wk.handovers || [];
  wk.handovers.push({ id: uid('ho'), shiftId: shiftId, date: s.date, fromId: s.personId, result: result, items: [],
    note: s.done.text || '', reply: reply, at: nowStamp() });
  s.done.confirmed = true;
  s.done.result = result;
  s.done.reply = reply;
  s.done.confirmedAt = nowStamp();
  logAct((result === 'miss' ? '确认未值日：' : '确认已值日：') + md(s.date) + ' ' + pName(s.personId));
  save('已保存值日确认');
  closeModal();
  render();
}

function openSwap(shiftId) {
  if (SCOPE !== 'station' && shiftOwner(shiftId) !== SCOPE) { toast('只能调本部门的班'); return; }
  var wk = weekByShift(shiftId); if (!wk) return;
  var s = shiftById(wk, shiftId);
  var others = (DB.people || []).filter(function (p) {
    return p.active && p.role === '干事' && p.id !== s.personId && (SCOPE === 'station' || deptOfPerson(p) === SCOPE);
  });
  modal('调班 · ' + md(s.date) + ' ' + dayCN(s.date), `
    <div class="hintline" style="margin-bottom:12px">当前值班人：<b>${pWho(s.personId)}</b></div>
    <div class="field"><label for="sw-to">换给谁</label><select class="inp" id="sw-to">${others.length ? listOptions(others, '') : '<option value="">没有其他干事可换</option>'}</select></div>
    <div class="field" style="margin-top:11px"><label for="sw-reason">原因</label>
      <input class="inp" id="sw-reason" placeholder="如：课程冲突 / 临时出差"></div>`,
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doSwap(\'' + shiftId + '\')">记录调班</button>');
}
function doSwap(shiftId) {
  if (SCOPE !== 'station' && shiftOwner(shiftId) !== SCOPE) { toast('只能调本部门的班'); return; }
  var wk = weekByShift(shiftId); if (!wk) return;
  var s = shiftById(wk, shiftId);
  var to = val('sw-to');
  if (!to || to === s.personId) { toast('选一个不同的人'); return; }
  wk.swaps = wk.swaps || [];
  wk.swaps.push({
    id: uid('sw'), shiftId: shiftId, date: s.date, slot: s.slot,
    fromId: s.personId, toId: to, reason: val('sw-reason'), status: '待确认', at: nowStamp()
  });
  logAct('记录调班：' + md(s.date) + ' ' + pName(s.personId) + '→' + pName(to));
  save('调班已记录，待确认');
  closeModal(); render();
}
function confirmSwap(swId) {
  var wk = null, sw = null;
  (DB.duty.weeks || []).forEach(function (w) {
    (w.swaps || []).forEach(function (x) { if (!sw && x.id === swId) { sw = x; wk = w; } });
  });
  if (!sw) return;
  if (SCOPE !== 'station' && shiftOwner(sw.shiftId) !== SCOPE) { toast('只能调本部门的班'); return; }
  var s = shiftById(wk, sw.shiftId);
  if (s) { s.personId = sw.toId; }
  sw.status = '已确认';
  logAct('确认调班：' + md(sw.date));
  save('调班已确认，轮值表已更新');
  render();
}

function publishWeek(startISO) {
  var wk = weekShell(startISO);
  var rows = weekDates(startISO).map(function (d) {
    var s = wk.shifts.filter(function (x) { return x.date === d; })[0];
    if (!s) return '';
    return dayCN(d) + ' ' + md(d) + '：' + pName(s.personId);
  }).filter(function (x) { return x; }).join('\n');
  var text = '电视台 第 ' + weekNo(startISO) + ' 周值班表（' +
    startISO + ' 至 ' + addDays(startISO, 6) + '）\n\n' + rows +
    '\n\n值日完成后，当天干事必须在W616签到表签到，若发现问题请在网页“上报”反馈。' +
    '\n若有时间问题无法值日可在网页申请换班。';
  modal('公布值班表', '' +
    '<textarea class="inp" style="min-height:240px" id="pub-text">' + esc(text) + '</textarea>',
    '<button class="btn" onclick="closeModal()">关闭</button>' +
    '<button class="btn" onclick="copyEl(\'pub-text\')">复制文字</button>' +
    '<button class="btn btn--primary" onclick="printDutySheet(\'' + startISO + '\')">打印本周签到表</button>');
}
function copyEl(id) {
  var e = document.getElementById(id);
  if (!e) return;
  copyText(e.value, '已复制，可粘贴到群里');
}

function delMeeting(mid) {
  var m = meeting(mid);
  if (!m) return;
  if (m.archived) { toast('已归档的活动不能删，先取消归档'); return; }
  modal('删除活动',
    '<div class="hintline">删掉「' + esc(m.title) + '」以后，这场活动的签到记录、项目与报名也一起没了，不能恢复。</div>',
    '<button class="btn" onclick="closeModal()">取消</button>' +
    '<button class="btn btn--danger" onclick="doDelMeeting(\'' + m.id + '\')">确认删除</button>');
}

function doDelMeeting(mid) {
  DB.meetings = (DB.meetings || []).filter(function (m) { return m.id !== mid; });
  logAct('删除活动');
  save('活动已删除');
  closeModal();
  go('/meetings');
}

/* =========================================================
   12. 报告中心（活动纪要 / 周报 / 月报）
   ========================================================= */
var repKind = 'minutes', repRef = '', repFrom = '', repTo = '';

function repDept() { return SCOPE === 'station' ? 'station' : SCOPE; }
function deptMeetings(dp) {
  return (DB.meetings || []).filter(function (m) { return (m.dept || 'wenti') === dp; });
}
function allWeekStarts() {
  var set = {};
  ((DB.duty && DB.duty.weeks) || []).forEach(function (w) { if (w.start) set[w.start] = 1; });
  (DB.meetings || []).forEach(function (m) { if (m.date) set[mondayOf(m.date)] = 1; });
  set[mondayOf(todayISO())] = 1;
  return Object.keys(set).sort(function (a, b) { return a < b ? 1 : -1; });
}
function allMonths() {
  var set = {};
  (DB.meetings || []).forEach(function (m) { if (m.date) set[m.date.slice(0, 7)] = 1; });
  ((DB.duty && DB.duty.weeks) || []).forEach(function (w) { if (w.start) set[w.start.slice(0, 7)] = 1; });
  set[todayISO().slice(0, 7)] = 1;
  return Object.keys(set).sort(function (a, b) { return a < b ? 1 : -1; });
}
function monthLabel(mo) { return mo.slice(0, 4) + ' 年 ' + mo.slice(5, 7) + ' 月'; }

/* 出勤：只列迟到过或缺勤（请假/未到）的人；全勤不列 */
function attTrouble(ms, sDate, eDate) {
  var map = {};
  (ms || []).forEach(function (m) {
    if (!inRange(m.date, sDate, eDate)) return;
    if (meetPhase(m).label !== '已结束') return;          // 还没结束、也没归档的活动不算缺勤
    (m.expected || []).forEach(function (id) {
      var r = map[id] || (map[id] = { id: id, total: 0, late: 0, miss: 0, leave: 0 });
      r.total++;
      var a = (m.attendance || {})[id] || 'absent';
      if (a === 'late') r.late++;
      else if (a === 'leave') r.leave++;
      else if (a !== 'present') r.miss++;
    });
  });
  return Object.keys(map).map(function (k) { return map[k]; })
    .filter(function (r) { return r.late || r.miss || r.leave; })
    .sort(function (a, b) {
      if (b.miss !== a.miss) return b.miss - a.miss;
      if (b.leave !== a.leave) return b.leave - a.leave;
      if (b.late !== a.late) return b.late - a.late;
      return pName(a.id) < pName(b.id) ? -1 : 1;
    });
}
function troubleSection(ms, sDate, eDate) {
  var rows = attTrouble(ms, sDate, eDate);
  if (!rows.length) return '<p>本区间内应到人员均按时出席，无迟到、无请假、无缺勤。</p>';
  var table = rows.map(function (r, i) {
    return '<tr><td>' + (i + 1) + '</td><td>' + esc(pName(r.id)) + '</td><td>' + esc(person(r.id).group || '') + '</td>' +
      '<td>' + (r.late ? r.late + ' 次 / 共 ' + r.total + ' 次' : '') + '</td>' +
      '<td>' + (r.miss ? r.miss + ' 次 / 共 ' + r.total + ' 次' : '') + '</td>' +
      '<td>' + (r.leave ? r.leave + ' 次 / 共 ' + r.total + ' 次' : '') + '</td></tr>';
  }).join('');
  return '<table><colgroup><col style="width:7%"><col style="width:17%"><col style="width:12%"><col style="width:21%"><col style="width:22%"><col style="width:21%"></colgroup>' +
    '<tr><th>序号</th><th>姓名</th><th>年级</th><th>迟到次数</th><th>缺勤次数</th><th>请假次数</th></tr>' + table + '</table>' +
    '<p>说明：缺勤指未到（没扫码也没请假）；请假单列；表中只列迟到、请假或缺勤的人，全勤不列。</p>';
}

function viewReports() {
  var station = SCOPE === 'station';
  var kinds = station ? [{ k: 'range', t: '全台汇总（按月区间）' }, { k: 'minutes', t: '活动纪要单' }]
    : [{ k: 'minutes', t: '活动纪要单' }, { k: 'weekly', t: '周工作报告' }, { k: 'monthly', t: '月度汇总' }];
  if (!repKind || kinds.map(function (x) { return x.k; }).indexOf(repKind) < 0) repKind = kinds[0].k;

  var ownMs = station ? (DB.meetings || []).filter(function (m) { return (m.dept || 'wenti') === 'station'; }) : deptMeetings(SCOPE);
  ownMs = ownMs.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  var months = allMonths();
  if (!repFrom) repFrom = months[months.length - 1] || todayISO().slice(0, 7);
  if (!repTo) repTo = months[0] || todayISO().slice(0, 7);
  if (repFrom > repTo) repFrom = repTo;

  var refLabel = '范围', refOpts = '';
  if (repKind === 'minutes') {
    if (!repRef || !ownMs.some(function (m) { return m.id === repRef; })) repRef = ownMs[0] ? ownMs[0].id : '';
    refLabel = '活动';
    refOpts = ownMs.map(function (m) { return '<option value="' + m.id + '"' + (repRef === m.id ? ' selected' : '') + '>' + esc(m.date) + ' ' + esc(dayCN(m.date)) + ' · ' + esc(m.title) + '</option>'; }).join('');
  } else if (repKind === 'weekly') {
    if (!repRef) repRef = mondayOf(todayISO());
    refLabel = '周';
    refOpts = allWeekStarts().map(function (st) {
      return '<option value="' + st + '"' + (repRef === st ? ' selected' : '') + '>' + esc(st) + ' — ' + esc(addDays(st, 6)) + '（第 ' + weekNo(st) + ' 周）</option>';
    }).join('');
  } else if (repKind === 'monthly') {
    if (!repRef) repRef = todayISO().slice(0, 7);
    refLabel = '月份';
    refOpts = allMonths().map(function (mo) {
      return '<option value="' + mo + '"' + (repRef === mo ? ' selected' : '') + '>' + esc(monthLabel(mo)) + '</option>';
    }).join('');
  }

  var refField = repKind === 'range'
    ? `<div class="field"><label for="rep-from">从</label><select class="inp" id="rep-from" onchange="setRepRange('from',this.value)">${months.map(function (mo) { return '<option value="' + mo + '"' + (repFrom === mo ? ' selected' : '') + '>' + esc(monthLabel(mo)) + '</option>'; }).join('')}</select></div>
       <div class="field"><label for="rep-to">到</label><select class="inp" id="rep-to" onchange="setRepRange('to',this.value)">${months.map(function (mo) { return '<option value="' + mo + '"' + (repTo === mo ? ' selected' : '') + '>' + esc(monthLabel(mo)) + '</option>'; }).join('')}</select></div>`
    : `<div class="field"><label for="rep-ref">${esc(refLabel)}</label><select class="inp" id="rep-ref" onchange="setRepRef(this.value)">${refOpts || '<option value="">暂无可选范围</option>'}</select></div>`;

  var doc = '';
  if (repKind === 'minutes') {
    var m = meeting(repRef);
    doc = m ? buildMinutes(m) : '<div class="empty"><b>还没有活动</b>先建一场会再生成纪要</div>';
  } else if (repKind === 'weekly') {
    doc = buildWeekly(repRef, SCOPE);
  } else if (repKind === 'monthly') {
    doc = buildMonthly(repRef, SCOPE);
  } else {
    doc = buildRange(repFrom, repTo);
  }

  return `
  <div class="ph ph--stack">
    <div><h1>报告中心</h1><div class="sub">${esc(station ? '电视台 · 全台汇总' : deptName(SCOPE))}</div></div>
    <div class="ph-acts">
      <button class="btn" onclick="printReport()">打印报告</button>
      <button class="btn" onclick="downloadDoc()">下载 Word</button>
      <button class="btn" onclick="copyReport()">复制全文</button>
    </div>
  </div>
  <div class="panel">
    <div class="panel-b">
      <div class="rep-filter">
        <div class="field"><label for="rep-kind">报告类型</label>
          <select class="inp" id="rep-kind" onchange="setRepKind(this.value)">
            ${kinds.map(function (x) { return '<option value="' + x.k + '"' + (repKind === x.k ? ' selected' : '') + '>' + esc(x.t) + '</option>'; }).join('')}
          </select></div>
        ${refField}
      </div>
      ${station ? '<div class="hintline" style="margin-top:8px">' + (repKind === 'range'
        ? '全台汇总只按月份区间统计，把三个部门的活动合在一起算。'
        : '活动纪要单只列全台发起的活动，部门活动位于各部门管理账号下。') + '</div>' : ''}
    </div>
  </div>
  <div class="panel">
    <div class="panel-h"><h3>预览</h3></div>
    <div class="panel-b" style="background:#fff;overflow-x:auto">
      <div class="doc" id="repDoc">${doc}</div>
    </div>
  </div>`;
}
function setRepKind(k) { repKind = k; repRef = ''; render(); }
function setRepRef(v) { repRef = v; render(); }
function setRepRange(which, v) {
  if (which === 'from') repFrom = v; else repTo = v;
  if (repFrom > repTo) { var t = repFrom; repFrom = repTo; repTo = t; }
  render();
}

function orgLine(dp) {
  dp = dp || (SCOPE === 'station' ? 'station' : SCOPE);
  var dm = deptMeta(dp);
  var org = dm.org || (dp === 'station' ? '电视台' : '电视台 ' + deptName(dp));
  return esc(org) + '　记录人：' + esc(deptChiefName(dp) || '　　') + '　日期：' + todayISO();
}

function buildMinutes(m) {
  var st = meetStats(m);
  var attRows = (m.expected || []).map(function (pid, i) {
    var a = (m.attendance || {})[pid] || 'absent';
    var label = a === 'present' ? '已到' : a === 'late' ? '迟到' : a === 'leave' ? '请假' : '未到';
    var at = (m.signAt || {})[pid] || '';
    var lv = (m.leaves || {})[pid];
    var reason = a === 'leave' && lv && lv.reason ? lv.reason : '';
    var signText = esc(at) + (reason ? (at ? '<br>' : '') + '请假理由：' + esc(reason) : '');
    return '<tr><td>' + (i + 1) + '</td><td>' + esc(person(pid).name) + '</td><td>' + esc(person(pid).group || '') +
      '</td><td>' + label + '</td><td>' + signText + '</td></tr>';
  }).join('');
  var agenda = (m.agenda || []).map(function (a, i) {
    return '<h3>' + (i + 1) + '．' + esc(a.topic) + '</h3><p>' + esc(a.points).replace(/\n/g, '<br>') + '</p>';
  }).join('') || '<p>（本次活动未记录讨论事项）</p>';
  var decs = (m.decisions || []).map(function (d, i) { return '<p>' + (i + 1) + '．' + esc(d.text) + '</p>'; }).join('') ||
    '<p>（本次活动未形成书面决定）</p>';
  return `
  <h1>${esc((m.dept || 'wenti') === 'station' ? '电 视 台 全 台 会 议 纪 要' : '电 视 台 ' + deptName(m.dept || 'wenti') + ' 会 议 纪 要')}</h1>
  <div class="doc-no">${esc(m.type)}　·　${esc(m.date)} ${esc(dayCN(m.date))}</div>
  <h2>一、活动基本情况</h2>
  <table>
    <colgroup><col style="width:20%"><col style="width:30%"><col style="width:20%"><col style="width:30%"></colgroup>
    <tr><th>活动题目</th><td colspan="3">${esc(m.title)}</td></tr>
    <tr><th>时间</th><td>${esc(m.date)} ${esc(dayCN(m.date))} ${esc(m.start)}–${esc(m.end)}</td><th>地点</th><td>${esc(m.place)}</td></tr>
    <tr><th>主持人</th><td>${esc(pName(m.host))}</td><th>记录人</th><td>${esc(pName(m.recorder))}</td></tr>
    <tr><th>应到 / 实到</th><td>${st.total} 人 / ${st.present} 人（迟到 ${st.late}）</td><th>签到率</th><td>${st.rateText}</td></tr>
  </table>
  <h2>二、参会与签到情况</h2>
  <table>
    <colgroup><col style="width:10%"><col style="width:20%"><col style="width:18%"><col style="width:18%"><col style="width:34%"></colgroup>
    <tr><th>序号</th><th>姓名</th><th>年级／组别</th><th>状态</th><th>签到时间</th></tr>
    ${attRows || '<tr><td colspan="5">（无应到名单）</td></tr>'}
  </table>
  <h2>三、讨论事项</h2>
  ${agenda}
  <h2>四、形成的决定</h2>
  ${decs}
  <div class="sign">${orgLine(m.dept)}<br>${m.archived ? '已归档' : '待归档'}</div>
  <div class="foot">本纪要根据实际签到与活动记录整理。</div>`;
}

function buildSignSheet(m) {
  var st = meetStats(m);
  var rows = (m.expected || []).map(function (pid, i) {
    return '<tr><td>' + (i + 1) + '</td><td>' + esc(person(pid).name) + '</td><td>' + esc(person(pid).group || '') +
      '</td><td style="height:28pt"></td><td></td></tr>';
  }).join('');
  return `
  <h1>${esc(m.title)}　签到表</h1>
  <div class="doc-no">${esc(m.date)} ${esc(dayCN(m.date))}　${esc(m.start)}–${esc(m.end)}　${esc(m.place)}</div>
  <table>
    <colgroup><col style="width:8%"><col style="width:24%"><col style="width:22%"><col style="width:26%"><col style="width:20%"></colgroup>
    <tr><th>序号</th><th>姓名</th><th>年级／组别</th><th>签名</th><th>备注</th></tr>
    ${rows || '<tr><td colspan="5">（无应到名单）</td></tr>'}
    <tr><td>实到</td><td colspan="4">共 ${st.total} 人应到，${st.present} 人签到，请假 ${st.leave} 人，未到 ${st.absent} 人。</td></tr>
  </table>
  <div class="sign">${orgLine()}</div>
  <div class="foot">扫码签到：成员扫码后填姓名与学号提交。</div>`;
}

function inRange(dateStr, start, end) { return dateStr && dateStr >= start && dateStr <= end; }

function dutyWeeksIn(sDate, eDate) {
  return ((DB.duty && DB.duty.weeks) || []).filter(function (w) {
    return inRange(w.start, sDate, eDate) || inRange(w.end, sDate, eDate);
  });
}
function dutyLabel(r) {
  if (r === 'done') return '已值日';
  if (r === 'miss') return '未值日';
  if (r === 'pending') return '未确认';
  if (r === 'notstarted') return '未开始';
  return '未值日';
}
function dutyEntries(weeks, sDate, eDate, dept) {
  var out = [];
  (weeks || []).forEach(function (w) {
    (w.shifts || []).forEach(function (sh) {
      if (!sh.personId || !inRange(sh.date, sDate, eDate)) return;
      if (dept && dept !== 'station' && deptOfPerson(person(sh.personId)) !== dept) return;
      var r = dutyResult(w, sh);
      out.push({ wk: w, s: sh, result: r, label: dutyLabel(r) });
    });
  });
  out.sort(function (a, b) { return a.s.date < b.s.date ? -1 : a.s.date > b.s.date ? 1 : 0; });
  return out;
}
function dutyMissingTableHTML(entries) {
  var map = {};
  (entries || []).forEach(function (e) {
    var id = e.s.personId;
    if (!id || e.result === 'notstarted') return;
    var r = map[id] || (map[id] = { id: id, total: 0, miss: 0, pending: 0, dates: [] });
    r.total++;
    if (e.result === 'miss') {
      r.miss++;
      r.dates.push(md(e.s.date) + '（未值日）');
    } else if (e.result === 'pending') {
      r.pending++;
      r.dates.push(md(e.s.date) + '（未确认）');
    }
  });
  var rows = Object.keys(map).map(function (k) { return map[k]; })
    .filter(function (r) { return r.miss > 0 || r.pending > 0; })
    .sort(function (a, b) {
      if (b.miss !== a.miss) return b.miss - a.miss;
      return pName(a.id) < pName(b.id) ? -1 : 1;
    });
  if (!rows.length) return '<p>本期无未值日人员。</p>';
  var table = rows.map(function (r, i) {
    var p = person(r.id);
    return '<tr><td>' + (i + 1) + '</td><td>' + esc(pName(r.id)) + '</td><td>' + esc((p && p.group) || '') +
      '</td><td>' + esc(r.dates.join('；')) + '</td><td>' + r.miss + ' 次 / 共 ' + r.total + ' 次</td></tr>';
  }).join('');
  return '<table><colgroup><col style="width:6%"><col style="width:17%"><col style="width:11%"><col style="width:44%"><col style="width:22%"></colgroup>' +
    '<tr><th>序号</th><th>姓名</th><th>年级</th><th>日期（状态）</th><th>未值日次数</th></tr>' + table + '</table>' +
    '<p>说明：未确认指已到值日日期、尚未二次确认，列出但不计入未值日次数；未值日指管理员确认未值日；未开始不列。</p>';
}

function buildWeekly(startISO, dept) {
  dept = dept || (SCOPE === 'station' ? 'wenti' : SCOPE);
  var wk = weekOf(startISO);
  if (!wk) return '<div class="empty"><b>这一周还没有排班</b>先去轮值表排一下</div>';
  var ms = deptMeetings(dept).filter(function (m) { return inRange(m.date, wk.start, wk.end); })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var swapCount = (wk.swaps || []).filter(function (s) { return s.status === '已确认'; }).length;
  var ents = dutyEntries([wk], wk.start, wk.end, dept);
  var undoCount = ents.filter(function (e) { return e.result === 'miss'; }).length;

  var meetRows = ms.map(function (m) {
    var st = meetStats(m);
    return '<tr><td>' + esc(m.date) + ' ' + esc(dayCN(m.date)) + '</td><td>' + esc(m.title) + '</td><td>' + st.present + '/' + st.total +
      '（' + st.rateText + '）</td><td>' + (m.archived ? '已归档' : '未归档') + '</td></tr>';
  }).join('');

  return `
  <h1>${esc(deptName(dept))} 第 ${weekNo(wk.start)} 周 工 作 报 告</h1>
  <div class="doc-no">周期：${esc(wk.start)} — ${esc(wk.end)}</div>
  <h2>一、本周概况</h2>
  <p>本周值班 ${ents.length} 天，未值日 ${undoCount} 人次，确认调班 ${swapCount} 次；本部门活动 ${ms.length} 场。</p>
  <h2>二、值班与值日</h2>
  ${dutyMissingTableHTML(ents)}
  <h2>三、活动与纪要归档</h2>
  <table>
    <colgroup><col style="width:14%"><col style="width:38%"><col style="width:26%"><col style="width:22%"></colgroup>
    <tr><th>日期</th><th>活动</th><th>签到</th><th>归档</th></tr>
    ${meetRows || '<tr><td colspan="4">（本周无活动）</td></tr>'}
  </table>
  <h2>四、出勤情况</h2>
  ${troubleSection(ms, wk.start, wk.end)}
  <div class="sign">${orgLine()}</div>
  <div class="foot">本报告依据 ${esc(deptName(dept))} 本周值班、值日、调班与活动台账汇总。</div>`;
}

function buildMonthly(month, dept) {
  dept = dept || (SCOPE === 'station' ? 'wenti' : SCOPE);
  var sDate = month + '-01', eDate = month + '-31';
  var ms = deptMeetings(dept).filter(function (m) { return inRange(m.date, sDate, eDate); })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var ws = dutyWeeksIn(sDate, eDate);
  var ents = dutyEntries(ws, sDate, eDate, dept);
  var shifts = ents.length, swaps = 0;
  ws.forEach(function (w) {
    swaps += (w.swaps || []).filter(function (x) { return x.status === '已确认'; }).length;
  });
  var unDone = ents.filter(function (e) { return e.result === 'miss'; }).length;
  var ended = ms.filter(function (m) { return meetPhase(m).label === '已结束'; });
  var rated = ended.map(meetStats).filter(function (st) { return st.rate !== null; });
  var avgRate = rated.length ? Math.round(rated.reduce(function (a, st) { return a + st.rate; }, 0) / rated.length) : null;
  var avgRateText = avgRate === null ? '—' : avgRate + '%';
  var archCount = ms.filter(function (m) { return m.archived; }).length;
  var pendCount = (DB.reports || []).filter(function (r) { return r.status !== '处理完成' && (r.dept || 'wenti') === dept; }).length;
  var meetRows = ms.map(function (m) {
    var st = meetStats(m);
    return '<tr><td>' + esc(m.date) + ' ' + esc(dayCN(m.date)) + '</td><td>' + esc(m.title) + '</td><td>' + st.total + ' 人</td><td>' +
      st.rateText + '</td><td>' + (m.archived ? '已归档' : '未归档') + '</td></tr>';
  }).join('');
  return `
  <h1>${esc(deptName(dept))} ${esc(month)} 月 度 汇 总</h1>
  <div class="doc-no">统计区间 ${esc(sDate)} 至 ${esc(eDate)}</div>
  <h2>一、总体数据</h2>
  <p>本月活动 ${ms.length} 场（已结束 ${ended.length} 场），平均签到率 ${avgRateText}，归档纪要 ${archCount} 份，待处理上报 ${pendCount} 条；值班 ${shifts} 天，未值日 ${unDone} 人次，确认调班 ${swaps} 次。</p>
  <h2>二、活动与纪要归档</h2>
  <table>
    <colgroup><col style="width:14%"><col style="width:40%"><col style="width:16%"><col style="width:14%"><col style="width:16%"></colgroup>
    <tr><th>日期</th><th>活动</th><th>应到</th><th>签到率</th><th>归档</th></tr>
    ${meetRows || '<tr><td colspan="5">（本月无活动）</td></tr>'}
  </table>
  <h2>三、出勤情况</h2>
  ${troubleSection(ms, sDate, eDate)}
  <h2>四、值日情况</h2>
  <p>本月值班 ${shifts} 天、未值日 ${unDone} 人次。</p>
  ${dutyMissingTableHTML(ents)}
  <div class="sign">${orgLine()}</div>
  <div class="foot">数据来源：${esc(deptName(dept))} 台账（活动 ${ms.length} 场、轮值 ${ws.length} 周）。</div>`;
}

/* 全台汇总：从月到月，把三个部门的活动合起来算 */
function buildRange(fromMonth, toMonth) {
  var sDate = fromMonth + '-01', eDate = toMonth + '-31';
  var ms = (DB.meetings || []).filter(function (m) { return inRange(m.date, sDate, eDate); })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var ended = ms.filter(function (m) { return meetPhase(m).label === '已结束'; });
  var totalExpected = 0, totalPresent = 0, archived = 0;
  ended.forEach(function (m) {
    var st = meetStats(m);
    totalExpected += st.total; totalPresent += st.present;
  });
  ms.forEach(function (m) { if (m.archived) archived++; });
  var rate = totalExpected ? Math.round(totalPresent * 100 / totalExpected) : null;
  var rateText = rate === null ? '—' : rate + '%';
  var dutyWeeks = dutyWeeksIn(sDate, eDate);
  var dutyEnts = dutyEntries(dutyWeeks, sDate, eDate, 'station');
  var dutyUndo = dutyEnts.filter(function (e) { return e.result === 'miss'; }).length;
  var lateTotal = ended.reduce(function (n, m) { return n + meetStats(m).late; }, 0);
  var leaveTotal = ended.reduce(function (n, m) { return n + meetStats(m).leave; }, 0);
  var absentTotal = ended.reduce(function (n, m) { return n + meetStats(m).absent; }, 0);

  var byDept = DEPTS.filter(function (d) { return d.id !== 'station'; }).map(function (d) {
    var dm = ms.filter(function (m) { return (m.dept || 'wenti') === d.id; });
    var endedDm = dm.filter(function (m) { return meetPhase(m).label === '已结束'; });
    var exp = 0, pre = 0;
    endedDm.forEach(function (m) { var st = meetStats(m); exp += st.total; pre += st.present; });
    var deptRate = exp ? Math.round(pre * 100 / exp) : null;
    return { id: d.id, name: d.name, n: endedDm.length, exp: exp, pre: pre, rate: deptRate,
      rateText: deptRate === null ? '—' : deptRate + '%',
      arch: dm.filter(function (m) { return m.archived; }).length };
  });

  var deptRows = byDept.map(function (d) {
    return '<tr><td>' + esc(d.name) + '</td><td>' + d.n + ' 场</td><td>' + d.exp + ' 人</td><td>' + d.pre +
      ' 人次</td><td>' + d.rateText + '</td><td>' + d.arch + ' 份</td></tr>';
  }).join('');

  var meetRows = ms.map(function (m) {
    var st = meetStats(m);
    return '<tr><td>' + esc(m.date) + ' ' + esc(dayCN(m.date)) + '</td><td>' + esc((m.dept || 'wenti') === 'station' ? '全台' : deptName(m.dept)) +
      '</td><td>' + esc(m.title) + '</td><td>' + st.present + '/' + st.total + '（' + st.rateText + '）</td><td>' +
      (m.archived ? '已归档' : '未归档') + '</td></tr>';
  }).join('');

  return `
  <h1>电 视 台 ${esc(monthLabel(fromMonth))} 至 ${esc(monthLabel(toMonth))} 活 动 汇 总</h1>
  <div class="doc-no">统计区间 ${esc(sDate)} 至 ${esc(eDate)}　（三个部门合并统计）</div>
  <h2>一、总体数据</h2>
  <p>区间内活动 ${ms.length} 场（已结束 ${ended.length} 场），应到 ${totalExpected} 人次，实到 ${totalPresent} 人次，签到率 ${rateText}；归档纪要 ${archived} 份，迟到 ${lateTotal} 人次，缺勤 ${absentTotal} 人次，请假 ${leaveTotal} 人次；值班 ${dutyEnts.length} 天，未值日 ${dutyUndo} 人次。</p>
  <h2>二、分部门统计</h2>
  <table>
    <colgroup><col style="width:18%"><col style="width:14%"><col style="width:16%"><col style="width:16%"><col style="width:18%"><col style="width:18%"></colgroup>
    <tr><th>部门</th><th>活动场次</th><th>应到</th><th>实到</th><th>签到率</th><th>归档</th></tr>
    ${deptRows || '<tr><td colspan="6">（区间内没有活动）</td></tr>'}
  </table>
  <h2>三、活动清单</h2>
  <table>
    <colgroup><col style="width:13%"><col style="width:12%"><col style="width:37%"><col style="width:22%"><col style="width:16%"></colgroup>
    <tr><th>日期</th><th>范围</th><th>活动</th><th>签到</th><th>归档</th></tr>
    ${meetRows || '<tr><td colspan="5">（区间内没有活动）</td></tr>'}
  </table>
  <h2>四、出勤情况</h2>
  ${troubleSection(ms, sDate, eDate)}
  <h2>五、值日情况</h2>
  <p>区间内值班 ${dutyEnts.length} 天、未值日 ${dutyUndo} 人次。</p>
  ${dutyMissingTableHTML(dutyEnts)}
  <div class="sign">${orgLine()}</div>
  <div class="foot">数据来源：电视台全台版台账（三个部门合并）。</div>`;
}

function docHTML() {
  var body;
  if (repKind === 'minutes') {
    var m = meeting(repRef);
    body = m ? buildMinutes(m) : '<h1>暂无活动纪要</h1><p>还没有活动记录，先在「活动发起与管理」里建一场会。</p>';
  } else if (repKind === 'weekly') {
    body = buildWeekly(repRef, SCOPE);
  } else if (repKind === 'monthly') {
    body = buildMonthly(repRef, SCOPE);
  } else {
    body = buildRange(repFrom || todayISO().slice(0, 7), repTo || todayISO().slice(0, 7));
  }
  return body;
}
function printReport() {
  var d = document.getElementById('repDoc');
  if (!d) return;
  var el = document.getElementById('printDoc');
  el.innerHTML = '<div class="doc">' + d.innerHTML + '</div>';
  setTimeout(function () { window.print(); }, 60);
}
function printMinutes(mid) {
  repKind = 'minutes'; repRef = mid; go('/reports');
}
function printSignSheet(mid) {
  var m = meeting(mid);
  if (!m) return;
  var el = document.getElementById('printDoc');
  el.innerHTML = '<div class="doc">' + buildSignSheet(m) + '</div>';
  setTimeout(function () { window.print(); }, 60);
}
function buildDutySheet(startISO) {
  var wk = weekOf(startISO) || weekShell(startISO);
  var rows = weekDates(startISO).map(function (d) {
    var s = (wk.shifts || []).filter(function (x) { return x.date === d; })[0];
    var p = s && s.personId ? person(s.personId) : null;
    return '<tr><td>' + esc(md(d)) + ' ' + esc(dayCN(d)) + '</td>' +
      '<td>' + (p ? esc(p.name) : '未排') + '</td>' +
      '<td>' + (p ? esc(deptName(deptOfPerson(p))) : '—') + '</td>' +
      '<td style="height:32pt"></td><td></td></tr>';
  }).join('');
  return `
  <h1>电视台值班签到表</h1>
  <div class="doc-no">${esc(startISO)} — ${esc(addDays(startISO, 6))}　第 ${weekNo(startISO)} 周</div>
  <table>
    <colgroup><col style="width:18%"><col style="width:28%"><col style="width:14%"><col style="width:28%"><col style="width:12%"></colgroup>
    <tr><th>日期</th><th>值班人</th><th>部门</th><th>签到</th><th>备注</th></tr>
    ${rows}
  </table>
  <div class="sign">${orgLine()}</div>
  <div class="foot">请值班人现场签到；值日完成后由管理员按本表二次确认「已值日 / 未值日」。</div>`;
}
function printDutySheet(startISO) {
  var el = document.getElementById('printDoc');
  el.innerHTML = '<div class="doc">' + buildDutySheet(startISO) + '</div>';
  setTimeout(function () { window.print(); }, 60);
}
function printWeek(startISO) {
  closeModal();
  var el = document.getElementById('printDoc');
  el.innerHTML = '<div class="doc">' + (weekOf(startISO) ? buildWeekly(startISO, dept) : '') + '</div>';
  setTimeout(function () { window.print(); }, 60);
}
function downloadFile(name, text, mime) {
  var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
}
function repName() {
  var who = SCOPE === 'station' ? '全台' : deptName(SCOPE);
  var tail = repKind === 'minutes' ? (meeting(repRef) ? meeting(repRef).date + '_' + meeting(repRef).title : '活动纪要')
    : repKind === 'weekly' ? ('第' + weekNo(repRef) + '周工作报告')
    : repKind === 'monthly' ? (repRef + '_月度汇总')
    : (repFrom + '至' + repTo + '_活动汇总');
  return who + tail;
}
function downloadDoc() {
  var inner = docHTML();
  // 标签用拼接写法：部分手机浏览器会把脚本字符串里的 <style>/<head> 当成真的标签重写，
  // 会从中间把脚本截断，导致整块脚本语法错误、页面全白。
  var L = '<';
  var html = L + 'html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">' +
    L + 'head>' + L + 'meta charset="utf-8">' + L + 'style>@page{size:A4;margin:2cm}' +
    'body{font-family:"SimSun","Songti SC",serif;font-size:12pt;line-height:1.85}' +
    'h1{font-size:19pt;text-align:center;font-family:"SimHei",sans-serif}h2{font-size:13pt;border-bottom:1px solid #000;margin:14pt 0 6pt}' +
    'h3{font-size:12pt;margin:10pt 0 4pt}p{text-indent:2em;margin:0 0 7pt}' +
    'table{border-collapse:collapse;width:100%;font-size:10.5pt}th,td{border:1px solid #000;padding:4pt 6pt;text-align:left}' +
    'th{background:#F2F2F2}.doc-no{text-align:center;font-size:10pt}.sign{text-align:right;margin-top:18pt}.foot{font-size:9.5pt;border-top:1px solid #999;margin-top:12pt}' + L + '/style>' + L + '/head>' +
    L + 'body>' + inner + L + '/body>' + L + '/html>';
  downloadFile(repName() + '.doc', html, 'application/msword;charset=utf-8');
  toast('Word 文件已下载');
}
function downloadHTML() {
  var L = '<';
  var styles = L + 'style>body{max-width:820px;margin:36px auto;font-family:"Songti SC","SimSun",serif;font-size:16px;line-height:1.9;color:#111}' +
    'h1{font-size:24px;text-align:center;letter-spacing:.06em}h2{font-size:18px;border-bottom:1px solid #000;margin:20px 0 8px;padding-bottom:3px}' +
    'h3{font-size:16px;margin:12px 0 4px}p{margin:0 0 8px;text-indent:2em}' +
    'table{border-collapse:collapse;width:100%;font-size:14px;margin-bottom:10px}th,td{border:1px solid #333;padding:5px 8px;text-align:left;vertical-align:top}' +
    'th{background:#f2f2f2}.doc-no{text-align:center;font-size:14px;color:#444}.sign{text-align:right;margin-top:20px}.foot{font-size:12px;border-top:1px solid #999;margin-top:14px;padding-top:5px;color:#555}' + L + '/style>';
  downloadFile(repName() + '.html',
    L + '!DOCTYPE html>' + L + 'html lang="zh-CN">' + L + 'head>' + L + 'meta charset="utf-8">' + L + 'title>' + esc(repName()) + L + '/title>' + styles +
    L + '/head>' + L + 'body>' + docHTML() + L + '/body>' + L + '/html>', 'text/html;charset=utf-8');
  toast('HTML 文件已下载');
}
function copyReport() {
  var d = document.getElementById('repDoc');
  if (!d) return;
  copyText(htmlToText(d.innerHTML), '全文已复制，可直接粘贴');
}
function htmlToText(html) {
  return html.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/tr>/g, '\n')
    .replace(/<\/p>|<\/h1>|<\/h2>|<\/h3>|<\/li>|<\/div>/g, '\n')
    .replace(/<\/td>|<\/th>/g, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n\s*\n\s*\n/g, '\n\n').trim();
}

/* =========================================================
   13. 人员与设置
   ========================================================= */

/* =========================================================
   6.6 申请上报历史：成员端提交，这里只保留已处理记录
   ========================================================= */
function swapPending() { return (DB.swaps || []).filter(function (x) { return x.status === '待审批'; }); }
function reportPending() { return (DB.reports || []).filter(function (x) { return x.status !== '处理完成'; }); }

function findShift(date) {
  var wk = null, sh = null;
  ((DB.duty && DB.duty.weeks) || []).forEach(function (w) {
    (w.shifts || []).forEach(function (x) { if (x.date === date) { wk = w; sh = x; } });
  });
  return { week: wk, shift: sh };
}

function viewInbox() {
  var sw = (DB.swaps || []).filter(inScopeRec).filter(function (x) { return x.status !== '待审批'; }).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  var rp = (DB.reports || []).filter(inScopeRec).filter(function (x) { return x.status === '处理完成'; }).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });

  var narrowMode = narrow();
  var swCards = sw.length ? sw.map(function (x) {
    var cls = x.status === '已通过' ? 'ok' : x.status === '已驳回' ? '' : 'warn';
    var acts = x.status === '待审批'
      ? '<div class="mcard-a"><button class="btn btn--sm btn--primary" onclick="openApproveSwap(\'' + x.id + '\')">通过</button>' +
        '<button class="btn btn--sm" onclick="openRejectSwap(\'' + x.id + '\')">驳回</button></div>'
      : (x.reply ? '<div class="mcard-m">' + esc(x.reply) + '</div>' : '');
    return '<div class="mcard"><div class="mcard-t"><b>' + pWho(x.personId) + '</b>' + chip(cls, x.status || '待审批') + '</div>' +
      '<div class="mcard-m">' + esc(x.date) + '　提交 ' + esc((x.at || '').slice(5, 16)) + '</div>' +
      (x.reason ? '<div class="mcard-m">' + esc(x.reason) + '</div>' : '') + acts + '</div>';
  }).join('') : '<div class="hintline">还没有已处理的调班申请</div>';

  var rpCards = rp.length ? rp.map(function (x) {
    var cls = x.status === '处理完成' ? 'ok' : x.status === '处理中' ? 'brand' : 'warn';
    return '<div class="mcard mcard--report">' +
      '<div class="mcard-h"><span class="mcard-who">' + esc(pName(x.personId)) + '</span>' +
      '<span class="mcard-when">' + esc((x.at || '').slice(5, 16)) + '</span>' +
      pTags(x.personId) + chip(cls, x.status || '未处理') + '</div>' +
      '<div class="mcard-b"><div>' + esc(x.text) + '</div>' +
      (x.reply ? '<div>备注：' + esc(x.reply) + '</div>' : '') + '</div>' +
      '<button class="btn btn--sm mcard-side" onclick="openHandleReport(\'' + x.id + '\')">' +
      (x.status === '处理完成' ? '改备注' : '处理') + '</button></div>';
  }).join('') : '<div class="hintline">还没有已完成的异常上报</div>';

  var swRows = sw.length ? sw.map(function (x) {
    var cls = x.status === '已通过' ? 'ok' : '已驳回' ? '' : 'warn';
    return '<tr><td class="num">' + esc(x.date.slice(5)) + '</td><td>' + pWho(x.personId) + '</td>' +
      '<td>' + (x.reason ? esc(x.reason) : '<span class="muted">没写原因</span>') + '</td>' +
      '<td class="num muted">' + esc((x.at || '').slice(5, 16)) + '</td>' +
      '<td>' + chip(cls, x.status || '已处理') + '</td><td><span class="muted" style="font-size:12px">' + (x.reply ? esc(x.reply) : '已处理') + '</span></td></tr>';
  }).join('') : '<tr><td colspan="6" class="empty">还没有已处理的调班申请</td></tr>';

  var rpRows = rp.length ? rp.map(function (x) {
    return '<tr><td>' + pWho(x.personId) + '</td>' +
      '<td class="num muted">' + esc((x.at || '').slice(5, 16)) + '</td>' +
      '<td>' + esc(x.text) + '</td>' +
      '<td>' + chip('ok', '处理完成') + (x.reply ? '<br><span class="muted" style="font-size:12px">' + esc(x.reply) + '</span>' : '') + '</td><td style="white-space:nowrap"><button class="btn btn--sm" onclick="openHandleReport(\'' + x.id + '\')">改备注</button></td></tr>';
  }).join('') : '<tr><td colspan="5" class="empty">还没有已完成的异常上报</td></tr>';

  return `
  <div class="ph">
    <div><h1>申请上报</h1></div>
  </div>

  ${pendingBlock()}

  <div class="sec-title"><h2>申请调班历史</h2><span>共 ${sw.length} 条</span></div>
  <div class="panel"><div class="panel-b" style="padding:0">
    ${narrowMode ? swCards : `<div class="tbl-wrap"><table class="tbl" style="table-layout:fixed">
      <colgroup><col style="width:12%"><col style="width:16%"><col style="width:34%"><col style="width:14%"><col style="width:10%"><col style="width:14%"></colgroup>
      <thead><tr><th>日期</th><th>申请人</th><th>事由</th><th>提交</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>${swRows}</tbody>
    </table></div>`}
  </div></div>

  <div class="sec-title"><h2>异常上报（已完成）</h2><span>共 ${rp.length} 条</span></div>
  <div class="panel"><div class="panel-b" style="padding:0">
    ${narrowMode ? rpCards : `<div class="tbl-wrap"><table class="tbl" style="table-layout:fixed">
      <colgroup><col style="width:16%"><col style="width:14%"><col style="width:46%"><col style="width:11%"><col style="width:13%"></colgroup>
      <thead><tr><th>提交人</th><th>时间</th><th>内容</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>${rpRows}</tbody>
    </table></div>`}
  </div></div>`;
}


function openApproveSwap(id) {
  var sw = (DB.swaps || []).filter(function (x) { return x.id === id; })[0];
  if (!sw) return;
  if (SCOPE !== 'station' && deptOfPerson(person(sw.personId)) !== SCOPE) { toast('只能处理本部门的调班'); return; }
  var fromP = person(sw.personId);
  var swDept = (fromP && fromP.dept) || 'wenti';
  var others = (DB.people || []).filter(function (p) {
    return p.active && p.role === '干事' && (p.dept || 'wenti') === swDept && p.id !== sw.personId;
  });
  modal('通过调班申请',
    '<div class="hintline" style="margin-bottom:12px">' + esc(sw.date) + ' 原本是 ' + pWho(sw.personId) + ' 的班' +
    (sw.reason ? '<br>' + esc(sw.reason) : '') + '</div>' +
    '<div class="field"><label for="sw-mode">这一天怎么处理</label><select class="inp" id="sw-mode">' +
    '<option value="clear">先留空，之后再排</option><option value="give">改给别人</option></select></div>' +
    '<div class="field" style="margin-top:11px"><label for="sw-to">接替的干事</label><select class="inp" id="sw-to">' +
    (others.length ? others.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + '</option>'; }).join('') : '<option value="">没有别的干事</option>') +
    '</select></div>' +
    '<div class="field" style="margin-top:11px"><label for="sw-reply">回复给申请人（选填）</label>' +
    '<input class="inp" id="sw-reply" placeholder="如：已改为成员P5，谢谢提前说"></div>',
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doApproveSwap(\'' + id + '\')">确认通过</button>');
}

function doApproveSwap(id) {
  var sw = (DB.swaps || []).filter(function (x) { return x.id === id; })[0];
  if (!sw) return;
  if (SCOPE !== 'station' && deptOfPerson(person(sw.personId)) !== SCOPE) { toast('只能处理本部门的调班'); return; }
  var mode = val('sw-mode'), to = val('sw-to'), reply = val('sw-reply');
  var f = findShift(sw.date);
  if (!f.shift) { toast('轮值表里找不到这一天'); return; }
  if (mode === 'give') {
    if (!to) { toast('没有可选的接替人'); return; }
    f.shift.personId = to;
    sw.toId = to;
    sw.reply = reply || ('已改给 ' + pName(to));
  } else {
    f.shift.personId = '';
    sw.toId = '';
    sw.reply = reply || '已留空，之后补排';
  }
  sw.status = '已通过';
  sw.handledAt = nowStamp();
  logAct('通过调班申请：' + pName(sw.personId) + ' ' + sw.date);
  save('已通过，成员那边能看到');
  closeModal(); render();
}

function openRejectSwap(id) {
  var sw = (DB.swaps || []).filter(function (x) { return x.id === id; })[0];
  if (!sw) return;
  if (SCOPE !== 'station' && deptOfPerson(person(sw.personId)) !== SCOPE) { toast('只能处理本部门的调班'); return; }
  modal('驳回调班申请',
    '<div class="field"><label for="rj-reply">理由（成员能看到）</label><input class="inp" id="rj-reply" placeholder="如：这一天只有你能到"></div>',
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--danger" onclick="doRejectSwap(\'' + id + '\')">确认驳回</button>');
}

function doRejectSwap(id) {
  var sw = (DB.swaps || []).filter(function (x) { return x.id === id; })[0];
  if (!sw) return;
  if (SCOPE !== 'station' && deptOfPerson(person(sw.personId)) !== SCOPE) { toast('只能处理本部门的调班'); return; }
  sw.status = '已驳回';
  sw.reply = val('rj-reply');
  sw.handledAt = nowStamp();
  save('已驳回');
  closeModal(); render();
}

function openHandleReport(id) {
  var rp = (DB.reports || []).filter(function (x) { return x.id === id; })[0];
  if (!rp) return;
  var states = ['未处理', '处理中', '处理完成'];
  modal('处理上报',
    '<div class="hintline" style="margin-bottom:12px">' + esc(rp.name || pName(rp.personId)) + '　' + esc(rp.at) + '<br>' + esc(rp.text) + '</div>' +
    '<div class="field"><label for="hr-status">状态</label><select class="inp" id="hr-status">' +
    states.map(function (k) { return '<option' + ((rp.status || '未处理') === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') +
    '</select></div>' +
    '<div class="field" style="margin-top:11px"><label for="hr-reply">备注</label><textarea class="inp" id="hr-reply" rows="3">' + esc(rp.reply || '') + '</textarea></div>',
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doHandleReport(\'' + id + '\')">保存</button>');
}

function doHandleReport(id) {
  var rp = (DB.reports || []).filter(function (x) { return x.id === id; })[0];
  if (!rp) return;
  rp.status = val('hr-status') || '未处理';
  rp.reply = val('hr-reply');
  rp.handledAt = nowStamp();
  save('已保存');
  closeModal(); render();
}

function upcomingBlock() {
  var now = Date.now();
  var list = (DB.meetings || []).filter(function (m) {
    if (m.archived) return false;
    var d = m.dept || 'wenti';
    if (SCOPE !== 'station' && d !== SCOPE && d !== 'station') return false;
    var day = m.endDate || m.date || '';
    var en = (m.end || m.start || '23:59').slice(0, 5);
    var t = new Date(day + 'T' + en + ':00').getTime();
    if (isNaN(t)) return true;
    return t >= now;
  }).sort(function (a, b) {
    var ka = (a.date || '') + ' ' + (a.start || '');
    var kb = (b.date || '') + ' ' + (b.start || '');
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  var rows = list.length ? list.map(function (m) {
    var ph = meetPhase(m);
    var d = m.dept || 'wenti';
    var when = pollTimePending(m) ? '—' : esc(m.date) + ' ' + esc(dayCN(m.date)) + '　' + esc(m.start) + '–' + esc(m.end) +
      (m.endDate && m.endDate !== m.date ? '（' + esc(m.endDate) + ' ' + esc(dayCN(m.endDate)) + ' 结束）' : '');
    var host = '主持：' + esc(pName(m.host));
    var place = m.place ? '<span class="mcard-place">' + esc(m.place) + '</span>' : '';
    return '<div class="mcard mcard--upcoming' + (ph.label === '进行中' ? ' mcard--live' : '') + '" onclick="go(\'/meet/' + m.id + '\')" style="cursor:pointer">' +
      '<div class="mcard-t mcard-t--meet mcard-t--upcoming">' +
      '<div class="mcard-line mcard-line--when">' +
      '<span class="mcard-when">' + when + '</span>' +
      '<span class="mcard-host">' + host + '</span>' +
      place + '</div>' +
      '<div class="mcard-line mcard-line--title">' +
      '<b class="mcard-title">' + esc(m.title) + '</b>' +
      '<span class="mcard-t-tags">' + chip(ph.kind, ph.label) +
      (m.type ? chip('', m.type) : '') + (d === 'station' ? '<span class="chip chip--ok">全台</span>' : '<span class="chip">' + esc(deptName(d)) + '</span>') + '</span></div>' +
      '</div></div>';
  }).join('') : '<div class="empty" style="padding:18px 0"><b>现在没有正在进行或待开始的活动</b></div>';
  return '<div class="sec-title"><h2>进行中与未来活动</h2><span>' + list.length + ' 场</span></div>' +
    '<div class="panel"><div class="panel-b" style="padding:0">' + rows + '</div></div>';
}

function viewAdmin() {
  var ppl = scopePeople();
  var size = 0;
  try { size = (JSON.stringify(DB).length / 1024).toFixed(1); } catch (e) { size = '—'; }

  var pCards = ppl.map(function (p) {
    return '<div class="mcard"><div class="mcard-t"><b>' + esc(p.name) + pTags(p.id) + '</b>' +
      chip(p.active ? 'ok' : '', p.active ? '在岗' : '停用') + '</div>' +
      '<div class="mcard-m">' + (isChief(p) ? '' : esc(deptName(p.dept || 'wenti')) + '　') + esc(p.role || '干事') +
      (p.group ? '　' + esc(p.group) : '') + (p.sid ? '　' + esc(p.sid) : '') + (p.phone ? '　' + esc(p.phone) : '') + '</div>' +
      '<div class="mcard-a"><button class="btn btn--sm" onclick="openPersonStats(\'' + p.id + '\')">具体参与情况</button>' +
      '<button class="btn btn--sm" onclick="openPerson(\'' + p.id + '\')">编辑</button>' +
      '<button class="btn btn--sm" onclick="togglePerson(\'' + p.id + '\')">' + (p.active ? '停用' : '启用') + '</button>' +
      '<button class="btn--link" onclick="delPerson(\'' + p.id + '\')">删除</button></div></div>';
  }).join('');

  var pRows = ppl.map(function (p) {
    return `<tr>
      <td>${who(p.id)}</td>
      <td>${esc(p.group || '')}</td>
      <td class="num muted">${esc(p.sid || '')}${p.phone ? '<br><span class="muted">' + esc(p.phone) + '</span>' : ''}</td>
      <td>${p.active ? chip('ok', '在岗') : chip('', '停用')}</td>
      <td style="white-space:nowrap">
        <button class="btn btn--sm" onclick="openPersonStats('${p.id}')">具体参与情况</button>
        <button class="btn btn--sm" onclick="openPerson('${p.id}')">编辑</button>
        <button class="btn btn--sm" onclick="togglePerson('${p.id}')">${p.active ? '停用' : '启用'}</button>
        <button class="btn--link" onclick="delPerson('${p.id}')">删除</button>
      </td></tr>`;
  }).join('');

  return `
  <div class="ph">
    <div><h1>人员与设置</h1></div>
  </div>

  <div class="panel">
    <div class="panel-h"><h3>部门信息</h3><span class="hint">出现在所有报告落款</span></div>
    <div class="panel-b">
      <div class="frow">
        <div class="field"><label for="og-org">部门全称</label><input class="inp" id="og-org" value="${esc(deptMeta(SCOPE).org || '')}"></div>
        <div class="field"><label for="og-contact">办公地点 / 联系方式</label><input class="inp" id="og-contact" value="${esc(deptMeta(SCOPE).contact || '')}"></div>
      </div>
      <div class="codebar" style="margin-top:12px"><button class="btn btn--primary" onclick="saveOrg()">保存部门信息</button></div>
    </div>
  </div>

  <div class="sec-title"><h2>人员</h2><span style="display:flex;align-items:center;gap:12px"><button class="btn btn--sm" onclick="openInactive()">停用名单 ${inactivePeople().length}</button><button class="btn btn--sm btn--primary" onclick="openPerson('')">＋ 添加人员</button></span></div>
  <div class="panel"><div class="panel-b" style="padding:0">
    ${narrow() ? (pCards || '<div class="hintline">还没有人员</div>') : `<div class="tbl-wrap"><table class="tbl">
    <colgroup><col style="width:24%"><col style="width:14%"><col style="width:22%"><col style="width:11%"><col style="width:29%"></colgroup>
    <thead><tr><th>姓名</th><th>年级／组别</th><th>学号 / 电话</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>${pRows || '<tr><td colspan="5" class="empty"><b>还没有人员</b>点上面的「＋ 添加人员」</td></tr>'}</tbody></table></div>`}
  </div></div>

  <div class="sec-title"><h2>操作日志</h2><span>${(DB.logs || []).length} 条</span></div>
  <div class="panel"><div class="panel-b tight"><div class="tbl-wrap" style="max-height:320px;overflow:auto"><table class="tbl">
    <colgroup><col style="width:34%"><col style="width:66%"></colgroup>
    <tbody>${(DB.logs || []).slice(0, 60).map(function (l) {
      return '<tr><td class="num muted" style="white-space:nowrap">' + esc(l.at) + '　<span>设备 ' + esc(l.device || '—') + '</span></td><td>' + esc(l.action) + '</td></tr>';
    }).join('') || '<tr><td colspan="2" class="empty">暂无日志</td></tr>'}</tbody>
  </table></div></div></div>`;
}

function pExpected(m, id) {
  return (m.expected || []).some(function (x) { return (typeof x === 'string' ? x : x.id) === id; });
}

function nameFromReply(text) {
  var best = null;
  (DB.people || []).forEach(function (p) {
    if (text && p.name && text.indexOf(p.name) >= 0 && (!best || p.name.length > best.name.length)) best = p;
  });
  return best ? best.id : '';
}

function personStats(id) {
  var out = { need: 0, attend: 0, late: 0, leave: 0, miss: 0, dutyTotal: 0, done: 0, gain: 0, loss: 0 };
  var doneKeys = {};

  // 出勤只算已结束的活动；迟到算到，请假与缺勤不算
  (DB.meetings || []).forEach(function (m) {
    if (!pExpected(m, id)) return;
    if (meetPhase(m).label !== '已结束') return;
    var a = (m.attendance || {})[id] || 'absent';
    // 请假的活动不算「需要参加」，但仍单独记一次请假
    if (a === 'leave') { out.leave++; return; }
    out.need++;
    if (a === 'present') out.attend++;
    else if (a === 'late') { out.attend++; out.late++; }
    else out.miss++;
  });

  // 排班按当前值班人统计，调班后的增减已经体现在这份数据里
  ((DB.duty && DB.duty.weeks) || []).forEach(function (w) {
    (w.shifts || []).forEach(function (sh) {
      if (sh.personId === id) out.dutyTotal++;
    });
    (w.swaps || []).forEach(function (sw) {
      if (sw.status !== '已确认') return;
      if (sw.toId === id) out.gain++;
      if (sw.fromId === id) out.loss++;
    });
    (w.shifts || []).forEach(function (sh) {
      if (sh.personId !== id) return;
      if (dutyResult(w, sh) !== 'done') return;
      var key = sh.id || (sh.date + '|' + id);
      if (!doneKeys[key]) { doneKeys[key] = 1; out.done++; }
    });
  });

  // 成员申请通过的调班：原值班人减一，接替人加一
  (DB.swaps || []).forEach(function (sw) {
    if (sw.status !== '已通过') return;
    if (sw.personId === id) out.loss++;
    var to = sw.toId || nameFromReply(sw.reply);
    if (to === id) out.gain++;
  });

  return out;
}

function openPersonStats(id) {
  var p = person(id);
  if (!p) return;
  var st = personStats(id);
  var ar = st.need ? Math.round(st.attend * 100 / st.need) : 0;
  var dr = st.dutyTotal ? Math.round(st.done * 100 / st.dutyTotal) : 0;
  modal('具体参与情况 · ' + esc(p.name), `
    <div class="stats">
      <div class="stat"><div class="k">出勤次数 / 应出勤次数</div>
        <div class="v">${st.attend}<small>/ ${st.need} 次</small></div>
        <div class="hintline">出勤率 ${ar}%</div></div>
      <div class="stat"><div class="k">已完成值日 / 排班</div>
        <div class="v">${st.done}<small>/ ${st.dutyTotal} 次</small></div>
        <div class="hintline">完成率 ${dr}%</div></div>
    </div>
    <dl class="kv" style="margin-top:14px">
      <dt>出勤明细</dt><dd>迟到 ${st.late} 次　请假 ${st.leave} 次　缺勤 ${st.miss} 次</dd>
      <dt>换班调整</dt><dd>接替 +${st.gain} 次　让出 −${st.loss} 次（已计入排班）</dd>
    </dl>`,
    '<button class="btn" onclick="closeModal()">关闭</button>');
}

function openImport() {
  modal('从文体部工作台导入', `
    <div class="field"><label for="im-src">旧站地址</label><input class="inp" id="im-src" value="https://xqd-tv-culture-and-sports.pages.dev"></div>
    <div class="field" style="margin-top:11px"><label for="im-key">旧站管理员口令</label><input class="inp" id="im-key" type="password" placeholder="旧站那个口令，只在这台服务器上用"></div>
    <div class="field" style="margin-top:11px"><label for="im-mode">导入方式</label><select class="inp" id="im-mode">
      <option value="merge">合并：本站已有的人员/活动留着，旧站的新东西补进来</option>
      <option value="replace">覆盖：整份换成旧站的数据</option></select></div>
    <div class="hintline" style="margin-top:10px">旧站补进来的人和活动都算「文体部」。导入完回首页刷新一下就能看到。</div>`,
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="doImport()">开始导入</button>');
}

function doImport() {
  var src = val('im-src'), key = val('im-key'), mode = val('im-mode') || 'merge';
  if (!src) { toast('先填旧站地址'); return; }
  if (!key) { toast('先填旧站口令'); return; }
  var btn = document.querySelector('.modal .btn--primary');
  if (btn) { btn.disabled = true; btn.textContent = '正在导入…'; }
  fetch('/api/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': ADMIN },
    body: JSON.stringify({ source: src, adminKey: key, mode: mode })
  }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j.ok) throw new Error(j.error || '导入失败');
    return cloudGet().then(function (r) {
      return r.json().then(function (x) {
        if (!x.state) throw new Error('导入后没读到数据');
        DB = x.state;
        normDB();
        closeModal();
        render();
        toast('导入完成：新增 ' + (j.addedPeople || 0) + ' 人、' + (j.addedMeetings || 0) + ' 场活动');
      });
    });
  }).catch(function (e) {
    var b = document.querySelector('.modal .btn--primary');
    if (b) { b.disabled = false; b.textContent = '开始导入'; }
    toast(e.message || '导入失败');
  });
}

function saveOrg() {
  var dm = deptMeta(SCOPE);
  dm.org = val('og-org');
  dm.contact = val('og-contact');
  if (SCOPE === 'wenti') { DB.meta.org = dm.org; DB.meta.contact = dm.contact; }
  logAct('更新部门信息');
  save('部门信息已保存');
  render();
}
function openPerson(id) {
  var p = (DB.people || []).filter(function (x) { return x.id === id; })[0] ||
    { name: '', role: '干事', group: '', phone: '', sid: '', active: true };
  modal(id ? '编辑人员' : '添加人员', `
    <div class="frow">
      <div class="field"><label for="pe-name">姓名</label><input class="inp" id="pe-name" value="${esc(p.name)}"></div>
      <div class="field"><label for="pe-role">职务</label><select class="inp" id="pe-role" onchange="onPersonRoleChange()">
        ${['台长', '部长', '副部长', '干事'].map(function (r) { return '<option' + (p.role === r ? ' selected' : '') + '>' + r + '</option>'; }).join('')}
      </select></div>
    </div>
    <div class="frow" style="margin-top:11px">
      <div class="field"><label for="pe-group">年级／组别</label><input class="inp" id="pe-group" value="${esc(p.group)}" placeholder="如：2025级、器材组"></div>
      <div class="field"><label for="pe-sid">学号</label><input class="inp" id="pe-sid" value="${esc(p.sid)}"></div>
    </div>
    <div class="frow" style="margin-top:11px">
      <div class="field" id="pe-dept-wrap"><label for="pe-dept">部门归属</label><select class="inp" id="pe-dept">
        ${DEPTS.filter(function (d) { return d.id !== 'station'; }).map(function (d) {
          var on = !isChief(p) && (p.dept || 'wenti') === d.id;
          return '<option value="' + d.id + '"' + (on ? ' selected' : '') + '>' + d.name + '</option>';
        }).join('')}
      </select></div>
      <div class="field"><label for="pe-phone">手机号（选填）</label><input class="inp" id="pe-phone" value="${esc(p.phone)}" placeholder="可以空着"></div>
    </div>
    <div class="checkline" style="margin-top:12px"><label><input type="checkbox" id="pe-active"${p.active ? ' checked' : ''}> 在岗（参与排班与签到名单）</label></div>`,
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--primary" onclick="savePerson(\'' + id + '\')">保存</button>');
  onPersonRoleChange();
}
function onPersonRoleChange() {
  var role = val('pe-role'), wrap = document.getElementById('pe-dept-wrap');
  if (wrap) wrap.hidden = /台长/.test(role || '');
}
function savePerson(id) {
  var name = val('pe-name');
  if (!name) { toast('姓名不能空'); return; }
  DB.people = DB.people || [];
  var curDept = id ? ((DB.people.filter(function (x) { return x.id === id; })[0] || {}).dept || 'wenti') : SCOPE;
  var role = val('pe-role');
  var chosenDept = val('pe-dept') || curDept;
  if (/台长/.test(role)) chosenDept = '';
  else if (!chosenDept || chosenDept === 'chief' || chosenDept === 'station') chosenDept = SCOPE === 'station' ? 'wenti' : SCOPE;
  var data = {
    name: name, role: role, group: val('pe-group'), phone: val('pe-phone'), sid: val('pe-sid'),
    active: pick('pe-active'),
    dept: chosenDept
  };
  if (id) {
    var p = DB.people.filter(function (x) { return x.id === id; })[0];
    Object.keys(data).forEach(function (k) { p[k] = data[k]; });
  } else {
    DB.people.push(Object.assign({ id: uid('p') }, data));
  }
  logAct((id ? '编辑人员：' : '添加人员：') + name);
  save('人员已保存');
  closeModal(); render();
}
function inactivePeople() {
  var ppl = (DB.people || []).filter(function (p) { return p.active === false; });
  if (SCOPE === 'station') return ppl;
  return ppl.filter(function (p) { return (p.dept || 'wenti') === SCOPE || isChief(p); });
}
function openInactive() {
  var ppl = inactivePeople();
  var rows = ppl.map(function (p) {
    return '<div class="ickrow"><div class="ickmain"><b>' + esc(p.name) + pTags(p.id) + '</b>' +
      '<div class="hintline">' + esc(deptName(p.dept || 'wenti')) +
      (p.group ? '　' + esc(p.group) : '') + (p.sid ? '　' + esc(p.sid) : '') + (p.phone ? '　' + esc(p.phone) : '') + '</div></div>' +
      '<div class="ickacts"><button class="btn btn--sm" onclick="restorePerson(\'' + p.id + '\')">恢复在岗</button>' +
      '<button class="btn--link" onclick="delPerson(\'' + p.id + '\',true)">删除</button></div></div>';
  }).join('');
  modal('停用名单（' + ppl.length + ' 人）',
    rows ? '<div class="icklist">' + rows + '</div><div class="hintline" style="margin-top:10px">停用的人不参与应到、排班和候选名单；恢复后立刻回到名单里。</div>'
      : '<div class="empty"><b>没有停用的人</b>人员页里点「停用」会进到这里</div>',
    '<button class="btn" onclick="closeModal()">关闭</button>');
}
function restorePerson(id) {
  var p = person(id);
  p.active = true;
  p.updatedAt = nowStamp();
  save(p.name + ' 已恢复在岗');
  render();
  openInactive();
}
function togglePerson(id) {
  var p = DB.people.filter(function (x) { return x.id === id; })[0];
  p.active = !p.active;
  save(p.name + (p.active ? ' 已启用' : ' 已停用'));
  render();
}
function delPerson(id, fromInactive) {
  var p = person(id);
  modal('删除人员', '<div class="hintline">删除后不再出现在名单里。</div>',
    '<button class="btn" onclick="closeModal()">取消</button><button class="btn btn--danger" onclick="doDelPerson(\'' + id + '\',' + (fromInactive ? 'true' : 'false') + ')">确认删除</button>');
}
function doDelPerson(id, fromInactive) {
  DB.people = DB.people.filter(function (x) { return x.id !== id; });
  save('人员已删除');
  closeModal();
  if (fromInactive) { render(); openInactive(); return; }
  render();
}
window.addEventListener('hashchange', render);
bindNav();

var signLiveTimer = null;
function signLiveTick() {
  if (document.hidden || !ADMIN || !CLOUD || !DB) return;
  if ((PARTS[0] || '') !== 'meet' || !PARTS[1] || meetTab !== 'sign') return;
  var mask = document.getElementById('mask');
  if (mask && mask.classList.contains('on')) return;
  var id = PARTS[1];
  fetch('/api/state', { headers: adminHeaders(), cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      if (!j) return;
      if (checkBuild(j.build)) return;
      if (!j.state || !j.state.meetings) return;
      stampAdminRefresh();
      var sm = j.state.meetings.filter(function (x) { return x.id === id; })[0];
      var m = meeting(id);
      if (!sm || !m) return;
      var before = JSON.stringify([m.attendance || {}, m.signAt || {}, m.expected || [], !!m.archived]);
      m.attendance = sm.attendance || {};
      m.signAt = sm.signAt || {};
      m.expected = sm.expected || m.expected || [];
      m.archived = !!sm.archived;
      var after = JSON.stringify([m.attendance, m.signAt, m.expected, !!m.archived]);
      if (after === before) return;
      var y = window.scrollY;
      render();
      window.scrollTo(0, y);
    }).catch(function () { });
}
if (!signLiveTimer) signLiveTimer = setInterval(signLiveTick, 30000);

var autoRefreshTimer = null, lastCloudSig = '';
function cloudStateSig(s) {
  try { return JSON.stringify(s); } catch (e) { return ''; }
}
function refreshBlocked() {
  if (document.hidden) return true;
  if (document.querySelector('.mask.on')) return true;
  var ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return true;
  // 人员与设置页有未保存的输入，不在这一页自动重绘
  if (String(location.hash || '').indexOf('#/admin') === 0) return true;
  return false;
}
function autoRefreshTick() {
  if (!CLOUD || !ADMIN || !DB || refreshBlocked()) return;
  if (checkAdminExpiry()) return;
  cloudGet().then(function (r) {
    if (r.status === 401) { lockOut('登录已失效，请重新进入'); return null; }
    if (!r.ok) return null;
    return r.json();
  }).then(function (j) {
    if (!j) return;
    if (checkBuild(j.build)) return;
    if (!j.state) return;
    var sig = cloudStateSig(j.state);
    if (sig === lastCloudSig) return;
    var y = window.scrollY;
    DB = j.state;
    normDB();
    lastCloudSig = sig;
    render();
    window.scrollTo(0, y);
  }).catch(function () { });
}
function startAutoRefresh() {
  if (!CLOUD) return;
  scheduleAdminExpiry();
  if (autoRefreshTimer) return;
  autoRefreshTimer = setInterval(autoRefreshTick, 60000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) autoRefreshTick();
  });
}
var buildTimer = null;
function adminBuildTick() {
  if (!CLOUD || !ADMIN_TOKEN || document.hidden) return;
  if (document.querySelector('.mask.on')) return;
  var ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
  fetch('/api/health', { cache: 'no-store' }).then(function (r) {
    return r.ok ? r.json() : null;
  }).then(function (j) {
    if (j && j.build) checkBuild(j.build);
  }).catch(function () { });
}
if (!buildTimer) buildTimer = setInterval(adminBuildTick, 60000);
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) adminBuildTick();
});
function adminDeviceId() {
  if (ADMIN_DEVICE) return ADMIN_DEVICE;
  try { ADMIN_DEVICE = localStorage.getItem(KEY_ADMIN_DEVICE) || ''; } catch (e) { }
  if (!ADMIN_DEVICE) {
    var bytes = new Uint8Array(8);
    var hex = '';
    if (window.crypto && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
      for (var i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    } else {
      hex = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
    ADMIN_DEVICE = 'dev_' + hex;
    try { localStorage.setItem(KEY_ADMIN_DEVICE, ADMIN_DEVICE); } catch (e) { }
  }
  return ADMIN_DEVICE;
}
function adminHeaders(extra) {
  var h = extra || {};
  if (ADMIN_TOKEN) h['x-admin-token'] = ADMIN_TOKEN;
  else if (ADMIN) h['x-admin-key'] = ADMIN;
  return h;
}
function adminLogin(manual) {
  return fetch('/api/admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': ADMIN },
    body: JSON.stringify({ token: ADMIN_TOKEN || '', device: adminDeviceId(), manual: !!manual })
  }).then(function (r) {
    return r.text().then(function (t) {
      var j = {};
      try { j = JSON.parse(t) || {}; } catch (e) { }
      if (!r.ok) {
        var msg = j.error || ('HTTP ' + r.status);
        if (r.status === 401 && j.code !== 'session') msg = '口令不对（口令是另设的，不是旧站那个；别带空格和大小写差异）';
        throw new Error(msg);
      }
      return j;
    });
  }).then(function (j) {
    if (!j.token) throw new Error('登录接口没有返回会话');
    ADMIN_TOKEN = j.token;
    ADMIN_EVICTED = !!j.evicted;
    if (j.expiresAt) applyAdminExpiry(j.expiresAt);
    try { localStorage.setItem(KEY_ADMIN_TOKEN, ADMIN_TOKEN); } catch (e) { }
    // 先记住口令，版本变化触发重载后还能用原设备令牌自动恢复登录
    try { localStorage.setItem(KEY_ADMIN, ADMIN); } catch (e) { }
    return j;
  });
}
function cloudGet() {
  return fetch('/api/state', { headers: adminHeaders(), cache: 'no-store' }).then(function (r) {
    if (r.ok) stampAdminRefresh();
    return r;
  });
}
function cloudPut() {
  return fetch('/api/state', {
    method: 'PUT',
    headers: adminHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ state: DB })
  });
}
function persist() {
  if (CLOUD) { save(''); return; }
  try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { }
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
function showBusySpin() {
  var el = document.getElementById('busySpin');
  if (!el) {
    el = document.createElement('div');
    el.id = 'busySpin';
    el.className = 'busy-pill';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', '正在加载');
    el.innerHTML = '<span class="spinner"></span>';
    document.body.appendChild(el);
  }
  el.classList.add('on');
}
function hideBusySpin() {
  var el = document.getElementById('busySpin');
  if (el) el.classList.remove('on');
}
function hideBootSkeleton() {
  var el = document.getElementById('bootSkel');
  if (el) el.classList.remove('on');
  document.documentElement.classList.remove('boot-start');
}
function leaveLogin(to) {
  if (leaveLogin._busy) return;
  leaveLogin._busy = true;
  saveAuraSnapshot();
  var card = document.querySelector('.loginp');
  var dest = to === 'member' ? '/' : '/admin';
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
window.goMember = function () { leaveLogin('member'); };
function playLoginFlip(selector) {
  try {
    var raw = sessionStorage.getItem(FLIP_KEY);
    if (!raw) return;
    var d = JSON.parse(raw);
    sessionStorage.removeItem(FLIP_KEY);
    if (!d || d.to !== 'admin' || !d.ts || Date.now() - d.ts > 20000) return;
  } catch (e) { return; }
  if (prefersReducedMotion()) return;
  var el = document.querySelector(selector);
  if (!el) return;
  el.classList.add('flip-card', 'flip-in');
  var done = function () { el.classList.remove('flip-card', 'flip-in'); };
  el.addEventListener('animationend', function (e) { if (e.target === el) done(); });
  setTimeout(done, 480);
}
function unlockScreen(msg) {
  if (CLOUD && location.pathname.indexOf('/preview') !== 0) {
    try { if (msg) sessionStorage.setItem('wtb_login_msg', msg); } catch (e) { }
    location.replace('/login?role=admin');
    return;
  }
  hideBootSkeleton();
  ensureLoginAura();
  var rail = document.querySelector('.rail');
  if (rail) rail.classList.add('rail--locked');
  document.getElementById('nav').innerHTML = '';
  var app = document.getElementById('app');
  var early = app.querySelector('.loginp[data-early]');
  if (!early) {
    app.innerHTML = `
  <div class="loginp">
    <div class="loginp-head">
      <svg class="loginp-mark" viewBox="0 0 100 120" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="18" y="32" width="52" height="44" rx="6" stroke="#FFFFFF" stroke-width="5"/><path d="M70 44.8 L85 40.6 Q88 39.8 88 42.8 L88 65.2 Q88 68.2 85 67.4 L70 63.2" stroke="#FFFFFF" stroke-width="5"/><path d="M38.00 49.40 Q38.00 46.00 40.95 47.69 L49.05 52.31 Q52.00 54.00 49.05 55.69 L40.95 60.31 Q38.00 62.00 38.00 58.60 Z" stroke="#FFFFFF" stroke-width="5"/><path d="M32 76 L24 104" stroke="#FFFFFF" stroke-width="5"/><path d="M56 76 L64 104" stroke="#FFFFFF" stroke-width="5"/></svg>
      <span>电视台</span>
    </div>
    <h1>管理员入口</h1>
    <div class="q"><span class="req">*</span>1.部门</div>
    <select id="adkDept" aria-label="选择部门">
      <option value="" selected disabled>请选择部门</option>
      <option value="station">全台</option>
      <option value="wenti">文体部</option>
      <option value="xw">影讯部</option>
      <option value="jx">影像部</option>
    </select>
    <div class="q"><span class="req">*</span>2.部门口令</div>
    <input id="adk" type="password" autocomplete="current-password" placeholder="填部门口令">
    <button class="submit" onclick="tryUnlock()">进入</button>
    ${msg ? '<div class="err">' + esc(msg) + '</div>' : ''}
    <div id="chk" class="sub2"></div>
    <div style="text-align:center;margin-top:16px">
      <button class="linkish" onclick="checkDeploy()">检查部署</button>
      <button class="linkish" style="margin-left:18px" onclick="goMember();return false">成员入口</button>
    </div>
  </div>`;
  } else if (msg) {
    var chk = early.querySelector('#chk');
    var oldErr = early.querySelector('.err');
    if (oldErr) oldErr.remove();
    if (chk) chk.insertAdjacentHTML('beforebegin', '<div class="err">' + esc(msg) + '</div>');
  }
  var i = document.getElementById('adk');
  if (i) { i.onkeydown = function (e) { if (e.key === 'Enter') tryUnlock(); }; }
  if (!early) playLoginFlip('.loginp');
}
function checkDeploy() {
  var box = document.getElementById('chk');
  if (box) box.textContent = '检查中…';
  fetch('/api/health', { cache: 'no-store' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (j) {
    if (!box) return;
    var parts = [];
    parts.push(j.adminKey ? '口令变量：已设置' : '口令变量：缺失（要设 ADMIN_KEY）');
    parts.push(j.db ? '数据库：已绑定' : '数据库：未绑定（变量名应为 DB）');
    parts.push('表：' + (Array.isArray(j.tables) ? (j.tables.filter(function (n) { return n !== 'sqlite_sequence' && n !== '_cf_KV'; }).join(' / ') || '无') : j.tables));
    parts.push('台账行数：' + (j.rows === null ? '读不到' : j.rows));
    box.style.color = (j.adminKey && j.db) ? 'var(--ink2)' : 'var(--stamp)';
    box.textContent = parts.join('　·　');
  }).catch(function (e) {
    if (box) { box.style.color = 'var(--stamp)'; box.textContent = '自检接口都打不开（' + (e.message || '网络不通') + '），检查一下网址是不是这个项目。'; }
  });
}
function tryUnlock() {
  var el = document.getElementById('adk');
  var deptEl = document.getElementById('adkDept');
  var dept = deptEl ? String(deptEl.value || '') : '';
  var v = el ? String(el.value || '').replace(/\s+/g, '') : '';
  if (!dept) { toast('先选部门'); return; }
  if (!v) { toast('先填口令'); return; }
  try { localStorage.setItem(SCOPE_KEY, dept); } catch (e) { }
  showBootSkeleton();
  ADMIN = v;
  bootCloud(false);
}
function bootCloud(manual) {
  adminLogin(manual).then(function () {
    return cloudGet();
  }).then(function (r) {
    if (r.status === 401) throw new Error('登录已失效，请重新进入');
    if (!r.ok) {
      return r.text().then(function (t) {
        var why = '';
        try { why = (JSON.parse(t) || {}).error || ''; } catch (e) { }
        throw new Error('服务异常（HTTP ' + r.status + '）' + (why ? '：' + why : ''));
      });
    }
    return r.json();
  }).then(function (j) {
    if (checkBuild(j.build)) return;
    var s = j && j.state;
    if (!s || !s.meta) { DB = seed(); cloudPut(); }
    else if (s.meta.seedId !== SEED_ID) { DB = seed(); cloudPut(); }
    else { DB = s; }
    normDB();
    // 台长应到/签到已由服务端在保存时统一剔除，客户端不再做二次归一化和回写。
    if (DB.logs && DB.logs.length) {
      var kept = DB.logs.filter(function (l) { return logKeep(l.action); });
      if (kept.length !== DB.logs.length) DB.logs = kept;
    }
    try { localStorage.setItem(KEY_ADMIN, ADMIN); } catch (e) { }
    SCOPE = savedScope() || 'station';
    PEEK = '';
    render();
    lastCloudSig = cloudStateSig(DB);
    startAutoRefresh();
    if (manual) {
      toast(ADMIN_EVICTED ? '已进入云端工作台（已替换最早登录的一台设备）' : '已进入云端工作台');
      setTimeout(openScope, 0);
    }
  }).catch(function (e) {
    lockOut(e.message || '连不上云端');
  });
}
function logout() {
  lockOut('已退出登录');
}
function lockOut(msg) {
  var oldToken = ADMIN_TOKEN;
  ADMIN = '';
  ADMIN_TOKEN = '';
  clearAdminExpiryWatch();
  ADMIN_EXPIRES_AT = 0;
  hideAdminRefresh();
  ['railDevices', 'railDevicesMobile'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.hidden = true;
  });
  var mask = document.getElementById('mask');
  if (mask) { mask.classList.remove('on'); mask.innerHTML = ''; }
  try {
    localStorage.removeItem(KEY_ADMIN);
    localStorage.removeItem(KEY_ADMIN_TOKEN);
    localStorage.removeItem(KEY_ADMIN_EXPIRES);
  } catch (e) { }
  if (CLOUD && oldToken) {
    fetch('/api/admin', { method: 'DELETE', headers: { 'x-admin-token': oldToken } }).catch(function () { });
  }
  unlockScreen(msg);
}

if (CLOUD) {
  ADMIN = localStorage.getItem(KEY_ADMIN) || '';
  ADMIN_TOKEN = localStorage.getItem(KEY_ADMIN_TOKEN) || '';
  ADMIN_EXPIRES_AT = Number(localStorage.getItem(KEY_ADMIN_EXPIRES) || 0) || 0;
  adminDeviceId();
  if (ADMIN) { showBootSkeleton(); bootCloud(false); } else { unlockScreen(''); }
} else {
  ADMIN = 'preview';
  // 演示数据每次进引导都重建：上次在演示页点过“处理/报名/请假”会把这个本机副本改掉，
  // 改完再来引导就找不到要讲解的那块卡片，遮罩没有洞、整屏压暗，看起来就像什么都没加载。
  try { DB = reseed(); render(); } catch (e) {
    try { DB = load(); render(); } catch (e2) { }
  }
  // 兜底：演示页万一还是没画出来，骨架屏也必须收掉，不能一直白屏挡着引导。
  setTimeout(function () { try { hideBootSkeleton(); } catch (e) { } }, 800);
}
