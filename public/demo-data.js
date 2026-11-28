/* =====================================================================
   比赛演示数据（demo-seed）
   —— 所有日期都以「打开页面的今天」为锚点现场算出来：昨天、3 天前、
      今天进行中、2 天后、下周……因此无论评委哪天打开，都不会出现
      「活动全过期」「排班全在过去」的情况。
   —— 纯内存：不写 localStorage、不请求任何 /api，刷新即回到预设场景。
   —— 与真实后台数据完全隔离，本文件只被 demo-admin.html / demo-member.html 引用。
   ===================================================================== */
(function () {
  'use strict';

  var presentation = document.documentElement.hasAttribute('data-presentation');
  var sceneTime = presentation && new URLSearchParams(location.search).get('at');
  if (sceneTime && /^\d{2}:\d{2}$/.test(sceneTime)) {
    // Each film iframe advances the same demo day without changing the viewer's clock.
    var BrowserDate = window.Date;
    var shotDate = new BrowserDate();
    var clock = sceneTime.split(':').map(Number);
    shotDate.setHours(clock[0], clock[1], 0, 0);
    var frameTime = shotDate.getTime();
    window.Date = new Proxy(BrowserDate, {
      construct: function (target, args, newTarget) {
        return Reflect.construct(target, args.length ? args : [frameTime], newTarget);
      },
      apply: function () { return shotDate.toString(); },
      get: function (target, key, receiver) {
        return key === 'now' ? function () { return frameTime; } : Reflect.get(target, key, receiver);
      }
    });
  }

  var DEMO_BUILD = '20261126-385';

  /* ---------- 日期工具（一律本地时区，避免 UTC 跨天） ---------- */
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function today() { return isoOf(new Date()); }
  function parseISO(s) { return new Date(String(s) + 'T00:00:00'); }
  function addDays(s, n) {
    var d = parseISO(s); d.setDate(d.getDate() + n); return isoOf(d);
  }
  function dayCN(s) { return '周' + '日一二三四五六'.charAt(parseISO(s).getDay()); }
  function mondayOf(s) {
    var d = parseISO(s), w = d.getDay();
    return addDays(s, w === 0 ? -6 : 1 - w);
  }
  function stamp(day, hm) { return day + ' ' + (hm || '09:00') + ':00'; }
  function nowStamp() {
    var d = new Date();
    return isoOf(d) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
  }

  /* ---------- 名单：全部是虚构姓名与虚构学号，不来自任何真实成员 ---------- */
  var RAW = [
    ['p0', '沈牧洲', '台长', '2023级', '20239801001', 'wenti'],
    ['p1', '苏澜清', '部长', '2025级', '20259802002', 'wenti'],
    ['p2', '池砚舟', '副部长', '2024级', '20249803003', 'wenti'],
    ['p3', '温叙白', '副部长', '2025级', '20259804004', 'wenti'],
    ['p4', '岑雨荞', '副部长', '2024级', '20249805005', 'wenti'],
    ['p5', '叶知遥', '干事', '2026级', '20269806006', 'wenti'],
    ['p6', '林望舒', '干事', '2026级', '20269807007', 'wenti'],
    ['p7', '徐清晏', '干事', '2026级', '20269808008', 'wenti'],
    ['p8', '罗雪舟', '干事', '2026级', '20269809009', 'wenti'],
    ['p9', '谭书宁', '干事', '2026级', '20269810010', 'wenti'],
    ['p10', '何映棠', '干事', '2026级', '20269811011', 'wenti'],
    ['p11', '江既明', '干事', '2026级', '20269812012', 'wenti'],
    ['p12', '邵云舒', '干事', '2026级', '20269813013', 'wenti'],
    ['p13', '谷雨青', '干事', '2026级', '20269814014', 'wenti'],
    ['x1', '浦见川', '部长', '2025级', '20259701021', 'xw'],
    ['x2', '白露晞', '副部长', '2025级', '20259702022', 'xw'],
    ['x3', '孟照野', '副部长', '2025级', '20259703023', 'xw'],
    ['x4', '祝星阑', '副部长', '2025级', '20259704024', 'xw'],
    ['x5', '姜柏舟', '干事', '2026级', '20269705025', 'xw'],
    ['x6', '韦棠', '干事', '2023级', '20239706026', 'xw'],
    ['x7', '费清和', '干事', '2026级', '20269707027', 'xw'],
    ['x8', '樊素秋', '干事', '2026级', '20269708028', 'xw'],
    ['x9', '尤兰亭', '干事', '2026级', '20269709029', 'xw'],
    ['x10', '施南枝', '干事', '2026级', '20269710030', 'xw'],
    ['x11', '康时雨', '干事', '2026级', '20269711031', 'xw'],
    ['x12', '房听澜', '干事', '2026级', '20269712032', 'xw'],
    ['x13', '骆漪', '干事', '2026级', '20269713033', 'xw'],
    ['x14', '傅明河', '干事', '2024级', '20249714034', 'xw'],
    ['j1', '詹青梧', '部长', '2025级', '20259601041', 'jx'],
    ['j2', '陆听雪', '副部长', '2025级', '20259602042', 'jx'],
    ['j3', '齐望岳', '副部长', '2024级', '20249603043', 'jx'],
    ['j4', '单明烛', '副部长', '2024级', '20249604044', 'jx'],
    ['j5', '商叙', '干事', '2026级', '20269605045', 'jx'],
    ['j6', '甘棠', '干事', '2025级', '20259606046', 'jx'],
    ['j7', '黎照', '干事', '2026级', '20269607047', 'jx'],
    ['j8', '卫一泓', '干事', '2026级', '20269608048', 'jx'],
    ['j9', '佟雪见', '干事', '2026级', '20269609049', 'jx'],
    ['j10', '池野', '干事', '2026级', '20269610050', 'jx'],
    ['j11', '宋问渠', '干事', '2026级', '20269611051', 'jx'],
    ['j12', '苏木', '干事', '2026级', '20269612052', 'jx'],
    ['j13', '沈晏', '干事', '2026级', '20269613053', 'jx'],
    ['j14', '邵青', '干事', '2026级', '20269614054', 'jx']
  ];

  function people() {
    return RAW.map(function (r) {
      return { id: r[0], name: r[1], role: r[2], group: r[3], sid: r[4], dept: r[5], phone: '', active: true };
    });
  }
  function idsIn(list, dept) {
    return list.filter(function (p) {
      if (p.active === false) return false;
      if (!dept || dept === 'station') return true;
      return (p.dept || 'wenti') === dept;
    }).map(function (p) { return p.id; });
  }

  /* 考勤：按序号铺一层「少数迟到、个别请假、其余已到」，让统计有起伏 */
  function attend(list, host, opt) {
    opt = opt || {};
    var att = {}, lv = {}, sa = {};
    list.forEach(function (id, i) {
      if (id === host) { att[id] = 'present'; return; }
      if (opt.open && i >= opt.open) return;              // 进行中：只签一部分
      if (i % 13 === 6) {
        att[id] = 'leave';
        lv[id] = { reason: '课程冲突，已提前一天报备', at: stamp(opt.day || today(), '08:40') };
        return;
      }
      if (i % 9 === 4) {
        att[id] = 'late';
        sa[id] = (opt.signHM || '14:12');
        return;
      }
      att[id] = 'present';
      if (opt.fillSign) sa[id] = opt.signHM || '13:52';
    });
    return { attendance: att, leaves: lv, signAt: sa };
  }

  function meet(o) {
    var att = o.att || {};
    var m = {
      id: o.id, title: o.title, type: o.type || '例会', dept: o.dept || 'wenti',
      date: o.date, start: o.start, end: o.end, place: o.place || '电视台演播厅',
      host: o.host, code: 'XQD-' + String(o.id).replace(/[^0-9a-z]/gi, '').toUpperCase(),
      expected: o.expected, attendance: att.attendance || {}, leaves: att.leaves || {},
      signAt: att.signAt || {}, projects: o.projects || [], agenda: o.agenda || [],
      decisions: o.decisions || [], archived: false,
      createdAt: stamp(addDays(o.date, -7), '10:00'),
      updatedAt: stamp(addDays(o.date, -1), '18:30')
    };
    if (o.poll) m.schedulePoll = o.poll;
    return m;
  }

  function week(dept, start, map, extra) {
    var shifts = [];
    for (var i = 0; i < 7; i++) {
      var date = addDays(start, i);
      shifts.push({
        id: 'sh-' + dept + '-' + date.replace(/-/g, ''),
        postId: 'd1', slot: '全天', date: date,
        personId: (map[date] || ''),
        done: (extra && extra.done && extra.done[date]) || undefined
      });
    }
    return {
      id: 'wk-' + dept + '-' + start.replace(/-/g, ''),
      dept: dept, start: start, end: addDays(start, 6), shifts: shifts,
      swaps: (extra && extra.swaps) || [], handovers: (extra && extra.handovers) || [],
      createdAt: stamp(addDays(start, -3), '16:20')
    };
  }

  /* ---------- 生成本次演示用的整份数据 ---------- */
  var _dbCache = null;
  var STORE = presentation ? 'xqd_presentation_state' : 'xqd_demo_state_v2';
  function storage() { return presentation ? sessionStorage : localStorage; }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  function db() {
    if (_dbCache) return _dbCache;
    try {
      var raw = storage().getItem(STORE);
      if (raw) {
        var savedDb = JSON.parse(raw);
        // 只复用「同一天生成」的演示数据；跨天直接重建，避免活动过期
        if (savedDb && savedDb.meta && savedDb.meta.seedId === 'demo-competition' &&
          savedDb.meta.builtAt === todayKey()) {
          _dbCache = savedDb;
          return _dbCache;
        }
      }
    } catch (e) { }
    var T = today();
    var mon = mondayOf(T);          // 本周一
    var lastMon = addDays(mon, -7); // 上周一
    var nextMon = addDays(mon, 7);  // 下周一
    var roster = people();

    var allIds = idsIn(roster, 'station');
    var wentiIds = idsIn(roster, 'wenti');
    var xwIds = idsIn(roster, 'xw');
    var jxIds = idsIn(roster, 'jx');

    var meetings = [];

    /* 1. 12 天前：全台例会（已结束，出席率高，有纪要） */
    var d12 = addDays(T, -12);
    meetings.push(meet({
      id: 'mt-station-01', title: '全台选题例会', type: '例会', dept: 'station',
      date: d12, start: '19:00', end: '21:00', place: '电视台演播厅', host: 'p0',
      expected: allIds,
      att: attend(allIds, 'p0', { day: d12, fillSign: true, signHM: '18:52' }),
      agenda: [
        { topic: '本月节目排期', points: '三个部门各报两条选题，按播出时段统一排期；影讯部新增「校园快讯」短栏目。' },
        { topic: '设备与场地', points: '演播厅周末检修灯光；器材间借还需登记，拍摄任务结束当天归还。' },
        { topic: '期末考核口径', points: '出席、值班、上报三项分别计分，缺勤需提前请假并说明原因。' }
      ],
      decisions: [
        { text: '本周起全台活动统一在系统里建单，签到以系统记录为准。' },
        { text: '拍摄任务结束 24 小时内必须上传现场照片与记录。' }
      ]
    }));

    /* 2. 5 天前：文体部 拍摄任务（已结束，含项目分工） */
    var d5 = addDays(T, -5);
    meetings.push(meet({
      id: 'mt-wenti-02', title: '校园开放日宣传片 · 现场拍摄', type: '拍摄任务', dept: 'wenti',
      date: d5, start: '09:00', end: '12:00', place: '图书馆前广场', host: 'p1',
      expected: wentiIds,
      att: attend(wentiIds, 'p1', { day: d5, fillSign: true, signHM: '08:46' }),
      projects: [
        { id: 'pj-a', name: '主机位摄像', need: 2, date: d5, start: '09:00', end: '12:00', place: '广场东侧', assigned: ['p2', 'p3'], signups: [] },
        { id: 'pj-b', name: '收音与采访', need: 2, date: d5, start: '09:00', end: '12:00', place: '广场西侧', assigned: ['p5'], signups: ['p6'] },
        { id: 'pj-c', name: '现场统筹', need: 1, date: d5, start: '08:30', end: '12:30', place: '签到处', assigned: ['p1'], signups: [] }
      ]
    }));

    /* 3. 3 天前：影讯部 选题会（已结束） */
    var d3 = addDays(T, -3);
    meetings.push(meet({
      id: 'mt-xw-03', title: '影讯部周选题会', type: '例会', dept: 'xw',
      date: d3, start: '18:30', end: '19:30', place: '电视台小会议室', host: 'x1',
      expected: xwIds,
      att: attend(xwIds, 'x1', { day: d3, fillSign: true, signHM: '18:22' })
    }));

    /* 4. 昨天：影像部 设备培训（已结束，有人请假） */
    var d1 = addDays(T, -1);
    meetings.push(meet({
      id: 'mt-jx-04', title: '影像部 · 剪辑工作流培训', type: '培训', dept: 'jx',
      date: d1, start: '16:00', end: '18:00', place: '后期机房', host: 'j1',
      expected: jxIds,
      att: attend(jxIds, 'j1', { day: d1, fillSign: true, signHM: '15:48' })
    }));

    /* 5. 正在进行的现场执行：起止时间按「现在」前后算，任何时候打开都是进行中 */
    var nowD = new Date();
    var stD = new Date(nowD.getTime() - 45 * 60000);
    var enD = new Date(nowD.getTime() + 75 * 60000);
    function hm(d) { return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
    var liveStart = hm(stD), liveEnd = hm(enD);
    if (liveEnd <= liveStart) liveEnd = '23:50';
    meetings.push(meet({
      id: 'mt-wenti-05', title: '文体部 · 校运会开幕式执行', type: '现场执行', dept: 'wenti',
      date: T, start: liveStart, end: liveEnd, place: '体育场主席台', host: 'p1',
      expected: wentiIds,
      att: attend(wentiIds, 'p1', { day: T, open: 5, signHM: hm(stD) })
    }));

    /* 6. 今天晚上：全台值班交接短会（待开始） */
    meetings.push(meet({
      id: 'mt-station-06', title: '值班交接短会', type: '例会', dept: 'station',
      date: T, start: '21:00', end: '21:30', place: '线上（腾讯会议）', host: 'p0',
      expected: allIds.filter(function (id, i) { return i % 4 === 0; })
    }));

    /* 7. 2 天后：文体部例会（时间投票进行中，票数不齐，截止明天傍晚） */
    var d2 = addDays(T, 2);
    var d4 = addDays(T, 4);
    var d6 = addDays(T, 6);
    var pollVotes = {
      p2: { optionIds: ['op-1'], comment: '周二晚上有课，只能周三', at: stamp(T, '10:12') },
      p3: { optionIds: ['op-2'], at: stamp(T, '10:40') },
      p4: { optionIds: ['op-2', 'op-3'], comment: '两个时间都行', at: stamp(T, '11:05') },
      p5: { optionIds: ['op-1'], at: stamp(T, '12:20') },
      p6: { optionIds: ['op-2'], at: stamp(T, '13:02') },
      p7: { optionIds: ['op-3'], at: stamp(T, '13:41') },
      p8: { otherTime: '周四中午 12:30 可以', comment: '晚上都有实验', at: stamp(T, '14:18') }
    };
    if (presentation) {
      delete pollVotes.p5;
      Object.keys(pollVotes).forEach(function (id, index) { pollVotes[id].at = stamp(T, '10:' + p2(4 + index * 5)); });
    }
    meetings.push(meet({
      id: 'mt-wenti-07', title: presentation ? '校园开放日 · 拍摄筹备会' : '文体部本周例会（时间待定）', type: '例会', dept: 'wenti',
      date: presentation ? T : d2, start: presentation ? '13:00' : '19:00', end: presentation ? '15:30' : '20:30',
      place: presentation ? '大学生活动中心' : '电视台小会议室', host: 'p1',
      expected: wentiIds,
      poll: {
        options: presentation ? [
          { id: 'op-1', date: T, start: '13:00', end: '15:30' },
          { id: 'op-2', date: T, start: '14:00', end: '16:30' },
          { id: 'op-3', date: T, start: '15:00', end: '17:30' }
        ] : [
          { id: 'op-1', date: d2, start: '19:00', end: '20:30' },
          { id: 'op-2', date: d4, start: '19:00', end: '20:30' },
          { id: 'op-3', date: d4, start: '20:40', end: '21:40' }
        ],
        deadline: presentation ? T + 'T12:00' : addDays(T, 1) + 'T18:00',
        status: 'open',
        votes: pollVotes,
        result: null, resultOptionId: ''
      }
    }));

    if (presentation) {
      var cameraCrew = ['p1', 'p2', 'p3', 'p4', 'p6', 'p7'];
      var cameraAttendance = attend(cameraCrew, 'p1', { day: T, open: 3, fillSign: true, signHM: '13:55' });
      cameraAttendance.attendance.p6 = 'leave';
      cameraAttendance.leaves.p6 = { reason: '前段有课，稍晚到场。', at: stamp(T, '11:30') };
      meetings.push(meet({
        id: 'mt-film-open-day', title: '校园开放日 · 导览片拍摄', type: '拍摄任务', dept: 'wenti',
        date: T, start: '14:00', end: '16:30', place: '大学生活动中心', host: 'p1',
        expected: cameraCrew,
        att: cameraAttendance,
        agenda: ['核对机位、收音与拍摄动线', '拍摄开放日导览与采访'],
        decisions: ['活动中心入口设主机位，室内采访使用无线收音。'],
        projects: [
          { id: 'film-camera', name: '主机位摄像', need: 2, date: T, start: '14:00', end: '16:30',
            place: '活动中心入口', assigned: ['p2'], signups: [] },
          { id: 'film-sound', name: '采访与收音', need: 2, date: T, start: '14:00', end: '16:30',
            place: '活动中心大厅', assigned: [], signups: [] }
        ]
      }));
    }

    /* 8. 4 天后：影讯部外拍（投票已结束并定档） */
    meetings.push(meet({
      id: 'mt-xw-08', title: '影讯部 · 校园夜景外拍', type: '拍摄任务', dept: 'xw',
      date: d4, start: '18:00', end: '20:30', place: '教学楼天台', host: 'x1',
      expected: xwIds,
      projects: [
        { id: 'pj-d', name: '延时摄影', need: 2, date: d4, start: '18:00', end: '20:30', place: '天台东', assigned: ['x2'], signups: [] },
        { id: 'pj-e', name: '补光与收音', need: 2, date: d4, start: '18:00', end: '20:30', place: '天台西', assigned: [], signups: ['x5'] }
      ],
      poll: {
        options: [
          { id: 'op-x1', date: d4, start: '18:00', end: '20:30' },
          { id: 'op-x2', date: d6, start: '18:00', end: '20:30' }
        ],
        deadline: addDays(T, -2) + 'T20:00',
        status: 'closed',
        votes: {
          x2: { optionIds: ['op-x1'], at: stamp(addDays(T, -3), '09:20') },
          x3: { optionIds: ['op-x1'], at: stamp(addDays(T, -3), '10:05') },
          x4: { optionIds: ['op-x2'], at: stamp(addDays(T, -3), '11:11') },
          x5: { optionIds: ['op-x1'], at: stamp(addDays(T, -3), '12:40') },
          x6: { optionIds: ['op-x1'], at: stamp(addDays(T, -3), '13:15') }
        },
        result: { date: d4, start: '18:00', end: '20:30' },
        resultOptionId: 'op-x1',
        closedAt: stamp(addDays(T, -2), '20:00'),
        closeReason: 'deadline'
      }
    }));

    /* 9. 7 天后：影像部剪辑工作坊（待开始） */
    meetings.push(meet({
      id: 'mt-jx-09', title: '影像部 · 短视频剪辑工作坊', type: '培训', dept: 'jx',
      date: addDays(T, 7), start: '15:00', end: '17:00', place: '后期机房', host: 'j1',
      expected: jxIds
    }));

    /* 10. 10 天后：全台活动（全台视角，应到为全台在岗人员） */
    meetings.push(meet({
      id: 'mt-station-10', title: '电视台期末总结大会', type: '例会', dept: 'station',
      date: addDays(T, 10), start: '19:00', end: '21:00', place: '大学生活动中心报告厅', host: 'p0',
      expected: allIds
    }));

    /* ---------- 轮值表 ---------- */
    var dutyMapLast = {};
    ['p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11'].forEach(function (id, i) { dutyMapLast[addDays(lastMon, i)] = id; });
    var dutyMapNow = {};
    ['p12', 'p13', 'p5', 'p6', 'p7', 'p8', 'p9'].forEach(function (id, i) { dutyMapNow[addDays(mon, i)] = id; });
    var dutyMapNext = {};
    ['p10', 'p11', 'p12', 'p13'].forEach(function (id, i) { dutyMapNext[addDays(nextMon, i)] = id; });

    var doneLast = {}, doneNow = {};
    for (var i = 0; i < 7; i++) {
      doneLast[addDays(lastMon, i)] = { at: stamp(addDays(lastMon, i), '20:10'), by: 'p5', text: '当日值班完成，器材已归位。', confirmed: true, result: 'done' };
    }
    for (var k = 0; k < 4; k++) {
      var day = addDays(mon, k);
      if (presentation && new Date(day + 'T20:05:00') > new Date()) continue;
      doneNow[day] = { at: stamp(day, '20:05'), by: 'p5', text: '值班记录已提交。', confirmed: true, result: 'done' };
    }

    var weeks = [
      week('station', lastMon, dutyMapLast, {
        done: doneLast,
        swaps: [{ id: 'sw-last-1', from: addDays(lastMon, 2), to: addDays(lastMon, 4), status: '已确认', at: stamp(addDays(lastMon, -1), '18:00'), reason: '临时有课' }]
      }),
      week('station', mon, dutyMapNow, { done: doneNow }),
      week('station', nextMon, dutyMapNext)
    ];
    /* 三个部门各有自己的排班（部门视图里看得到） */
    var wv = {}, xv = {}, jv = {};
    ['p5', 'p6', 'p7', 'p8', 'p9', 'p1', 'p2'].forEach(function (id, i) { wv[addDays(mon, i)] = id; });
    ['x5', 'x6', 'x7', 'x8', 'x9', 'x1', 'x2'].forEach(function (id, i) { xv[addDays(mon, i)] = id; });
    ['j5', 'j6', 'j7', 'j8', 'j9', 'j1', 'j2'].forEach(function (id, i) { jv[addDays(mon, i)] = id; });
    weeks.push(week('wenti', mon, wv));
    weeks.push(week('xw', mon, xv));
    weeks.push(week('jx', mon, jv));

    /* ---------- 上报 / 调班 ---------- */
    var reports = [
      {
        id: 'rp-1', personId: 'p5', at: stamp(addDays(T, -2), '20:12'), dept: 'wenti', kind: '异常上报',
        text: '演播厅顶灯有一盏闪烁，拍摄时会出现频闪，建议安排检修。', status: '处理完成',
        reply: '已联系后勤更换灯管，今天下午修好。'
      },
      {
        id: 'rp-2', personId: 'x5', at: stamp(addDays(T, -1), '18:40'), dept: 'xw', kind: '异常上报',
        text: '器材间三脚架少一个快装板，借出记录对不上。', status: '处理中', reply: ''
      },
      {
        id: 'rp-3', personId: 'p6', at: stamp(T, '09:05'), dept: 'wenti', kind: '异常上报',
        text: '今天值班发现办公室门禁卡刷不开，暂时用备用钥匙进出。', status: '未处理', reply: ''
      },
      {
        id: 'rp-4', personId: 'p1', at: stamp(addDays(T, -6), '21:30'), dept: 'wenti', kind: '周报',
        text: '本周文体部完成开放日宣传片拍摄、例会 1 次，值班 7 天无缺岗。', status: '处理完成', reply: '收到，下周继续跟进成片。'
      }
    ];

    var swaps = [
      {
        id: 'sw-1', personId: 'p5', at: stamp(T, '10:20'), date: addDays(T, 2), reason: '那天有实验课，想和同学换一下。',
        status: '待审批', reply: ''
      },
      {
        id: 'sw-2', personId: 'p6', at: stamp(addDays(T, -3), '19:30'), date: addDays(T, 4), reason: '要外出参加比赛。',
        status: '已通过', reply: '已和徐清晏换好，注意交接。'
      }
    ];

    /* ---------- 操作日志 ---------- */
    var logs = [
      { at: stamp(T, '09:12'), device: '演示-1', action: '活动「文体部 · 校运会开幕式执行」开始签到' },
      { at: stamp(T, '08:50'), device: '演示-1', action: '值班记录确认：' + addDays(T, -1) + ' · 叶知遥' },
      { at: stamp(addDays(T, -1), '18:20'), device: '演示-2', action: '活动「影像部 · 剪辑工作流培训」签到结束' },
      { at: stamp(addDays(T, -2), '20:15'), device: '演示-1', action: '拍照留档：演播厅顶灯频闪（异常上报附图）' },
      { at: stamp(addDays(T, -3), '19:05'), device: '演示-1', action: '活动「影讯部周选题会」新建' },
      { at: stamp(addDays(T, -4), '21:10'), device: '演示-2', action: '调班审批通过：' + addDays(T, 4) + ' 林望舒 → 徐清晏' },
      { at: stamp(addDays(T, -5), '12:40'), device: '演示-1', action: '活动「校园开放日宣传片 · 现场拍摄」签到结束' },
      { at: stamp(addDays(T, -6), '21:35'), device: '演示-1', action: '上报处理完成：演播厅顶灯频闪' },
      { at: stamp(addDays(T, -8), '10:00'), device: '演示-2', action: '轮值表调整：本周三 改为 岳海跃' },
      { at: stamp(addDays(T, -12), '21:20'), device: '演示-1', action: '活动「全台选题例会」签到结束' }
    ];

    _dbCache = {
      meta: {
        demo: true,
        seedId: 'demo-competition',
        builtAt: todayKey(),
        org: '文体部',
        owner: '苏澜清',
        contact: '大学生活动中心 302',
        station: '星海校园电视台',
        createdAt: stamp(addDays(T, -30), '10:00'),
        updatedAt: nowStamp(),
        depts: {
          station: { org: '星海校园电视台', owner: '沈牧洲', contact: '大学生活动中心 302' },
          wenti: { org: '文体部', owner: '苏澜清', contact: '活动中心 302' },
          xw: { org: '影讯部', owner: '浦见川', contact: '活动中心 305' },
          jx: { org: '影像部', owner: '詹青梧', contact: '后期机房' }
        }
      },
      people: roster,
      posts: [{ id: 'd1', name: '日常值班', place: '电视台办公室', slots: ['全天'], days: [1, 2, 3, 4, 5, 6, 7] }],
      meetings: meetings,
      duty: { weeks: weeks },
      assets: { spaces: [], equipment: [] },
      reports: reports,
      swaps: swaps,
      logs: logs
    };
    return _dbCache;
  }

  /* ---------- 演示数据的本地暂存：管理员端与成员端共用同一份，切换视角能看到彼此的改动 ---------- */
  function persist(state) {
    try {
      if (state && state.meta) state.meta.demo = true;
      storage().setItem(STORE, JSON.stringify(state || _dbCache));
    } catch (e) { }
  }
  function clearStore() {
    try { storage().removeItem(STORE); } catch (e) { }
  }

  /* ---------- 成员端视图：把整份数据裁成「叶知遥」能看到的样子 ---------- */
  function memberView(state, pid) {
    var people = state.people || [];
    var me = people.filter(function (p) { return p.id === pid; })[0] || people[0];
    function byId(id) { return people.filter(function (p) { return p.id === id; })[0] || { name: '（已移除）' }; }
    var myDept = me.dept || 'wenti';
    var nowStr = nowStamp();
    var T = nowStr.slice(0, 10);

    function expectedIds(m) {
      var ids = (m.expected || []).map(function (x) { return typeof x === 'string' ? x : (x && x.id) || ''; }).filter(Boolean);
      if (m.host && ids.indexOf(m.host) < 0) ids.push(m.host);
      return ids;
    }
    function pollPending(m) { var p = m.schedulePoll; return !!(p && !p.result && !p.resultOptionId); }
    function ended(m) {
      if (!m.date) return false;
      if (pollPending(m)) return false;
      var p = m.schedulePoll, r = p && p.result;
      var day = (r && r.date) || m.date, en = String((r && r.end) || m.end || '23:59').slice(0, 5);
      return nowStr >= (day + ' ' + en);
    }
    function started(m) {
      if (!m || !m.date) return false;
      if (pollPending(m)) return false;
      var p = m.schedulePoll, r = p && p.result;
      var day = (r && r.date) || m.date, st = String((r && r.start) || m.start || '00:00').slice(0, 5);
      return nowStr >= (day + ' ' + st);
    }
    var expectsMe = function (m) {
      return expectedIds(m).indexOf(me.id) >= 0 || m.host === me.id ||
        ((m.dept || '') === 'station' && /台长/.test(me.role || ''));
    };
    var joinsProject = function (m) {
      return (m.projects || []).some(function (p) {
        return (p.assigned || []).indexOf(me.id) >= 0 || (p.signups || []).indexOf(me.id) >= 0;
      });
    };
    var openSignup = function (m) {
      return m.type === '拍摄任务' && !m.archived && !ended(m) &&
        (m.projects || []).some(function (p) { return ((p.assigned || []).length + (p.signups || []).length) < (p.need || 0); });
    };
    function voteIds(v) {
      if (!v) return [];
      return (Array.isArray(v.optionIds) ? v.optionIds : (v.optionId ? [v.optionId] : [])).map(String);
    }

    var meetings = (state.meetings || []).filter(function (m) {
      if (!m || m.archived || ended(m)) return false;
      var dept = m.dept || 'wenti';
      var inScope = dept === myDept || dept === 'station' || expectsMe(m) || joinsProject(m);
      return inScope && (expectsMe(m) || joinsProject(m) || openSignup(m));
    }).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
      .map(function (m) {
        var hostStarted = m.host === me.id && started(m) && !((m.attendance || {})[me.id]);
        return {
          id: m.id, title: m.title, type: m.type || '', dept: m.dept || 'wenti',
          deptName: (m.dept || 'wenti') === 'station' ? '全台' : ((state.meta.depts[m.dept || 'wenti'] || {}).org || '文体部'),
          date: m.date, start: m.start || '', end: m.end || '', place: m.place || '',
          host: byId(m.host).name, isHost: m.host === me.id,
          archived: !!m.archived,
          listed: expectsMe(m),
          mine: expectsMe(m) && ((m.attendance || {})[me.id] || '') !== 'leave',
          signed: ['present', 'late'].indexOf(((m.attendance || {})[me.id]) || '') >= 0 || hostStarted,
          leave: (function () {
            var lv = (m.leaves || {})[me.id];
            if (lv) return { reason: lv.reason || '', at: lv.at || '' };
            return ((m.attendance || {})[me.id] === 'leave') ? { reason: '', at: '' } : null;
          })(),
          projects: (m.projects || []).map(function (p) {
            var assigned = p.assigned || [], signups = p.signups || [];
            var joined = assigned.indexOf(me.id) >= 0 || signups.indexOf(me.id) >= 0;
            return {
              id: p.id, name: p.name, need: p.need || 0, date: p.date || m.date,
              start: p.start || '', end: p.end || '', place: p.place || '',
              taken: assigned.length + signups.length, joined,
              role: assigned.indexOf(me.id) >= 0 ? '指定' : joined ? '报名' : ''
            };
          }),
          poll: (function () {
            var p = m.schedulePoll;
            if (!p) return null;
            var voters = expectedIds(m).filter(function (id) { return id !== m.host && ((m.attendance || {})[id] || '') !== 'leave'; });
            var tally = {};
            (p.options || []).forEach(function (o) { tally[o.id] = 0; });
            Object.keys(p.votes || {}).forEach(function (id) {
              if (voters.indexOf(id) < 0) return;
              voteIds(p.votes[id]).forEach(function (oid) { if (tally[oid] !== undefined) tally[oid] += 1; });
            });
            var my = m.host === me.id ? null : (p.votes || {})[me.id];
            var myIds = my ? voteIds(my) : [];
            return {
              status: p.status || 'open',
              open: (p.status || 'open') === 'open',
              deadline: p.deadline || '',
              duration: p.duration || null,
              closeReason: p.closeReason || '',
              resultOptionId: p.resultOptionId || '',
              result: p.result || null,
              total: voters.length,
              voted: voters.filter(function (id) {
                var v = (p.votes || {})[id];
                return voteIds(v).length > 0 || !!(v && String(v.otherTime || '').trim());
              }).length,
              myVote: myIds[0] || '',
              myOptionIds: myIds,
              myOtherTime: my ? (my.otherTime || '') : '',
              myComment: my ? (my.comment || '') : '',
              comments: voters.map(function (id) {
                var v = (p.votes || {})[id];
                return (v && v.comment) ? { name: byId(id).name || '', text: v.comment } : null;
              }).filter(Boolean),
              options: (p.options || []).map(function (o) {
                return { id: o.id, date: o.date || '', start: o.start || '', end: o.end || '', votes: tally[o.id] || 0 };
              })
            };
          })(),
          myProject: (m.projects || []).filter(function (p) {
            return (p.assigned || []).indexOf(me.id) >= 0 || (p.signups || []).indexOf(me.id) >= 0;
          }).map(function (p) { return p.id; })[0] || ''
        };
      });

    /* 轮值：本周 + 下周（全台共用一张表） */
    var mon = mondayOf(T);
    var weekStarts = [mon, addDays(mon, 7)];
    var stored = (state.duty && state.duty.weeks) || [];
    var weeks = weekStarts.map(function (start) {
      var w = stored.filter(function (x) { return x.start === start && (x.dept || 'station') === 'station'; })[0] ||
        { start: start, end: addDays(start, 6), shifts: [] };
      var byDate = {};
      (w.shifts || []).forEach(function (s) { byDate[s.date] = s; });
      var shifts = [];
      for (var i = 0; i < 7; i++) {
        var date = addDays(start, i), s = byDate[date];
        if (!s) { shifts.push({ date: date, day: dayCN(date), name: '', dept: '', role: '', mine: false, shiftId: '', done: null }); continue; }
        var p = s.personId ? byId(s.personId) : {};
        var isMine = s.personId === me.id;
        shifts.push({
          date: date, day: dayCN(date), name: p.name || '', dept: p.dept || '', role: p.role || '',
          mine: isMine, shiftId: isMine ? (s.id || '') : '', done: isMine ? (s.done || null) : null
        });
      }
      return { dept: 'station', deptName: '全台', start: start, end: addDays(start, 6), shifts: shifts };
    });

    var reports = (state.reports || []).filter(function (r) { return r.personId === me.id; })
      .sort(function (a, b) { return a.at < b.at ? 1 : -1; })
      .map(function (r) { return { id: r.id, at: r.at, text: r.text, status: r.status || '未处理', reply: r.reply || '' }; });

    var pendingReports = (state.reports || []).filter(function (r) { return String(r.status || '未处理') !== '处理完成'; })
      .sort(function (a, b) { return a.at < b.at ? 1 : -1; })
      .map(function (r) {
        var p = r.personId ? byId(r.personId) : { name: r.name || '（已移除）' };
        var dept = p.dept || r.dept || 'wenti';
        return {
          id: r.id, at: r.at || '', text: r.text || '', status: String(r.status || '未处理'),
          reply: r.reply || '',
          mine: (r.personId && r.personId === me.id) || (!r.personId && r.name === me.name),
          name: p.name || r.name || '（已移除）',
          dept: dept,
          deptName: dept === 'station' ? '全台' : ((state.meta.depts[dept] || {}).org || '文体部'),
          role: p.role || ''
        };
      });

    var swaps = (state.swaps || []).filter(function (s) { return s.personId === me.id; })
      .sort(function (a, b) { return a.at < b.at ? 1 : -1; })
      .map(function (s) { return { id: s.id, at: s.at, date: s.date, reason: s.reason || '', status: s.status || '待审批', reply: s.reply || '' }; });

    var deptName = /台长/.test(me.role || '')
      ? ((state.meta.depts.station || {}).org || state.meta.station || '电视台')
      : ((state.meta.depts[myDept] || {}).org || '文体部');

    return {
      ok: true, build: DEMO_BUILD, token: 'demo-token',
      me: { id: me.id, name: me.name, role: me.role || '', group: me.group || '', sid: String(me.sid || ''), dept: myDept, deptName: deptName, isChief: /台长/.test(me.role || '') },
      org: deptName,
      meetings: meetings, weeks: weeks, reports: reports, pendingReports: pendingReports, swaps: swaps,
      now: nowStr
    };
  }

  /* ---------- 成员端动作：在内存里改，让签到 / 请假 / 投票 / 报修看起来是真的 ---------- */
  function applyMemberAction(state, pid, kind, body) {
    var people = state.people || [];
    var me = people.filter(function (p) { return p.id === pid; })[0];
    if (!me) return { ok: false, error: '演示账号不存在' };
    body = body || {};

    function findMeeting(id) { return (state.meetings || []).filter(function (m) { return m.id === id; })[0]; }

    if (kind === 'leave') {
      var m = findMeeting(body.meetingId);
      if (!m) return { ok: false, error: '活动不存在' };
      m.attendance = m.attendance || {};
      m.leaves = m.leaves || {};
      if (body.cancel) {
        delete m.leaves[me.id];
        if (m.attendance[me.id] === 'leave') delete m.attendance[me.id];
        return { ok: true };
      }
      var reason = String(body.reason || '').trim();
      if (!reason) return { ok: false, error: '请假理由不能为空' };
      m.attendance[me.id] = 'leave';
      m.leaves[me.id] = { reason: reason, at: nowStamp() };
      return { ok: true };
    }

    if (kind === 'poll') {
      var mp = findMeeting(body.meetingId);
      if (!mp || !mp.schedulePoll) return { ok: false, error: '这个活动没有时间投票' };
      var p = mp.schedulePoll;
      if ((p.status || 'open') !== 'open') return { ok: false, error: '投票已结束', closed: true };
      p.votes = p.votes || {};
      p.votes[me.id] = {
        optionIds: (body.optionIds || []).map(String),
        otherTime: String(body.otherTime || '').trim(),
        comment: String(body.comment || '').trim(),
        at: nowStamp()
      };
      return { ok: true, closed: false };
    }

    if (kind === 'report') {
      var text = String(body.text || '').trim();
      if (!text) return { ok: false, error: '写点内容再提交' };
      state.reports = state.reports || [];
      state.reports.unshift({
        id: 'rp-demo-' + Date.now(), personId: me.id, at: nowStamp(), dept: me.dept || 'wenti',
        kind: '异常上报', text: text, status: '未处理', reply: ''
      });
      state.logs = state.logs || [];
      state.logs.unshift({ at: nowStamp(), device: '演示-成员端', action: '成员上报：' + text.slice(0, 24) });
      return { ok: true };
    }

    if (kind === 'swap') {
      state.swaps = state.swaps || [];
      state.swaps.unshift({
        id: 'sw-demo-' + Date.now(), personId: me.id, at: nowStamp(), date: body.date || today(),
        reason: String(body.reason || '').trim(), status: '待审批', reply: ''
      });
      return { ok: true };
    }

    if (kind === 'duty') {
      var found = null;
      ((state.duty && state.duty.weeks) || []).forEach(function (w) {
        (w.shifts || []).forEach(function (s) { if (s.id === body.shiftId) found = s; });
      });
      if (!found) return { ok: false, error: '这条值班记录不存在' };
      found.done = { at: nowStamp(), by: me.id, text: String(body.text || '值班记录已提交'), confirmed: false, result: '' };
      return { ok: true };
    }

    if (kind === 'enroll') {
      var me2 = findMeeting(body.meetingId);
      if (!me2) return { ok: false, error: '活动不存在' };
      (me2.projects || []).forEach(function (pj) {
        if (pj.id !== body.projectId) return;
        pj.signups = pj.signups || [];
        if (pj.signups.indexOf(me.id) < 0) pj.signups.push(me.id);
      });
      me2.expected = me2.expected || [];
      if (me2.expected.indexOf(me.id) < 0) me2.expected.push(me.id);
      return { ok: true };
    }

    return { ok: true };
  }

  window.XQD_DEMO = {
    build: DEMO_BUILD,
    today: today,
    db: db,
    persist: persist,
    clearStore: clearStore,
    memberView: memberView,
    applyMemberAction: applyMemberAction,
    memberId: 'p5',
    memberName: '叶知遥',
    memberSid: '20269806006'
  };
})();
