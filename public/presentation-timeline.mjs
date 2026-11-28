export const fps = 30;
export const reportText = '活动中心二号无线麦克风断续，请检查。';
export const repairText = '已更换电池并复测，收音恢复正常。';
export const projectId = 'mt-film-open-day';
export const pollId = 'mt-wenti-07';
export const workflow = ['筹备', '执行', '处置', '归档'];

// Scene boundaries fall on the 120 BPM half-second grid.
const admin = (scope, route) => `demo-admin.html?presentation&dept=${scope}#${route}`;
const member = route => `demo-member.html?presentation#${route}`;
const dashboard = admin('station', '/home');
export const scenes = [
  { id: 'overview', label: '开场片名与拍摄流程', frames: 60, copyAt: 5,
    title: '校园电视台工作台', caption: '跟着一场开放日拍摄，从筹备走到归档。',
    moving: [[0, 42]], checks: [0, 23, 55] },
  { id: 'open', label: '穿过片名进入总览', frames: 105, at: '09:30', page: dashboard, target: '.ph h1', portal: true,
    moving: [[0, 86]], checks: [8, 23, 34, 53, 99] },
  { id: 'plan', label: '发起活动与设置时段', frames: 150, at: '10:00', role: '管理员端', light: true, phase: 0, copyMotion: 'blur', copyAt: 4, panelAt: 34,
    title: '发起活动 · 设置时段', caption: '把候选时段交给成员投票。',
    page: admin('wenti', '/meetings'), target: '.ph h1',
    moving: [[0, 58], [76, 104], [115, 142]], checks: [29, 61, 82, 103, 138],
    cues: { create: 86, pollMode: 125 } },
  { id: 'participate', label: '成员提交投票', frames: 120, at: '11:30', role: '双端协作', phase: 0, copyAt: 4, panelAt: 31,
    title: '先定拍摄时间', caption: '提交 14:00–16:30，后台同步票数。',
    page: member('meet'), target: '#app button[data-poll]',
    second: admin('wenti', '/meet/' + pollId), secondTarget: '.ph h1', secondAt: 36,
    moving: [[0, 61], [82, 110]], checks: [27, 62, 87, 95, 115],
    cues: { submitVote: 92 } },
  { id: 'enroll', label: '成员报名主机位', frames: 120, at: '11:35', role: '双端协作', phase: 0, copyAt: 4, panelAt: 31,
    title: '再定拍摄分工', caption: '报名主机位，管理员核对名单。',
    page: member('meet'), target: `#app button[data-mid="${projectId}"]`,
    second: admin('wenti', '/meet/' + projectId), secondTarget: '.ph h1', secondAt: 36,
    moving: [[0, 61], [82, 110]], checks: [27, 62, 87, 95, 115],
    cues: { enroll: 92 } },
  { id: 'attendance', label: '全屏扫码与考勤', frames: 120, at: '14:00', role: '管理员端', light: true, phase: 1, copyAt: 5, panelAt: 30,
    title: '到场扫码签到', caption: '实到和请假当场核对。',
    page: admin('wenti', '/meet/' + projectId), target: '#qrCode',
    moving: [[0, 52], [72, 107]], checks: [22, 67, 79, 114],
    cues: { enlarge: 82 } },
  { id: 'duty', label: '轮值与调班', frames: 135, at: '14:10', role: '双端协作', light: true, phase: 1, copyAt: 5, panelAt: 31,
    title: '到场后，接岗与交班', caption: '管理端看排班，成员端发起调班。',
    page: admin('wenti', '/duty'), second: member('duty'), secondTarget: '#app [data-date]',
    secondAt: 60, target: '.ph h1',
    moving: [[0, 86], [96, 115]], checks: [25, 54, 89, 112, 131],
    cues: { requestSwap: 96 } },
  { id: 'report', label: '现场故障', frames: 150, at: '14:25', role: '成员端', phase: 2, copyMotion: 'blur', copyAt: 4, panelAt: 31,
    title: '开拍前，\n无线麦断续？', caption: '成员立刻上报设备故障。',
    page: member('report'), target: '#rtext',
    moving: [[0, 143]], checks: [25, 63, 100, 141], cues: { typing: 55, submit: 121 } },
  { id: 'resolve', label: '结果穿屏回到现场', frames: 240, at: '14:30', role: '双端协作', climax: true, phase: 2, copyAt: 6, panelAt: 32,
    title: '后台处理，回执送回现场', caption: '确认故障原因，复测后通知成员。',
    page: admin('station', '/inbox'), target: '.ph h1',
    moving: [[0, 56], [63, 226]], checks: [23, 62, 90, 139, 181, 207, 236],
    cues: { handle: 73, reply: 99, save: 155, deliver: 191 } },
  { id: 'review', label: '纪要与活动归档', frames: 150, at: '18:00', role: '管理员端', light: true, phase: 3, copyMotion: 'paper', copyAt: 5, panelAt: 34,
    title: '拍摄结束 · 工作留档', caption: '整理拍摄纪要，最后锁定活动记录。',
    page: admin('wenti', '/reports'), target: '#repDoc',
    moving: [[0, 59], [90, 137]], checks: [27, 76, 113, 135, 146],
    cues: { viewArchive: 90, archive: 119 } },
  { id: 'team', label: '人员与拍摄基础', frames: 105, at: '18:10', role: '双端工具', light: true, copyMotion: 'hashtag', copyAt: 6, panelAt: 34,
    title: '迎接下一次拍摄', caption: '机位、流程与拍摄设置。', topic: '拍摄指引',
    page: admin('station', '/admin'), second: member('learn'), target: '.ph h1', secondAt: 68,
    moving: [[0, 94]], checks: [11, 32, 61, 83, 102] },
  { id: 'recap', label: '从筹备到归档', frames: 105, light: true,
    moving: [[19, 35], [43, 59], [67, 83]], checks: [0, 25, 39, 61, 85, 101] },
  { id: 'close', label: '工作台品牌封底', frames: 105, moving: [[0, 88]], checks: [3, 37, 57, 65, 82, 101] },
].map((scene, index, list) => ({
  ...scene, from: list.slice(0, index).reduce((frames, item) => frames + item.frames, 0),
}));

export const total = scenes.at(-1).from + scenes.at(-1).frames;
