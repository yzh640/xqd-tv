// Frame functions adapted from the selected video-shotcraft Gallery examples.
const clamp = n => Math.max(0, Math.min(1, n));
const span = (f, a, b) => clamp((f - a) / (b - a));
const lerp = (a, b, p) => a + (b - a) * p;
export function spring(frame, duration, damping = .68) {
  if (frame <= 0) return 0;
  if (frame >= duration) return 1;
  const t = frame / duration * 10;
  const frequency = Math.sqrt(1 - damping ** 2);
  const decay = Math.exp(-damping * t);
  return 1 - decay * (Math.cos(frequency * t) + damping / frequency * Math.sin(frequency * t));
}

export function prepareDashboard(doc) {
  const app = doc.querySelector('#app');
  doc.body.classList.add('screen-dashboard');
  const groups = new Map();
  const grid = doc.createElement('div');
  grid.className = 'screen-grid';
  const label = new Map([['进行中与未来活动', 'schedule'], ['今日值班', 'duty'], ['异常上报', 'alerts']]);
  for (const heading of [...app.querySelectorAll(':scope > .sec-title')]) {
    const key = label.get(heading.querySelector('h2')?.textContent.trim());
    if (!key || !heading.nextElementSibling?.classList.contains('panel')) continue;
    const wrapper = doc.createElement('section');
    wrapper.dataset.area = key;
    wrapper.append(heading.nextElementSibling);
    wrapper.prepend(heading);
    grid.append(wrapper);
    groups.set(key, wrapper);
  }
  const week = app.querySelector('.week-grid')?.closest('.panel');
  if (week) {
    week.dataset.area = 'week';
    grid.append(week);
    groups.set('week', week);
  }
  app.append(grid);
  return { groups, rail: doc.querySelector('.rail'), title: app.querySelector('.ph') };
}

export function assembleDashboard({ groups, rail, title }, calm) {
  const tracks = [
    [rail, 2, -310, 0, -12], [title, 9, 0, -160, 8],
    [groups.get('schedule'), 17, -570, 98, -15], [groups.get('alerts'), 27, 640, -100, 13],
    [groups.get('duty'), 36, 550, 180, 12], [groups.get('week'), 45, 70, 370, -10],
  ].filter(([node]) => node);
  return frame => {
    for (const [node, start, x, y, turn] of tracks) {
      const progress = spring(frame - start, 40);
      const left = 1 - progress;
      node.style.opacity = span(frame, start, start + 13);
      node.style.transform = calm || progress === 1 ? 'none'
        : `perspective(1100px) translate3d(${x * left}px,${y * left}px,${-240 * left}px) rotateY(${turn * left}deg) scale(${1 - .11 * left})`;
    }
  };
}

export function transferResult({ stage, iframe, row, result, calm }) {
  const stageBounds = stage.getBoundingClientRect();
  const scale = stageBounds.width / 1920;
  const iframeBounds = iframe.getBoundingClientRect();
  const sourceBounds = row.getBoundingClientRect();
  const resultBounds = result.getBoundingClientRect();
  const innerScale = iframeBounds.width / (iframe.offsetWidth * scale);
  const source = {
    x: (iframeBounds.left - stageBounds.left) / scale + sourceBounds.left * innerScale,
    y: (iframeBounds.top - stageBounds.top) / scale + sourceBounds.top * innerScale,
    w: sourceBounds.width * innerScale, h: sourceBounds.height * innerScale,
  };
  const target = {
    x: (resultBounds.left - stageBounds.left) / scale, y: (resultBounds.top - stageBounds.top) / scale,
    w: result.offsetWidth, h: result.offsetHeight,
  };
  const contents = [...result.children];
  const skin = result.querySelector('.receipt-surface');
  const move = elapsed => {
    if (elapsed < 0) return;
    const progress = calm ? 1 : spring(elapsed, 34, .72);
    const midY = Math.min(source.y, target.y) - 245;
    const y = (1 - progress) ** 2 * source.y + 2 * (1 - progress) * progress * midY + progress ** 2 * target.y;
    result.style.visibility = 'visible';
    result.style.transform = progress === 1 ? 'none' : `translate(${lerp(source.x, target.x, progress) - target.x}px,${y - target.y}px)`;
    skin.style.transform = `scale(${lerp(source.w / target.w, 1, progress)},${lerp(source.h / target.h, 1, progress)})`;
    contents[1].style.opacity = clamp(1 - progress * 2.2);
    contents[2].style.opacity = clamp((progress - .45) / .55);
    row.classList.toggle('receipt-transit', elapsed < 34 && !calm);
  };
  return move;
}

export function cyclePill(section, calm) {
  const clip = section.querySelector('.pill-window');
  const list = section.querySelector('.pill-lines');
  const wrap = section.querySelector('.pill-wrap');
  const before = section.querySelector('.pill-before');
  const after = section.querySelector('.pill-after');
  const ghosts = [...section.querySelectorAll('.pill-ghost')];
  const labels = [...list.querySelectorAll('span')];
  const widths = labels.map(node => node.offsetWidth + 96);
  const height = clip.offsetHeight;
  const max = Math.max(...widths);
  wrap.style.width = `${max}px`;
  return frame => {
    const position = [19, 43, 67].reduce((sum, start) => {
      const progress = span(frame, start, start + 16);
      const eased = progress < .5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
      return sum + (calm ? Math.round(progress) : eased);
    }, 0);
    const active = Math.floor(position);
    const nearest = Math.round(position);
    const width = lerp(widths[active], widths[Math.min(labels.length - 1, active + 1)], position - active);
    const inset = (max - width) / 2;
    clip.style.clipPath = `inset(0 ${inset}px round 999px)`;
    before.style.transform = `translateX(${inset}px)`;
    after.style.transform = `translateX(${-inset}px)`;
    list.style.transform = `translateY(${-position * height}px)`;
    ghosts.forEach((ghost, index) => {
      ghost.textContent = labels[nearest + (index ? 1 : -1)]?.textContent || '';
      ghost.style.opacity = calm ? 0 : .15 * (1 - .6 * Math.min(1, Math.abs(position - nearest) * 3));
      ghost.style.transform = `translate(-50%,${-(position - nearest) * height / 2}px)`;
    });
  };
}
