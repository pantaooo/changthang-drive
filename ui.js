import { bikes, gearFor } from './bike.js';
import { ROUTES, roadX, roadY, LENGTH } from './route.js';
import { LIGHTS, WEATHERS } from './atmosphere.js';

const BASE_ALTITUDE = 4718;
const MAX_KMH = 140;
const LIMIT_KMH = 100;
const ARC_START = 135; // SVG 角度：0° 指向右，顺时针为正
const ARC_SWEEP = 270;
const PAD_LABELS = {
  xbox: { b: 'B', a: 'A', x: 'X', y: 'Y', lt: 'LT', rt: 'RT', menu: 'Menu', view: 'View' },
  ps: { b: '○', a: '×', x: '□', y: '△', lt: 'L2', rt: 'R2', menu: 'Options', view: 'Create' },
  shanwan: { b: '○', a: '×', x: '□', y: '△', lt: 'L1/L2', rt: 'R1/R2', menu: 'Start', view: 'Select' },
};
const TOAST_MS = 3200;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angleOf = (kmh) => ARC_START + (clamp(kmh, 0, MAX_KMH) / MAX_KMH) * ARC_SWEEP;
const altitudeAt = (s) => Math.round(BASE_ALTITUDE + roadY(s));

function polar(r, deg) {
  const a = (deg * Math.PI) / 180;
  return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
}

function arc(r, from, to) {
  return `M${polar(r, from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${polar(r, to)}`;
}

function buildDial(dial) {
  let svg = `<path class="rail" d="${arc(92, ARC_START, ARC_START + ARC_SWEEP)}"/>`;
  svg += `<path class="limit" d="${arc(95, angleOf(LIMIT_KMH), ARC_START + ARC_SWEEP)}"/>`;
  for (let v = 0; v <= MAX_KMH; v += 2) {
    const major = v % 20 === 0;
    const mid = !major && v % 10 === 0;
    const inner = major ? 77 : mid ? 82 : 86;
    const cls = `tick${major ? ' major' : mid ? ' mid' : ''}${v >= LIMIT_KMH ? ' high' : ''}`;
    svg += `<path class="${cls}" d="M${polar(inner, angleOf(v))}L${polar(90, angleOf(v))}"/>`;
  }
  for (let v = 0; v <= MAX_KMH; v += 20) {
    const [x, y] = polar(61, angleOf(v)).split(' ');
    svg += `<text x="${x}" y="${y}">${v}</text>`;
  }
  svg += `<path class="sweep" pathLength="100" stroke-dasharray="0 100" d="${arc(92, ARC_START, ARC_START + ARC_SWEEP)}"/>`;
  dial.innerHTML = svg;
  return dial.querySelector('.sweep');
}

// 路线朝向与前方弯道。约定 roadX 增大表示向右。
function roadHeading(s) {
  const a = clamp(s - 4, 0, LENGTH);
  const b = clamp(s + 4, 0, LENGTH);
  return b > a ? Math.atan2(roadX(b) - roadX(a), b - a) : 0;
}

function nextTurn(s) {
  for (let d = 0; d <= 240 && s + d < LENGTH - 40; d += 10) {
    const delta = roadHeading(s + d + 45) - roadHeading(s + d);
    if (Math.abs(delta) > 0.15) return { d, right: delta > 0, sharp: Math.abs(delta) > 0.45 };
  }
  return null;
}

function formatTime(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  const m = Math.floor(tenths / 600);
  const s = ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export function createUI(action, input) {
  const $ = (id) => document.getElementById(id);
  const root = $('ui');
  const el = Object.fromEntries(
    ['bike-brand', 'start-setup', 'altitude', 'btn-camera', 'btn-sound', 'notice', 'notice-text', 'dial', 'needle', 'speed', 'gear',
      'turn', 'turn-text', 'route-name', 'remain', 'track', 'fill', 'car', 'keys', 'restore', 'pause', 'finish',
      'help', 'help-toggle', 'finish-title', 'finish-alt', 'finish-time', 'finish-speed', 'loader', 'loader-title',
      'loader-text', 'reload', 'pad-keys', 'pad-toast', 'pad-toast-text', 'pad-note'].map((id) => [id, $(id)]),
  );
  for (const picker of root.querySelectorAll('.bike-picker')) {
    const label = document.createElement('span');
    label.textContent = '座驾';
    picker.append(label);
    for (const bike of bikes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.action = 'selectBike';
      button.dataset.bike = bike.id;
      button.textContent = bike.name;
      button.title = bike.color;
      button.style.setProperty('--paint', bike.swatch);
      picker.append(button);
    }
  }
  const picks = {
    route: { label: '路段', action: 'selectRoute', items: ROUTES },
    light: { label: '光线', action: 'selectLight', items: LIGHTS },
    weather: { label: '天气', action: 'selectWeather', items: WEATHERS },
  };
  for (const box of root.querySelectorAll('.pick[data-picker]')) {
    const key = box.dataset.picker;
    const spec = picks[key];
    if (!spec) continue;
    const label = document.createElement('span');
    label.textContent = spec.label;
    box.append(label);
    for (const item of spec.items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.action = spec.action;
      button.dataset.id = item.id;
      button.textContent = item.name;
      button.title = item.blurb ? `${item.label} · ${item.blurb}` : item.name;
      button.setAttribute('aria-pressed', 'false');
      box.append(button);
    }
  }
  const choices = [...root.querySelectorAll('[data-bike]')];
  const routeChoices = [...root.querySelectorAll('.pick[data-picker="route"] button')];
  const lightChoices = [...root.querySelectorAll('.pick[data-picker="light"] button')];
  const weatherChoices = [...root.querySelectorAll('.pick[data-picker="weather"] button')];
  const lakeHud = $('lake-hud'), bearing = $('bike-bearing');
  const lakeStatus = $('lake-status'), lakeHint = $('lake-hint');
  const gas = root.querySelector('.pedals .gas'), back = root.querySelector('.pedals .back');
  const resume = el.pause.querySelector('[data-action="pause"]');
  const recover = el.pause.querySelector('[data-action="reset"]');
  let activeBike = null;
  let activeRoute = null;
  let activeLight = null;
  let activeWeather = null;
  let activeBusy = null;
  const nodes = [...el.track.querySelectorAll('.node')];
  const hudParts = [...root.querySelectorAll('.hud, .touch, .restore')];
  const sweep = buildDial(el.dial);

  const setText = (node, value) => {
    const text = String(value);
    if (node.textContent !== text) node.textContent = text;
  };

  // ---------- 触屏：按指针计数，支持多指 ----------
  const holds = [...root.querySelectorAll('[data-hold]')].map((button) => ({
    button,
    key: button.dataset.hold,
    pointers: new Set(),
  }));

  function setHold(hold, id, down) {
    const before = hold.pointers.size > 0;
    if (down) hold.pointers.add(id);
    else hold.pointers.delete(id);
    const after = hold.pointers.size > 0;
    if (before === after) return; // 不覆盖键盘写入的状态
    input[hold.key] = after;
    hold.button.classList.toggle('held', after);
  }

  function releaseAll() {
    for (const hold of holds) {
      for (const id of [...hold.pointers]) setHold(hold, id, false);
    }
  }

  for (const hold of holds) {
    hold.button.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      try { hold.button.setPointerCapture(event.pointerId); } catch { /* 指针已失效 */ }
      setHold(hold, event.pointerId, true);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      hold.button.addEventListener(type, (event) => setHold(hold, event.pointerId, false));
    }
  }
  $('touch').addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

  const enableTouch = () => root.classList.add('is-touch');
  if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) enableTouch();
  window.addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch') enableTouch(); }, true);

  // ---------- 按钮 ----------
  let startS = null;
  let driving = false;

  function setHelp(open) {
    el.help.hidden = !open;
    el['help-toggle'].setAttribute('aria-expanded', String(open));
  }

  // 鼠标点击不抢焦点，避免之后的空格（后刹）误触按钮
  root.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.ui === 'help') setHelp(el.help.hidden);
    const name = button.dataset.action;
    if (!name) return;
    if (event.detail > 0) button.blur();
    if (name === 'restart') {
      releaseAll();
      startS = null;
      driving = false;
    }
    action(name, button.dataset.id ?? button.dataset.bike);
    // 暂停菜单里的回正 / 隐藏界面：执行后直接回到画面
    if (overlay === 'pause' && (name === 'reset' || name === 'hud')) action('pause');
  });
  el.reload.addEventListener('click', () => window.location.reload());

  if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) {
    root.querySelector('.fs').hidden = true;
  }

  // ---------- 手柄提示 ----------
  const padKeys = [...root.querySelectorAll('[data-pad]')];
  let padOn = false;
  let padType = 'xbox';
  let toastTimer = 0;
  let justLost = false; // 断开提示仍在时限内
  let lostInPause = false;
  let helpAuto = false;

  // 手柄无法点“帮助”，暂停时直接展开键位表
  function autoHelp() {
    helpAuto = padOn && overlay === 'pause';
    if (helpAuto) setHelp(true);
  }

  function toast(text) {
    setText(el['pad-toast-text'], text);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = 0;
      justLost = false;
      el['pad-toast'].hidden = true;
    }, TOAST_MS);
  }

  function syncPad(state) {
    const on = !!state.gamepad;
    const type = PAD_LABELS[state.padType] ? state.padType : 'xbox';
    const changed = on !== padOn;
    if (on && (changed || type !== padType)) {
      padType = type;
      for (const node of padKeys) setText(node, PAD_LABELS[type][node.dataset.pad]);
    }
    if (!changed) return;
    padOn = on;
    justLost = !on;
    if (on) lostInPause = false;
    root.classList.toggle('is-pad', on);
    toast(on
      ? `手柄已连接 · 按 ${PAD_LABELS[padType].menu} 查看键位`
      : `手柄已断开 · 已恢复${root.classList.contains('is-touch') ? '触屏' : '键盘'}操作`);
    if (on) autoHelp();
    else if (helpAuto) {
      helpAuto = false;
      setHelp(false);
    }
  }

  function refreshPadMessages() {
    if (overlay !== 'pause') lostInPause = false;
    else if (justLost) lostInPause = true;
    el['pad-note'].hidden = !lostInPause;
    if (lostInPause) {
      setText(el['pad-note'], root.classList.contains('is-touch') ? '手柄已断开 · 轻触即可继续' : '手柄已断开 · 可按 P 继续');
    }
    el['pad-toast'].hidden = !toastTimer || overlay !== null;
  }

  // ---------- 每帧刷新 ----------
  let shownKmh = 0;
  let lastSeconds = 0;
  let lastTurnS = null;
  let overlay = null;
  let failed = false;

  function showOverlay(next, state) {
    if (next === overlay) return;
    overlay = next;
    releaseAll();
    setHelp(false);
    el.pause.hidden = next !== 'pause';
    el.finish.hidden = next !== 'finish';
    root.classList.toggle('is-overlay', next !== null);
    root.classList.toggle('is-finished', next === 'finish');
    for (const part of hudParts) part.inert = next !== null;

    if (next === 'finish') {
      const seconds = Math.max(0, state.seconds || 0);
      setText(el['finish-alt'], altitudeAt(LENGTH));
      setText(el['finish-time'], formatTime(seconds));
      setText(el['finish-speed'], seconds > 0 ? Math.round((LENGTH / seconds) * 3.6) : 0);
    }
    autoHelp();
    // 焦点落在对话框本身，按住中的驾驶键不会误触按钮
    if (next) el[next].focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }

  function update(state) {
    // 指针和物理时钟同步，暂停时冻结，重开时归零。
    const dt = clamp(state.seconds - lastSeconds, 0, 0.1);
    // 手柄重开不经过界面按钮，靠时钟归零识别
    if (!state.seconds && lastSeconds > 0) {
      startS = null;
      driving = false;
    }
    lastSeconds = state.seconds;
    if (!state.seconds) shownKmh = 0;

    const s = clamp(state.s || 0, 0, LENGTH);
    const speed = state.speed || 0;
    const kmh = Math.abs(speed) * 3.6;

    if (activeBike !== state.bike) {
      activeBike = state.bike;
      setText(el['bike-brand'], activeBike.brand + ' · ' + activeBike.model);
      for (const button of choices) {
        button.setAttribute('aria-pressed', String(button.dataset.bike === activeBike.id));
      }
    }
    const route = state.route;
    if (route && activeRoute !== route.id) {
      activeRoute = route.id;
      setText(el['route-name'], route.name);
      setText(el['finish-title'], route.name);
      for (const button of routeChoices) {
        button.setAttribute('aria-pressed', String(button.dataset.id === activeRoute));
      }
      lastTurnS = null; // 换路段后立即重新提示前方弯道
    }
    const light = state.light || 'auto';
    if (activeLight !== light) {
      activeLight = light;
      for (const button of lightChoices) {
        button.setAttribute('aria-pressed', String(button.dataset.id === activeLight));
      }
    }
    const weather = state.weather || 'auto';
    if (activeWeather !== weather) {
      activeWeather = weather;
      for (const button of weatherChoices) {
        button.setAttribute('aria-pressed', String(button.dataset.id === activeWeather));
      }
    }
    const busy = !!state.busy;
    if (activeBusy !== busy) {
      activeBusy = busy;
      root.classList.toggle('is-busy', busy);
      root.setAttribute('aria-busy', String(busy));
    }
    el['start-setup'].hidden = state.started || state.paused || state.finished;
    syncPad(state);
    showOverlay(state.finished ? 'finish' : state.paused ? 'pause' : null, state);
    refreshPadMessages();
    root.classList.toggle('is-hidden', !!state.hidden);
    root.classList.toggle('is-cockpit', !!state.cockpit);
    el.restore.hidden = !state.hidden || overlay !== null;

    const { swimmer, depth, returning } = state.water;
    const swimming = !!swimmer;
    if (root.classList.contains('is-swimming') !== swimming) {
      root.classList.toggle('is-swimming', swimming);
      setText(gas.querySelector('span'), swimming ? '前游' : '油门');
      setText(back.querySelector('span'), swimming ? '后游' : '刹/退');
      gas.setAttribute('aria-label', swimming ? '前游' : '油门');
      back.setAttribute('aria-label', swimming ? '后游' : '刹车与后移');
      setText(resume, swimming ? '继续游泳' : '继续骑行');
    }
    setText(recover, depth ? '返回岸上' : '回正车辆');
    lakeHud.hidden = !depth || overlay !== null;
    if (!lakeHud.hidden) {
      bearing.hidden = !swimmer;
      const touch = root.classList.contains('is-touch');
      const forward = padOn ? PAD_LABELS[padType].rt : touch ? (swimming ? '前游' : '油门') : 'W';
      if (swimmer) {
        bearing.firstElementChild.style.transform = 'rotate(' + swimmer.bearing + 'rad)';
        setText(lakeStatus, '浮车  ' + swimmer.distance.toFixed(1) + ' m');
        const face = padOn ? PAD_LABELS[padType].y : touch ? '点箭头' : 'C';
        setText(lakeHint, face + ' 对准车身 · 按住 ' + forward + ' 游近上车');
      } else {
        setText(lakeStatus, (returning ? '已上车' : '涉水') + ' · 水深 ' + depth.toFixed(1) + ' m');
        setText(lakeHint, returning ? '按住 ' + forward + ' 骑回岸边' : '继续驶入深水将落水');
      }
    }
    const camera = swimming ? '转向浮车' : state.cockpit ? '切换至跟随视角' : '切换至骑手视角';
    if (el['btn-camera'].getAttribute('aria-label') !== camera) el['btn-camera'].setAttribute('aria-label', camera);
    const muted = String(!!state.muted);
    if (el['btn-sound'].getAttribute('aria-pressed') !== muted) {
      el['btn-sound'].setAttribute('aria-pressed', muted);
      el['btn-sound'].setAttribute('aria-label', state.muted ? '开启声音' : '静音');
    }

    // 速度仪：指针做阻尼，数字保持实时
    shownKmh += (kmh - shownKmh) * (1 - Math.exp(-dt * 11));
    el.needle.setAttribute('transform', `rotate(${angleOf(shownKmh).toFixed(2)})`);
    sweep.setAttribute('stroke-dasharray', `${((clamp(shownKmh, 0, MAX_KMH) / MAX_KMH) * 100).toFixed(2)} 100`);
    setText(el.speed, Math.round(kmh));
    setText(el.gear, gearFor(state.bike, speed));
    el.gear.classList.toggle('reverse', speed < -0.3);

    // 海拔与路线
    setText(el.altitude, depth ? BASE_ALTITUDE : altitudeAt(s));
    const progress = s / LENGTH;
    setText(el.remain, ((LENGTH - s) / 1000).toFixed(2));
    el.fill.style.transform = `scaleX(${progress.toFixed(4)})`;
    el.car.style.left = `${(progress * 100).toFixed(2)}%`;
    el.track.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    nodes.forEach((node, i) => node.classList.toggle('passed', progress >= i / 2 - 0.001));

    if (lastTurnS === null || Math.abs(s - lastTurnS) >= 3) {
      lastTurnS = s;
      const turn = nextTurn(s);
      el.turn.hidden = !turn;
      if (turn) {
        const where = turn.d < 20 ? '前方' : `${turn.d + 20} m`;
        setText(el['turn-text'], `${where} ${turn.right ? '右' : '左'}${turn.sharp ? '急弯' : '弯'}`);
        el.turn.classList.toggle('left', !turn.right);
      }
    }

    // 偏离与逆行
    const wrongWay = speed > 2 && Math.cos((state.heading || 0) - roadHeading(s)) < -0.25;
    el.notice.hidden = !!depth || overlay !== null || !(wrongWay || state.offroad);
    if (!el.notice.hidden) setText(el['notice-text'], wrongWay ? '方向相反' : '偏离路线');

    // 初始键帽：开动后淡出
    if (startS === null) startS = s;
    if (!driving && (Math.abs(speed) > 1 || Math.abs(s - startS) > 4)) driving = true;
    el.keys.classList.toggle('gone', driving);
    el['pad-keys'].classList.toggle('gone', driving);
  }

  function ready() {
    if (!failed) el.loader.classList.add('done');
  }

  function error(message) {
    failed = true;
    releaseAll();
    el.loader.classList.remove('done');
    el.loader.classList.add('failed');
    el.loader.setAttribute('role', 'alert');
    setText(el['loader-title'], '场景未能载入');
    setText(el['loader-text'], message || '请使用支持 WebGL 2 的浏览器后重试');
    el.reload.hidden = false;
  }

  return { update, ready, error };
}
