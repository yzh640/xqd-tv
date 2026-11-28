import { fps, pollId, projectId, repairText, reportText, scenes, total, workflow } from './presentation-timeline.mjs';
import { assembleDashboard, cyclePill, prepareDashboard, transferResult } from './presentation-motion.mjs';

const stage = document.querySelector('#stage');
const viewport = document.querySelector('#viewport');
const play = document.querySelector('#play');
const restart = document.querySelector('#restart');
const alert = document.querySelector('#error');
const capture = new URLSearchParams(location.search).has('capture');
const calm = !capture && matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = 'cubic-bezier(0.23, 1, 0.32, 1)';
const easeInOut = 'cubic-bezier(0.77, 0, 0.175, 1)';
const icon = '<svg class="brand-icon" viewBox="0 0 100 120" fill="none" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="18" y="32" width="52" height="44" rx="6"/><path d="M70 44.8 85 40.6Q88 39.8 88 42.8V65.2Q88 68.2 85 67.4L70 63.2 M38 49.4Q38 46 41 47.7L49 52.3Q52 54 49 55.7L41 60.3Q38 62 38 58.6Z M32 76 24 104 M56 76 64 104"/></svg>';
let active;
let app;
let peer;
let motions = [];
let effects = [];
let handled = new Set();
let selection;
let processed;
let received;
let position = 0;
let playing = false;
let playback = 0;

const pause = () => new Promise(resolve => setTimeout(resolve, 20));

async function waitFor(find, label) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const result = find();
    if (result) return result;
    await pause();
  }
  throw new Error('未找到演示状态：' + label);
}

document.body.classList.toggle('capture', capture);
new ResizeObserver(() => {
  stage.style.transform = 'scale(' + viewport.clientWidth / 1920 + ')';
}).observe(viewport);

function addMotion(node, start, frames, keyframes, easing = easeOut) {
  if (!node) return;
  if (calm) keyframes = keyframes.map(({ opacity = 1 }) => ({ opacity }));
  const animation = node.animate(keyframes, { duration: frames / fps * 1000, fill: 'both', easing });
  animation.pause();
  animation.currentTime = 0;
  motions.push({ animation, start, frames });
}

function rise(node, start, frames, distance = 24) {
  addMotion(node, start, frames, [
    { opacity: 0, transform: `translateY(${distance}px) scale(.97)`, easing: easeOut },
    { opacity: 1, transform: 'translateY(-3px) scale(1.018)', offset: .68, easing: 'ease-in-out' },
    { opacity: 1, transform: 'translateY(0)' },
  ], 'linear');
}

function placePage(node, start, offset = 16) {
  addMotion(node, start, 17, [
    { opacity: .90, transform: `translateX(${offset}px)`, easing: easeOut },
    { opacity: 1, transform: 'translateX(-2px)', offset: .68, easing: 'ease-in-out' },
    { opacity: 1, transform: 'none' },
  ], 'linear');
}

function recapMarkup() {
  const words = ['筹备', '现场签到', '轮值交接', '故障处置'];
  return '<div class="pill-sentence" aria-label="从筹备、现场签到、轮值交接、故障处置到归档">' +
    '<span class="pill-before" aria-hidden="true">从</span><div class="pill-wrap" aria-hidden="true">' +
    '<div class="pill-ghost above"></div><div class="pill-window"><div class="pill-lines">' +
    words.map(word => `<div><span>${word}</span></div>`).join('') +
    '</div></div><div class="pill-ghost below"></div></div><span class="pill-after" aria-hidden="true">到归档</span></div>';
}

function closeMarkup() {
  return '<div class="cover-frame" aria-hidden="true"></div><div class="cover-lockup">' +
    `<div class="cover-mark"><div class="cover-badge">${icon}<i class="cover-orbit" aria-hidden="true"></i></div></div>` +
    `<h1><span>${brandPrefix}</span><span class="brand-accent">${brandSuffix}</span></h1></div>` +
    '<div class="cover-rule" aria-hidden="true"></div>';
}

function closeMotion(section) {
  const mark = section.querySelector('.cover-mark');
  const centered = (section.clientWidth - mark.offsetWidth) / 2 - mark.offsetLeft;
  addMotion(mark.querySelector('.cover-badge'), 2, 43, [
    { scale: 4.6, easing: easeInOut },
    { scale: .973, offset: .78, easing: easeOut },
    { scale: 1.056, offset: .90, easing: 'ease-in-out' },
    { scale: 1 },
  ], 'linear');
  addMotion(mark.querySelector('.cover-orbit'), 9, 25, [{ opacity: .92 }, { opacity: 0 }]);
  addMotion(mark, 39, 21, [{ translate: `${centered}px` }, { translate: '0px' }], easeInOut);
  [...section.querySelectorAll('.cover-lockup h1 span')].forEach((part, index) => {
    addMotion(part, 56 + index * 7, 14, [
      { opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' },
    ]);
  });
  addMotion(section.querySelector('.cover-rule'), 68, 20, [
    { opacity: 0, transform: 'scaleX(.12)' }, { opacity: 1, transform: 'scaleX(1)' },
  ], easeInOut);
}

function workflowMarkup(phase) {
  return '<ol class="workflow" aria-label="开放日拍摄流程">' + workflow.map((step, index) => {
    const state = index === phase ? ' aria-current="step"' : index < phase ? ' class="past"' : '';
    return `<li${state}>${step}</li>`;
  }).join('') + '</ol>';
}

const brandScene = scenes.find(scene => scene.id === 'overview');
const brandSuffix = '工作台';
const brandPrefix = brandScene.title.slice(0, -brandSuffix.length);
const [nameBefore, nameAfter] = brandPrefix.split('电');
const nameGlyphs = '<text x="960" y="520" text-anchor="middle" textLength="1216" lengthAdjust="spacingAndGlyphs">' +
  `<tspan class="portal-side">${nameBefore}</tspan>电<tspan class="portal-side">${nameAfter}<tspan class="brand-accent">${brandSuffix}</tspan></tspan></text>`;
const voteButton = `button[data-poll="${pollId}"]`;
const projectButton = `button[data-mid="${projectId}"]`;
const enrollmentButton = '#sheetbox button[data-act="join"][data-pid="film-camera"]';

function brandMarkup() {
  return `<svg class="portal-name" width="1920" height="1080" aria-hidden="true">${nameGlyphs}</svg>`;
}

function copyMarkup(scene) {
  if (!scene.title) return '';
  let title = scene.title;
  let extras = '';
  if (scene.copyMotion === 'paper') {
    const [lead, subject] = title.split(' · ');
    title = `<span>${lead} · </span><em>${subject}</em>`;
  } else if (scene.copyMotion === 'blur') {
    const runs = title.split(/(\n| · )/);
    title = runs.map(run => run === '\n' ? '<br>' : `<span>${run}</span>`).join('');
  }
  if (scene.topic) {
    extras = `<div class="topic" aria-label="${scene.topic}"><span class="topic-typing" aria-hidden="true"></span>` +
      `<span class="topic-pill" aria-hidden="true">${scene.topic}</span></div>`;
  }
  return `<div class="copy ${scene.copyMotion ? 'copy-' + scene.copyMotion : ''}"><h1>${title}</h1>${extras}<p>${scene.caption}</p>` +
    (scene.id === 'overview' ? workflowMarkup() : '') + '</div>';
}

function workbenchMarkup(scene) {
  if (scene.id === 'overview') return copyMarkup(scene) + brandMarkup();
  const contents = copyMarkup(scene) +
    '<div class="display"><iframe tabindex="-1" title="' + (scene.role || '全台总览') + '实际页面"></iframe></div>' +
    (scene.second || scene.climax ? '<div class="display-secondary"><iframe tabindex="-1" title="协作端实际页面"></iframe></div>' : '') +
    (scene.climax ? '<i class="signal-edge" aria-hidden="true"></i><div class="receipt"><div class="receipt-surface"></div><div class="receipt-line"></div>' +
      '<div class="receipt-details"><strong></strong><p></p></div></div>' : '') +
    (scene.phase !== undefined ? workflowMarkup(scene.phase) : '');
  if (!scene.portal) return contents;
  return brandMarkup() + `<div class="portal-lead" aria-hidden="true"><p>${brandScene.caption}</p>${workflowMarkup()}</div>` +
    '<svg class="portal-defs" aria-hidden="true"><defs>' +
    '<mask id="dashboard-glyphs" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080" mask-type="alpha">' +
    `<g class="portal-glyphs">${nameGlyphs}</g><rect class="portal-fill" width="1920" height="1080" opacity="0"/>` +
    '</mask></defs></svg><div class="portal-sheet">' + contents + '</div>';
}

async function loadFrame(frame, url, selector) {
  const previous = frame.contentDocument;
  const source = new URL(url, location.href);
  source.searchParams.set('at', active.at);
  frame.src = source.href;
  const loaded = await waitFor(() => {
    const doc = frame.contentDocument;
    return doc && doc !== previous && doc.querySelector(selector) ? doc : null;
  }, url);
  await loaded.fonts.ready;
  return loaded;
}

function revealPanel(panel, start, pose, frames = 24) {
  addMotion(panel, start, frames, [
    { opacity: start === 0 ? .18 : 0, transform: pose, easing: easeOut },
    { opacity: 1, offset: .72, transform: 'translateX(-5px) translateY(-4px) scale(1.017)', easing: 'ease-in-out' },
    { opacity: 1, transform: 'none' },
  ], 'linear');
}

function animateCopy(section) {
  const copy = section.querySelector('.copy');
  if (!copy) return;
  const { copyAt: start, copyMotion, topic, secondAt } = active;
  const heading = copy.querySelector('h1');
  const caption = copy.querySelector('p');
  function blurSlide(node, at, distance) {
    addMotion(node, at, 19, [
      { transform: `translateY(${distance}px)`, filter: 'blur(9px)', opacity: 0 },
      { transform: 'translateY(0)', filter: 'blur(0)', opacity: 1 },
    ], 'cubic-bezier(.215,.61,.355,1)');
  }
  if (active.id === 'overview') {
    blurSlide(caption, start + 9, 18);
    rise(copy.querySelector('.workflow'), start + 16, 20, 12);
  } else if (copyMotion === 'blur') {
    [...heading.children].filter(node => node.tagName === 'SPAN').forEach((node, index) => blurSlide(node, start + index * 4, 32));
    blurSlide(caption, start + 9, 19);
  } else if (copyMotion === 'paper') {
    [...heading.children].forEach((node, index) => addMotion(node, start + index * 5, 13, [
      { transform: 'scale(1.22)', filter: 'blur(7px)', opacity: 0 },
      { transform: 'scale(1)', filter: 'blur(0)', opacity: 1 },
    ]));
    addMotion(heading, start + 10, 17, [{ '--press': '0%' }, { '--press': '100%' }]);
    blurSlide(caption, start + 11, 14);
  } else if (copyMotion === 'hashtag') {
    const typing = copy.querySelector('.topic-typing');
    const pill = copy.querySelector('.topic-pill');
    const text = '#' + topic;
    const typeAt = start + 9;
    const press = typeAt + 21;
    const dock = secondAt - 14;
    effects.push(frame => {
      typing.hidden = calm || frame < typeAt || frame >= press;
      if (!typing.hidden) typing.textContent = text.slice(0, Math.floor((frame - typeAt) / 4) + 1);
      pill.hidden = !calm && frame < press;
    });
    addMotion(pill, dock, 14, [
      { transform: 'translate(-180px, 16px) scale(1.27)' }, { transform: 'none' },
    ], easeInOut);
    rise(heading, start, 20);
    blurSlide(caption, start + 7, 16);
  } else {
    rise(heading, start, 20);
    rise(caption, start + 5, 20);
  }
}

function openTitlePortal(section) {
  const sheet = section.querySelector('.portal-sheet');
  const type = section.querySelector('.portal-name');
  const lead = section.querySelector('.portal-lead');
  const glyphs = section.querySelector('.portal-glyphs');
  const sides = glyphs.querySelectorAll('.portal-side');
  const fill = section.querySelector('.portal-fill');
  const clamp = value => Math.max(0, Math.min(1, value));
  effects.push(frame => {
    const travel = clamp((frame - 6) / 41);
    const progress = travel < .5 ? 4 * travel ** 3 : 1 - (-2 * travel + 2) ** 3 / 2;
    const zoom = 36 ** progress;
    // Recenter on the upright stroke of 电. The destination stays fixed at its reading size.
    glyphs.setAttribute('transform', `translate(${732 + 228 * progress} ${455 + 85 * progress}) scale(${zoom}) translate(-732 -455)`);
    for (const side of sides) side.setAttribute('opacity', 1 - clamp((frame - 15) / 9));
    fill.setAttribute('opacity', clamp((frame - 37) / 11));
    type.style.opacity = calm ? 0 : 1 - clamp((frame - 4) / 14);
    lead.style.opacity = calm ? 0 : 1 - clamp((frame - 6) / 19);
    sheet.classList.toggle('portal-complete', calm || frame >= 48);
  });
}

function startSceneMotion(id, section) {
  const display = section.querySelector('.display');
  if (id === 'open') {
    effects.push(assembleDashboard(prepareDashboard(app), calm));
    openTitlePortal(section);
  } else if (id !== 'overview') {
    const poses = {
      plan: 'perspective(1180px) translateY(48px) rotateX(-8deg) scale(.974)',
      participate: 'perspective(1050px) translateX(-103px) rotateY(-17deg) scale(.92)',
      enroll: 'translateY(38px) scale(.971)',
      attendance: 'translateY(38px) scale(1.015)',
      duty: 'translateY(51px) scale(.98)',
      report: 'perspective(1050px) translate3d(-150px,46px,-140px) rotateY(-21deg) scale(.93)',
      resolve: 'translateY(35px) scale(.98)',
      review: 'perspective(1280px) translateY(95px) rotateX(15deg) scale(.96)',
      team: 'perspective(1250px) translateX(-92px) rotateY(-18deg) scale(.95)',
    };
    revealPanel(display, active.panelAt, poses[id], 23);
  }
  if (id === 'attendance') {
    const copy = section.querySelector('.copy');
    const x = (1920 - copy.offsetWidth) / 2 - copy.offsetLeft;
    const y = 490 - copy.offsetTop;
    addMotion(copy, active.panelAt, 20, [
      { transform: `translate(${x}px, ${y}px) scale(1.2)` }, { transform: 'none' },
    ], easeInOut);
  }
  if (id === 'resolve') {
    addMotion(display, active.cues.save + 4, 24, [
      { scale: 1 }, { scale: .716 },
    ], easeInOut);
    addMotion(section.querySelector('.signal-edge'), active.cues.deliver - 13, 38, [
      { opacity: 0, transform: 'scaleX(.04)', easing: easeOut },
      { opacity: .95, transform: 'scaleX(1)', offset: .61, easing: 'ease-in-out' },
      { opacity: .36, transform: 'scaleX(1)' },
    ], 'linear');
  }
  animateCopy(section);
}

async function load(id) {
  active = scenes.find(scene => scene.id === id);
  if (!active) throw new Error('未找到镜头 ' + id);
  app = undefined;
  peer = undefined;
  motions = [];
  effects = [];
  handled = new Set();
  selection = undefined;
  processed = undefined;
  received = undefined;
  const section = document.createElement('section');
  section.className = [
    'scene', active.light ? 'light' : '',
    id === 'open' ? 'opening' : '', id === 'close' ? 'closing' : '',
  ].join(' ');
  section.dataset.shot = id;
  section.innerHTML = id === 'recap' ? recapMarkup() : id === 'close' ? closeMarkup() : workbenchMarkup(active);
  stage.replaceChildren(section);
  if (id === 'recap') {
    await document.fonts.ready;
    effects.push(cyclePill(section, calm));
  } else if (id === 'close') {
    await document.fonts.ready;
    closeMotion(section);
  } else if (id === 'overview') {
    await document.fonts.ready;
    animateCopy(section);
  } else {
    const frame = section.querySelector('.display iframe');
    app = await loadFrame(frame, active.page, active.target);
    if (id === 'review') app.defaultView.setRepRef(projectId);
    if (id === 'participate') {
      click(voteButton);
      click('input[name="poll-opt"][value="op-2"]');
    }
    if (id === 'enroll') {
      click(projectButton);
      await waitFor(() => app.querySelector(enrollmentButton), '拍摄岗位报名');
    }
    if (id === 'resolve') {
      selection = await waitFor(() => findByText(app, '#app tr', reportText), '成员提交的上报');
      selection.classList.add('focus-row');
    }
    if (active.second) {
      const secondary = section.querySelector('.display-secondary');
      peer = await loadFrame(secondary.querySelector('iframe'), active.second, active.secondTarget || '#app .kb');
      if (id === 'participate') {
        await waitFor(() => findByText(peer, '.tabs button', '时间投票'), '管理员时间投票').then(button => button.click());
      }
      if (id === 'enroll') {
        await waitFor(() => findByText(peer, '.tabs button', '项目与报名'), '管理端项目').then(button => button.click());
      }
      const direction = id === 'duty' ? -1 : 1;
      revealPanel(secondary, active.secondAt ?? 27,
        `perspective(1000px) translate3d(${direction * 155}px,47px,-112px) rotateY(${direction * 26}deg) scale(.93)`, 25);
    }
    startSceneMotion(id, section);
  }
  await paint(0);
}

function findByText(doc, selector, text) {
  return [...doc.querySelectorAll(selector)].find(element => element.textContent.includes(text));
}

function click(selector) {
  const element = app.querySelector(selector);
  if (!element) throw new Error('演示控件不可用：' + selector);
  element.click();
  return element;
}

function ripple(target, start) {
  if (!target) return;
  target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  const { x, y, width, height } = target.getBoundingClientRect();
  if (!width || !height) return;
  const doc = target.ownerDocument;
  const marker = doc.createElement('i');
  marker.className = 'presentation-ripple';
  marker.setAttribute('aria-hidden', 'true');
  marker.style.left = `${x + width / 2}px`;
  marker.style.top = `${y + height / 2}px`;
  doc.body.append(marker);
  addMotion(marker, start, 27, [
    { opacity: .9, transform: 'translate(-50%, -50%) scale(.32)' },
    { opacity: 1, transform: 'translate(-50%, -50%) scale(.32)', offset: 10 / 27, easing: easeOut },
    { opacity: 0, transform: 'translate(-50%, -50%) scale(1)' },
  ], 'linear');
  effects.push(frame => { if (frame >= start + 27) marker.remove(); });
}

async function cue(name, frame, action, target) {
  const at = active.cues[name];
  const preview = name + '-ripple';
  if (!calm && target && frame >= at - 10 && !handled.has(preview)) {
    handled.add(preview);
    ripple(typeof target === 'string' ? app.querySelector(target) : target(), at - 10);
  }
  if (frame < at || handled.has(name)) return;
  handled.add(name);
  await action(at);
}

function type(selector, text, frame, start) {
  if (frame < start) return;
  const element = app.querySelector(selector);
  if (element) element.value = text.slice(0, Math.floor((frame - start) / 3) + 1);
}

async function actions(frame) {
  if (active.id === 'plan') {
    const create = 'button[onclick="openNewMeeting()"]';
    const poll = '#nm-time-seg [data-tm="poll"]';
    await cue('create', frame, at => {
      click(create);
      app.querySelector('#nm-title').value = '开放日拍摄筹备会';
      rise(app.querySelector('#mask .modal'), at, 19, 12);
    }, create);
    await cue('pollMode', frame, () => click(poll), poll);
  }
  if (active.id === 'participate') {
    await cue('submitVote', frame, async () => {
      click('#poll-go');
      await waitFor(() => !app.querySelector('#mask.on'), '投票已提交');
      const mirror = stage.lastElementChild.querySelector('.display-secondary iframe');
      peer = await loadFrame(mirror, active.second.replace('#', '&take=voted#'), active.secondTarget);
      await waitFor(() => findByText(peer, '.tabs button', '时间投票'), '已更新的投票统计').then(button => button.click());
    }, '#poll-go');
  }
  if (active.id === 'enroll') {
    await cue('enroll', frame, async at => {
      click(enrollmentButton);
      const badge = await waitFor(() => findByText(app, '#app .tag', '已报名'), '成员报名结果');
      badge.scrollIntoView({ block: 'center' });
      rise(badge, at, 15, 7);
      const mirror = stage.lastElementChild.querySelector('.display-secondary iframe');
      peer = await loadFrame(mirror, 'demo-admin.html?presentation&dept=wenti&take=enrolled#/meet/' + projectId, '.ph h1');
      findByText(peer, '.tabs button', '项目与报名')?.click();
    }, enrollmentButton);
  }
  if (active.id === 'attendance') {
    const enlarge = 'button[onclick^="openQR("]';
    await cue('enlarge', frame, async at => {
      click(enlarge);
      const qr = await waitFor(() => app.querySelector('#qrMask.on svg'), '全屏二维码');
      rise(qr, at, 20, 14);
    }, enlarge);
  }
  if (active.id === 'duty') {
    const request = () => peer.querySelector('.today button[data-date], #app button[data-date]');
    await cue('requestSwap', frame, at => {
      request().click();
      rise(peer.querySelector('#sheetbox'), at, 18, 12);
    }, request);
  }
  if (active.id === 'report') {
    if (frame < active.cues.submit) {
      if (frame >= active.cues.typing) app.querySelector('#rtext').classList.add('focus-control');
      type('#rtext', reportText, frame, active.cues.typing);
    }
    await cue('submit', frame, async at => {
      app.querySelector('#rtext').value = reportText;
      click('#rgo');
      const card = await waitFor(() => findByText(app, '#app .card', reportText), '成员已提交');
      card.classList.add('focus-row');
      rise(card, at, 20, 16);
    }, '#rgo');
  }
  if (active.id === 'resolve') {
    await cue('handle', frame, async at => {
      selection.querySelector('button').click();
      await waitFor(() => app.querySelector('#hr-status'), '处理表单');
      rise(app.querySelector('#mask .modal'), at, 20, 16);
    }, () => selection.querySelector('button'));
    if (frame >= active.cues.reply && frame < active.cues.save) {
      const status = app.querySelector('#hr-status');
      status.value = '处理完成';
      type('#hr-reply', repairText, frame, active.cues.reply);
    }
    await cue('save', frame, async at => {
      app.querySelector('#hr-status').value = '处理完成';
      app.querySelector('#hr-reply').value = repairText;
      click('button[onclick^="doHandleReport("]');
      processed = await waitFor(() => {
        const found = findByText(app, '#app tr', reportText);
        return found?.textContent.includes(repairText) ? found : null;
      }, '上报处理完成');
      processed.classList.add('focus-row');
      processed.scrollIntoView({ block: 'nearest' });
      app.querySelector('#toast')?.classList.remove('on');
      rise(processed, at, 18, 5);
      const phone = stage.lastElementChild.querySelector('.display-secondary');
      peer = await loadFrame(phone.querySelector('iframe'), 'demo-member.html?presentation#report', '#rtext');
      received = await waitFor(() => findByText(peer, '#app .card', repairText), '成员端收到办结回执');
      received.classList.add('focus-row', 'receipt-destination');
      received.scrollIntoView({ block: 'center' });
      received.style.visibility = 'hidden';
      revealPanel(phone, at + 7, 'perspective(1050px) translate3d(177px,65px,-200px) rotateY(23deg) scale(.88)', 24);
    }, 'button[onclick^="doHandleReport("]');
    await cue('deliver', frame, async at => {
      const section = stage.lastElementChild;
      const result = section.querySelector('.receipt');
      result.querySelector('.receipt-line').textContent = reportText;
      result.querySelector('strong').textContent = '成员端 · ' + received.querySelector('.tag').textContent.trim();
      result.querySelector('p').textContent = repairText;
      const phone = section.querySelector('.display-secondary iframe');
      const stageRect = stage.getBoundingClientRect();
      const phoneRect = phone.getBoundingClientRect();
      const nativeRect = received.getBoundingClientRect();
      const stageScale = stageRect.width / 1920;
      const phoneScale = phoneRect.width / (phone.offsetWidth * stageScale);
      result.style.left = ((phoneRect.left - stageRect.left) / stageScale + nativeRect.left * phoneScale) + 'px';
      result.style.top = ((phoneRect.top - stageRect.top) / stageScale + nativeRect.top * phoneScale) + 'px';
      result.style.width = nativeRect.width * phoneScale + 'px';
      result.style.height = nativeRect.height * phoneScale + 'px';
      const update = transferResult({ stage, iframe: section.querySelector('.display iframe'),
        row: processed, result, calm });
      effects.push(frame => {
        update(frame - at);
        if (frame >= at + 34 || calm && frame >= at) {
          received.style.visibility = 'visible';
          result.style.visibility = 'hidden';
        }
      });
    });
  }
  if (active.id === 'review') {
    const archive = 'button[onclick^="toggleArchive("]';
    await cue('viewArchive', frame, async at => {
      app.defaultView.go('/meet/' + projectId);
      await waitFor(() => findByText(app, '.tabs button', '活动相关信息'), '活动详情').then(button => button.click());
      placePage(app.querySelector('#app'), at);
    });
    await cue('archive', frame, async at => {
      click(archive);
      findByText(app, '.tabs button', '活动相关信息').click();
      const saved = await waitFor(() => findByText(app, '.note', '已归档'), '归档已锁定');
      saved.classList.add('focus-control', 'archive-proof');
      placePage(app.querySelector('#app'), at);
    }, archive);
  }
}

async function paint(frame) {
  if (app) await actions(frame);
  for (const { animation, start, frames } of motions) {
    animation.currentTime = Math.max(0, Math.min(frames, frame - start)) / fps * 1000;
  }
  for (const effect of effects) effect(frame);
}

function reset() {
  sessionStorage.removeItem('xqd_presentation_state');
}

window.presentation = { load, paint, reset };

function syncButton() { play.textContent = playing ? '暂停' : '播放'; }

async function run(startingAt) {
  const token = ++playback;
  let started = performance.now() - startingAt * 1000 / fps;
  playing = true;
  syncButton();
  try {
    while (token === playback && position < total) {
      let frame = Math.min(total - 1, Math.floor((performance.now() - started) * fps / 1000));
      const scene = scenes.find(scene => frame >= scene.from && frame < scene.from + scene.frames);
      if (scene.id !== active?.id) {
        await load(scene.id);
        if (token !== playback) return;
        frame = Math.max(scene.from, startingAt);
        started = performance.now() - frame * 1000 / fps;
      }
      await paint(frame - scene.from);
      position = frame + 1;
      await new Promise(requestAnimationFrame);
    }
  } catch (error) {
    alert.textContent = error.message;
  } finally {
    if (token === playback) {
      playing = false;
      syncButton();
    }
  }
}

function stop() {
  playing = false;
  playback += 1;
  syncButton();
}

if (!capture) {
  reset();
  load(scenes[0].id).then(() => paint(scenes[0].frames - 1)).catch(error => { alert.textContent = error.message; });
  play.onclick = () => {
    if (playing) { stop(); return; }
    if (position === 0 || position === total) {
      reset();
      position = 0;
      active = undefined;
    }
    void run(position);
  };
  restart.onclick = () => {
    stop();
    reset();
    active = undefined;
    position = 0;
    alert.textContent = '';
    void run(0);
  };
}
