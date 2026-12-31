// 验收脚本：npm test（完整） / npm test -- quick（只截开局）
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const htmlFile = path.join(root, '羌塘无人区.html');
const quick = process.argv.slice(2).includes('quick');
const DT = 1 / 60;

if (!existsSync(htmlFile)) {
  console.error('找不到 羌塘无人区.html，先运行 npm run build');
  process.exit(1);
}
const url = pathToFileURL(htmlFile).href;

const failures = [];
const errors = [];
const assert = (ok, message) => { if (!ok) throw new Error(message); };

async function check(name, fn) {
  try {
    const note = await fn();
    console.log(`✓ ${name}${note ? `（${note}）` : ''}`);
  } catch (error) {
    failures.push(name);
    console.log(`✗ ${name}：${error.message.split('\n')[0]}`);
  }
}

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    const text = m.text();
    const shader = /shader|WebGLProgram|GL_INVALID|INVALID_(OPERATION|VALUE|ENUM)|context lost/i.test(text);
    // SwiftShader 回读时的性能告警不算错误
    if (/GPU stall|performance warning|Automatic fallback to software/i.test(text)) return;
    if (m.type() === 'error' || (m.type() === 'warning' && shader)) errors.push(`[${label}] ${m.type()}: ${text.slice(0, 600)}`);
  });
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) errors.push(`[${label}] 单文件不应联网：${r.url().slice(0, 200)}`);
  });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });

try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  watch(page, 'test');

  await page.goto(`${url}?test`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => {
    const g = window.game;
    return g && g.drive && g.car && g.camera && g.scene && g.renderer && g.input && g.action && g.step && g.render && g.reset;
  }, null, { timeout: 120000 });

  const step = (frames = 1) => page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) window.game.step(dt); }, [frames, DT]);
  const reset = async (s, frames = 2) => { await page.evaluate((v) => window.game.reset(v), s); await step(frames); };
  const action = (name) => page.evaluate((n) => window.game.action(n), name);

  const state = (target = page) => target.evaluate(() => {
    const { drive, car, camera, input } = window.game;
    car.updateWorldMatrix(true, true);
    camera.updateWorldMatrix(true, false);
    const V = car.position.constructor;
    const average = (name) => {
      const sum = new V();
      let count = 0;
      car.traverse((o) => { if (o.name === name) { sum.add(o.getWorldPosition(new V())); count++; } });
      return count ? sum.divideScalar(count) : null;
    };
    const head = average('headLamp');
    const tail = average('tailLamp');
    const flat = (v) => { v.y = 0; return v.normalize().toArray(); };
    const e = camera.matrixWorld.elements;
    return {
      s: drive.s,
      speed: drive.speed,
      pos: car.getWorldPosition(new V()).toArray(),
      cam: camera.getWorldPosition(new V()).toArray(),
      camRight: flat(new V(e[0], e[1], e[2])),
      camForward: flat(new V(-e[8], -e[9], -e[10])),
      carForward: head && tail ? flat(head.sub(tail)) : null,
      input: Object.fromEntries(['gas', 'back', 'left', 'right', 'hand'].map((k) => [k, !!input[k]])),
    };
  });

  // 没开 preserveDrawingBuffer：在 rAF 里 render，让这一帧被合成后再截图
  async function shot(file) {
    const range = await page.evaluate(() => new Promise((resolve, reject) => {
      requestAnimationFrame(() => {
        try {
          window.game.render();
          // 必须在 render 的同一任务里读画布
          const probe = document.createElement('canvas');
          probe.width = 64;
          probe.height = 36;
          const ctx = probe.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(window.game.renderer.domElement, 0, 0, 64, 36);
          const data = ctx.getImageData(0, 0, 64, 36).data;
          let min = 255;
          let max = 0;
          for (let i = 0; i < data.length; i += 4) {
            const light = (data[i] + data[i + 1] + data[i + 2]) / 3;
            min = Math.min(min, light);
            max = Math.max(max, light);
          }
          requestAnimationFrame(() => resolve(max - min));
        } catch (error) {
          reject(error);
        }
      });
    }));
    await page.screenshot({ path: path.join(root, file), type: 'jpeg', quality: 92, timeout: 120000 });
    assert(range > 8, `${file} 画面接近纯色（明暗差 ${range.toFixed(1)}）`);
    return file;
  }

  await step(2);
  await page.locator('#loader').waitFor({ state: 'hidden' });
  const start = await state();
  await check('开局截图 preview.jpg', () => shot('preview.jpg'));

  if (!quick) {
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dist = (a, b) => Math.hypot(...sub(a, b));
    const testS = start.s + 40;

    async function releaseAll() {
      for (const key of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space']) {
        await page.keyboard.up(key);
      }
    }
    async function holding(keys, fn) {
      try {
        for (const key of keys) await page.keyboard.down(key);
        return await fn();
      } finally {
        await releaseAll();
      }
    }

    // W3C standard 映射
    const PAD = { A: 0, X: 2, Y: 3, LT: 6, RT: 7, VIEW: 8, MENU: 9, LEFT: 14, RIGHT: 15 };
    const AXIS = { LX: 0, LY: 1, RX: 2, RY: 3 };

    async function checkGamepad(pad) {
      const step = (frames = 1) => pad.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) window.game.step(dt); }, [frames, DT]);
      const set = (controls = {}) => pad.evaluate((c) => window.fakePad.set(c), controls);
      const action = (name) => pad.evaluate((n) => window.game.action(n), name);
      const drive = () => pad.evaluate(() => {
        const { s, speed, steer } = window.game.drive;
        return { s, speed, steer };
      });
      const paused = () => pad.locator('#pause').isVisible();
      // #restore is touch-only; the HUD state class changes immediately on every device.
      const hudHidden = () => pad.locator('#ui').evaluate(el => el.classList.contains('is-hidden'));
      const cockpit = async () => {
        const now = await state(pad);
        return dist(now.cam, now.pos) < 5;
      };
      // 按住 controls 跑若干帧
      const run = async (controls, frames) => {
        await set(controls);
        await step(frames);
        return drive();
      };
      const press = (index) => ({ buttons: { [index]: 1 } });
      // 先松再按；返回时仍按着
      const push = async (index) => {
        await run({}, 3);
        await run(press(index), 1);
      };
      // 回到已知状态：手柄回中、未暂停、车外、界面可见、停在 testS
      async function fresh(neutral = {}) {
        await pad.keyboard.up('KeyW');
        await pad.keyboard.up('KeyD');
        await run(neutral, 3);
        if (await paused()) await action('pause');
        if (await cockpit()) await action('camera');
        if (await hudHidden()) await action('hud');
        await pad.evaluate((s) => window.game.reset(s), testS);
        await step(3);
      }
      const padCheck = (name, fn) => check(`手柄：${name}`, async () => {
        await fresh();
        return fn();
      });

      // 首次连接保持中性几帧
      await set();
      await step(5);

      for (const [label, left, right] of [
        ['左摇杆', { axes: { [AXIS.LX]: -1 } }, { axes: { [AXIS.LX]: 1 } }],
        ['十字键', press(PAD.LEFT), press(PAD.RIGHT)],
      ]) {
        await padCheck(`${label}左右转向（右为正）`, async () => {
          const turn = async (controls = {}) => {
            await fresh();
            await run(press(PAD.RT), 60);
            const a = await state(pad);
            const after = await run({ ...controls, buttons: { ...controls.buttons, [PAD.RT]: 1 } }, 45);
            const b = await state(pad);
            return {
              steer: after.steer,
              lateral: dot(sub(b.pos, a.pos), a.camRight),
              heading: dot(b.carForward, a.camRight),
            };
          };
          const straight = await turn();
          for (const [controls, sign] of [[left, -1], [right, 1]]) {
            const result = await turn(controls);
            assert(result.steer * sign > 0.2, `drive.steer=${result.steer.toFixed(2)}，期望符号 ${sign}`);
            assert((result.lateral - straight.lateral) * sign > 0.05, `横向位移方向错误或过小（${sign}）`);
            assert((result.heading - straight.heading) * sign > 0.01, `车头偏转方向错误或过小（${sign}）`);
          }
        });
      }

      await padCheck('右扳机半/全油门有梯度', async () => {
        const half = await run({ buttons: { [PAD.RT]: 0.5 } }, 90);
        await fresh();
        const full = await run(press(PAD.RT), 90);
        const note = `半 ${half.speed.toFixed(2)}，全 ${full.speed.toFixed(2)} m/s`;
        assert(half.speed > 0.5 && full.speed > half.speed * 1.2, note);
        return note;
      });

      await padCheck('左扳机模拟量制动，停稳后倒车', async () => {
        const slow = async (value) => {
          await fresh();
          const before = await run(press(PAD.RT), 120);
          const after = await run({ buttons: { [PAD.LT]: value } }, 20);
          return before.speed - after.speed;
        };
        const coast = await slow(0);
        const half = await slow(0.5);
        const full = await slow(1);
        const note = `降速：滑行 ${coast.toFixed(2)}，半 ${half.toFixed(2)}，全 ${full.toFixed(2)} m/s`;
        assert(half > coast + 0.3 && full > half + 0.5, note);
        const reverse = await run(press(PAD.LT), 240);
        assert(reverse.speed < -0.5, `持续按左扳机没有倒车，speed=${reverse.speed.toFixed(2)}`);
        return note;
      });

      await padCheck('摇杆和扳机死区', async () => {
        const before = await state(pad);
        const after = await run({
          axes: { [AXIS.LX]: 0.08, [AXIS.LY]: -0.08, [AXIS.RX]: 0.08, [AXIS.RY]: 0.08 },
          buttons: { [PAD.LT]: 0.03, [PAD.RT]: 0.03 },
        }, 120);
        const now = await state(pad);
        assert(Math.abs(after.speed) < 0.05, `漂移触发行驶，speed=${after.speed.toFixed(3)}`);
        assert(Math.abs(after.steer) < 0.01, `漂移触发转向，steer=${after.steer.toFixed(3)}`);
        assert(dot(before.camForward, now.camForward) > 0.999, '漂移让视角转动');
      });

      await padCheck('A 手刹', async () => {
        const slow = async (controls) => {
          await fresh();
          const before = await run(press(PAD.RT), 120);
          const after = await run(controls, 30);
          return before.speed - after.speed;
        };
        const coast = await slow({});
        const hand = await slow(press(PAD.A));
        assert(hand > coast + 1, `降速：滑行 ${coast.toFixed(2)}，手刹 ${hand.toFixed(2)} m/s`);
      });

      await padCheck('右摇杆左右环视', async () => {
        for (const sign of [1, -1]) {
          await fresh();
          const a = await state(pad);
          await run({ axes: { [AXIS.RX]: sign } }, 60);
          const b = await state(pad);
          const turned = dot(b.camForward, a.camRight) * sign;
          assert(turned > 0.2, `推 ${sign > 0 ? '右' : '左'} 后视线偏转 ${turned.toFixed(2)}`);
        }
      });

      await padCheck('Y 切视角，按住只触发一次', async () => {
        for (const expected of [true, false]) {
          await push(PAD.Y);
          for (let i = 0; i < 8; i++) {
            assert((await cockpit()) === expected, `第 ${i + 1} 帧视角不对，期望${expected ? '车内' : '车外'}`);
            await step(1);
          }
        }
      });

      await padCheck('Menu 暂停 / 继续', async () => {
        await run(press(PAD.RT), 60);
        await push(PAD.MENU);
        const a = await drive();
        for (let i = 0; i < 8; i++) {
          assert(await paused(), `按住第 ${i + 1} 帧时没有保持暂停`);
          await step(1);
        }
        await run({ buttons: { [PAD.RT]: 1 } }, 30);
        assert(Math.abs((await drive()).s - a.s) < 1e-3, '暂停时仍在移动');
        await push(PAD.MENU);
        assert(!(await paused()), '再次按 Menu 没有继续');
        const b = await drive();
        const c = await run(press(PAD.RT), 60);
        assert(c.s > b.s + 0.3, '继续后没有前进');
      });

      await padCheck('X 回正', async () => {
        await run(press(PAD.RT), 90);
        await run({}, 3);
        const before = await drive();
        await push(PAD.X);
        const after = await drive();
        assert(before.speed > 3, `回正前车速过低：${before.speed.toFixed(2)}`);
        assert(Math.abs(after.speed) < 0.5 && Math.abs(after.s - before.s) < 2,
          `speed=${after.speed.toFixed(2)}，s ${before.s.toFixed(1)} → ${after.s.toFixed(1)}`);
      });

      await padCheck('View 切换界面，按住只触发一次', async () => {
        for (const expected of [true, false]) {
          await push(PAD.VIEW);
          for (let i = 0; i < 4; i++) {
            assert((await hudHidden()) === expected, `界面应${expected ? '隐藏' : '显示'}`);
            await step(1);
          }
        }
      });

      await padCheck('行驶中断连不卡键，键盘正常', async () => {
        const held = { axes: { [AXIS.LX]: 1 }, buttons: { [PAD.RT]: 1 } };
        const moving = await run(held, 60);
        assert(moving.speed > 1 && moving.steer > 0.2, '断连前手柄没有驱动车辆');
        await pad.evaluate(() => window.fakePad.disconnect());
        await step(3);
        assert(await paused(), '使用中的手柄断开后没有自动暂停');
        await action('pause');
        const a = await drive();
        await step(60);
        const b = await drive();
        assert(b.speed <= a.speed + 0.05, `断连后仍在加速：${a.speed.toFixed(2)} → ${b.speed.toFixed(2)}`);
        assert(Math.abs(b.steer) < 0.05, `断连后转向卡住：${b.steer.toFixed(2)}`);
        await pad.evaluate((s) => window.game.reset(s), testS);
        await step(60);
        const idle = await drive();
        assert(Math.abs(idle.speed) < 0.05 && Math.abs(idle.steer) < 0.01, '重置后仍有残留输入');
        try {
          await pad.keyboard.down('KeyW');
          await pad.keyboard.down('KeyD');
          await step(60);
          const keys = await drive();
          assert(keys.speed > 1 && keys.steer > 0.2, `键盘失效：speed=${keys.speed.toFixed(2)}，steer=${keys.steer.toFixed(2)}`);
        } finally {
          await pad.keyboard.up('KeyW');
          await pad.keyboard.up('KeyD');
        }
        await step(60);
        assert(Math.abs((await drive()).steer) < 0.05, '键盘松开后转向未回正');
      });

      // SHANWAN USB：mapping 为空、13 键 10 轴。以下都是模拟数据，不代表真机实测。
      const raw = (controls = {}) => ({ ...controls, raw: true });
      const tap = (index) => raw({ buttons: { [index]: 1 } });
      const rawPush = async (index) => {
        await run(raw(), 3);
        await run(tap(index), 1);
      };
      const rawCheck = (name, fn) => check(`手柄：SHANWAN ${name}`, async () => {
        await fresh(raw());
        return fn();
      });

      await rawCheck('中立帽子不漂移，提示键位正确', async () => {
        const before = await state(pad);
        for (const hat of [0, 9 / 7, 23 / 7]) await run(raw({ axes: { 9: hat } }), 60);
        const after = await drive();
        const now = await state(pad);
        assert(Math.abs(after.speed) < 0.05 && Math.abs(after.steer) < 0.01, `中立时在动：${JSON.stringify(after)}`);
        assert(dot(before.camForward, now.camForward) > 0.999 && !(await paused()), '中立时视角或暂停状态变化');
        const labels = (await pad.locator('#pad-keys kbd[data-pad]').allTextContents()).join(' ');
        assert(labels === 'R1/R2 L1/L2 × △ □ Start', `提示为 ${labels}`);
      });

      for (const [label, gas, brake] of [
        ['左摇杆', { axes: { 1: -1 } }, { axes: { 1: 1 } }],
        ['R1 / L1', { buttons: { 5: 1 } }, { buttons: { 4: 1 } }],
        ['R2 / L2', { buttons: { 7: 1 } }, { buttons: { 6: 1 } }],
      ]) {
        await rawCheck(`${label} 加速、制动并倒车`, async () => {
          const forward = await run(raw(gas), 120);
          assert(forward.speed > 3, `没有加速：${forward.speed.toFixed(2)}`);
          const reverse = await run(raw(brake), 300);
          assert(reverse.speed < -0.5, `没有制动后倒车：${reverse.speed.toFixed(2)}`);
        });
      }

      await rawCheck('△ 视角、Select 界面只触发一次，□ 回正', async () => {
        for (const [index, read] of [[0, cockpit], [9, hudHidden]]) {
          for (const expected of [true, false]) {
            await rawPush(index);
            for (let i = 0; i < 4; i++) {
              assert((await read()) === expected, `按键 ${index} 状态应为 ${expected}`);
              await step(1);
            }
          }
        }
        await run(raw({ axes: { 1: -1 } }), 90);
        await rawPush(3);
        assert(Math.abs((await drive()).speed) < 0.5, '□ 没有回正');
      });

      await rawCheck('Start 暂停、× 继续，行驶中断连即暂停', async () => {
        await rawPush(8);
        assert(await paused(), 'Start 没有暂停');
        await rawPush(2);
        assert(!(await paused()), '× 没有继续');
        const moving = await run(raw({ axes: { 1: -1 } }), 60);
        assert(moving.speed > 1, '断连前没有行驶');
        await pad.evaluate(() => window.fakePad.disconnect());
        await step(3);
        assert(await paused(), '使用中的手柄断开后没有自动暂停');
        await action('pause');
        const a = await drive();
        await step(60);
        const b = await drive();
        assert(b.speed <= a.speed + 0.05, `断连后仍在加速：${a.speed.toFixed(2)} → ${b.speed.toFixed(2)}`);
      });
    }

    await check('前后灯命名且车头朝向与开局镜头一致', () => {
      assert(start.carForward, '车上找不到 headLamp / tailLamp');
      const alignment = dot(start.carForward, start.camForward);
      assert(alignment > 0.7, `车头与镜头前方夹角过大，dot=${alignment.toFixed(2)}`);
    });

    await check('四款座驾均可切换且带前后灯', async () => {
      for (const id of ['gsx8s', '175v', '450sr', '368g']) {
        const info = await page.evaluate((bid) => {
          window.game.action('selectBike', bid);
          for (let i = 0; i < 2; i++) window.game.step(1 / 60);
          let head = 0, tail = 0, meshes = 0;
          window.game.car.traverse((o) => {
            if (o.isMesh) meshes++;
            if (o.name === 'headLamp') head++;
            if (o.name === 'tailLamp') tail++;
          });
          return {
            name: window.game.car.name, head, tail, meshes,
            label: document.getElementById('bike-brand').textContent,
            pressed: [...document.querySelectorAll('#start-bikes [data-bike]')]
              .find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.bike,
          };
        }, id);
        assert(info.head > 0 && info.tail > 0, `${id} 缺少前后灯：${JSON.stringify(info)}`);
        assert(info.label.includes(info.name.split(' ').pop()), `${id} 车型名称不同步：${info.name} / ${info.label}`);
        assert(info.pressed === id, `${id} 选择器未高亮`);
        assert(info.meshes > 20, `${id} 模型为空`);
      }
    });

    await check('无自带 rAF：不调用 step 时状态不动', async () => {
      await reset(testS);
      await holding(['KeyW'], () => step(60));
      const before = await state();
      await page.waitForTimeout(500);
      const after = await state();
      assert(before.s === after.s && dist(before.pos, after.pos) < 1e-6, `s ${before.s} → ${after.s}`);
    });

    await check('reset(s) 瞬移并清零速度', async () => {
      await reset(testS, 0);
      const now = await state();
      assert(Math.abs(now.s - testS) < 2, `期望 s=${testS}，实际 ${now.s}`);
      assert(Math.abs(now.speed) < 0.5, `speed=${now.speed}`);
      assert(dist(now.cam, now.pos) < 40, '相机没有跟到车旁');
    });

    const sets = [
      ['WASD', { gas: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD' }],
      ['方向键', { gas: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }],
    ];
    for (const [label, keys] of sets) {
      await check(`${label} 写入 input 并在松开后清除`, async () => {
        for (const [field, key] of Object.entries(keys)) {
          const down = await holding([key], async () => (await state()).input);
          assert(down[field], `${key} 按下后 input.${field} 不为真`);
          assert(!(await state()).input[field], `${key} 松开后 input.${field} 未清除`);
        }
      });

      await check(`${label} 前进/后退方向（相机投影）`, async () => {
        for (const [field, sign] of [['gas', 1], ['back', -1]]) {
          await reset(testS);
          const a = await state();
          await holding([keys[field]], () => step(120));
          const b = await state();
          const along = dot(sub(b.pos, a.pos), a.camForward);
          assert(along * sign > 0.3, `${field} 沿镜头前方位移 ${along.toFixed(2)} m`);
        }
      });

      await check(`${label} 左右转向（相机投影）`, async () => {
        const run = async (turn) => {
          await reset(testS);
          return holding([keys.gas], async () => {
            await step(60);
            const a = await state();
            if (turn) await page.keyboard.down(turn);
            await step(45);
            const b = await state();
            return {
              lateral: dot(sub(b.pos, a.pos), a.camRight),
              heading: b.carForward ? dot(b.carForward, a.camRight) : 0,
            };
          });
        };
        // 与只踩油门对比，抵消弯道本身的影响
        const straight = await run(null);
        for (const [turn, sign] of [[keys.left, -1], [keys.right, 1]]) {
          const result = await run(turn);
          const lateral = (result.lateral - straight.lateral) * sign;
          const heading = (result.heading - straight.heading) * sign;
          assert(lateral > 0.05, `${turn} 屏幕横向位移方向错误或过小：${(lateral * sign).toFixed(3)} m`);
          assert(heading > 0.01, `${turn} 车头偏转方向错误或过小：${(heading * sign).toFixed(3)}`);
        }
      });
    }

    await check('空格手刹写入 input.hand', async () => {
      const down = await holding(['Space'], async () => (await state()).input);
      assert(down.hand, '按下后 input.hand 不为真');
      assert(!(await state()).input.hand, '松开后未清除');
    });

    await check('暂停 / 继续', async () => {
      await reset(testS);
      await holding(['KeyW'], async () => {
        await step(60);
        await action('pause');
        const a = await state();
        await step(60);
        const b = await state();
        await action('pause');
        await step(60);
        const c = await state();
        assert(Math.abs(b.s - a.s) < 1e-3 && dist(a.pos, b.pos) < 1e-3, '暂停时仍在移动');
        assert(c.s > b.s + 0.3, '取消暂停后没有继续前进');
      });
    });

    await check('重新开始', async () => {
      await reset(testS + 100);
      await action('restart');
      await step(2);
      const now = await state();
      assert(Math.abs(now.s - start.s) < 2, `s=${now.s}，开局 ${start.s}`);
      assert(Math.abs(now.speed) < 0.5, `speed=${now.speed}`);
    });

    await check('车内视角 cockpit.jpg', async () => {
      await reset(testS);
      const outside = await state();
      await action('camera');
      await step(30);
      const inside = await state();
      try {
        assert(dist(outside.cam, inside.cam) > 1, '切换后相机位置几乎没变');
        assert(dist(inside.cam, inside.pos) < dist(outside.cam, outside.pos), '车内相机没有比车外更靠近车');
        assert(dot(inside.camForward, inside.carForward ?? outside.camForward) > 0.7, '车内视角没有朝向车头');
        return await shot('cockpit.jpg');
      } finally {
        await action('camera');
        await step(30);
      }
    });

    await check('隐藏界面 / 声音开关', async () => {
      const visible = () => page.evaluate(() => [...document.body.querySelectorAll('*')].filter((el) =>
        el !== window.game.renderer.domElement && !['SCRIPT', 'STYLE'].includes(el.tagName) &&
        el.getClientRects().length && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length);
      const before = await visible();
      await action('hud');
      await page.waitForTimeout(600);
      const hidden = await visible();
      await action('hud');
      await page.waitForTimeout(600);
      await action('sound');
      await action('sound');
      assert(hidden < before, `可见元素 ${before} → ${hidden}`);
      assert((await visible()) === before, '再次切换后界面没有恢复');
    });

    await check('湖边截图 lakeside.jpg (s=720)', async () => {
      await action('restart');
      await reset(720);
      const now = await state();
      assert(Math.abs(now.s - 720) < 2, `s=${now.s}`);
      return shot('lakeside.jpg');
    });

    await check('实时跑完全程 midway.jpg / finish.jpg（从 s=0，不瞬移）', async () => {
      const { LENGTH, roadX } = await import('./route.js');
      const road = Array.from({ length: LENGTH + 121 }, (_, s) => roadX(s));
      const MID_S = 420; // 湖畔右弯
      await releaseAll();
      await action('restart');

      // 测试用追路控制器：只写 input 的四个布尔量，不碰车辆位置、朝向和速度
      await page.evaluate(([samples, length]) => {
        const game = window.game;
        const { drive, car, input } = game;
        const forward = new car.position.constructor();
        const xAt = (s) => {
          const i = Math.max(0, Math.min(samples.length - 2, Math.floor(s)));
          return samples[i] + (samples[i + 1] - samples[i]) * (s - i);
        };
        const heading = (s) => Math.atan(xAt(s + 1) - xAt(s));
        const stats = { frames: 0, maxSpeed: 0, maxLateral: 0, offroad: 0, maxJump: 0, startS: drive.s };
        window.testRun = {
          stats,
          drive(untilS, maxFrames) {
            for (let i = 0; i < maxFrames && drive.s < untilS && drive.finished !== true; i++) {
              const s = drive.s;
              const v = Math.abs(drive.speed);

              // 前瞻点与车头方向的偏差 → 纯追踪曲率 → 期望舵量
              const ahead = 5 + v * 0.45;
              const dx = xAt(s + ahead) - car.position.x;
              const dz = -(s + ahead) - car.position.z;
              forward.set(0, 0, -1).applyQuaternion(car.quaternion);
              const error = Math.atan2(dx, -dz) - Math.atan2(forward.x, -forward.z);
              const curvature = 2 * Math.sin(error) / Math.hypot(dx, dz);
              const maxAngle = Math.min(0.56, Math.atan(2.78 * 9.2 / Math.max(1, v * v)));
              const wanted = Math.max(-1, Math.min(1, Math.atan(curvature * 2.78) / maxAngle));
              input.right = wanted - drive.steer > 0.04;
              input.left = wanted - drive.steer < -0.04;

              // 按前方弯道限速
              let limit = 40;
              for (let d = 0; d <= 70; d += 5) {
                const bend = Math.abs(heading(s + d + 6) - heading(s + d)) / 6;
                limit = Math.min(limit, Math.sqrt(6.5 / Math.max(bend, 1e-4) + 2 * 6 * d));
              }
              input.back = v > limit + 1.5;
              input.gas = !input.back && v < limit;

              const before = car.position.clone();
              game.step(1 / 60);
              stats.frames++;
              stats.maxJump = Math.max(stats.maxJump, Math.hypot(car.position.x - before.x, car.position.z - before.z));
              stats.maxSpeed = Math.max(stats.maxSpeed, Math.abs(drive.speed) * 3.6);
              const slope = xAt(drive.s + 1) - xAt(drive.s);
              stats.maxLateral = Math.max(stats.maxLateral, Math.abs(car.position.x - xAt(drive.s)) / Math.hypot(1, slope));
              if (drive.offroad) stats.offroad++;
              if (drive.s >= length) break;
            }
            return { ...stats, s: drive.s, speed: drive.speed * 3.6, finished: drive.finished === true };
          },
        };
      }, [road, LENGTH]);

      try {
        const run = (untilS, frames) => page.evaluate(([s, n]) => window.testRun.drive(s, n), [untilS, frames]);
        const mid = await run(MID_S, 60 * 180);
        assert(mid.startS < 1, `起点不是 s=0：${mid.startS}`);
        assert(mid.s >= MID_S, `没开到湖畔弯道，停在 s=${mid.s.toFixed(1)}`);
        assert(mid.speed > 40, `湖畔弯道车速过低：${mid.speed.toFixed(0)} km/h`);
        await shot('midway.jpg');

        const end = await run(LENGTH, 60 * 180);
        assert(end.finished, `未完赛，停在 s=${end.s.toFixed(1)}`);
        await releaseAll();
        await page.evaluate(() => {
          const { input, step } = window.game;
          input.gas = input.back = input.left = input.right = false;
          for (let i = 0; i < 180; i++) step(1 / 60); // 过线后让游戏自己刹停
        });
        await page.waitForTimeout(800);
        await shot('finish.jpg');

        const ui = await page.evaluate(() => ({
          time: document.querySelector('#finish-time').textContent.trim(),
          speed: Number(document.querySelector('#finish-speed').textContent),
        }));
        const seconds = end.frames / 60;
        const average = LENGTH / seconds * 3.6;
        const offroad = end.offroad / 60;
        const summary = `结算用时 ${ui.time}、均速 ${ui.speed} km/h；物理 ${seconds.toFixed(1)} s，最高 ${end.maxSpeed.toFixed(0)} km/h，` +
          `弯道截图 ${mid.speed.toFixed(0)} km/h @ s=${Math.round(mid.s)}，最大偏离中线 ${end.maxLateral.toFixed(2)} m，偏离路面 ${offroad.toFixed(2)} s`;
        assert(end.maxJump < 1, `单帧位移 ${end.maxJump.toFixed(2)} m，疑似瞬移`);
        assert(seconds > 70 && seconds < 150, `用时不合理：${summary}`);
        assert(ui.speed > 55 && ui.speed < 115 && Math.abs(ui.speed - average) < 3, `结算均速异常：${summary}`);
        assert(end.maxSpeed < 115, `最高车速异常：${summary}`);
        assert(offroad === 0, `驶出路面：${summary}`);
        return summary;
      } finally {
        await page.evaluate(() => {
          const { input } = window.game;
          input.gas = input.back = input.left = input.right = false;
          delete window.testRun;
        });
      }
    });

    await check('碰撞框截图 debug.jpg', async () => {
      await action('restart');
      await reset(testS);
      await page.evaluate(() => window.game.drive.debug(true));
      try {
        await step(2);
        return await shot('debug.jpg');
      } finally {
        await page.evaluate(() => window.game.drive.debug(false));
      }
    });

    await check('路段切换：八条路段重建地形、水面与地标', async () => {
      const expected = { beian: 2400, full: 2900, shenghu: 2200, huangyuan: 2600, xiagu: 2300, xueshan: 2800, mirror: 2100, camp: 1800 };
      const ids = await page.evaluate(() => [...new Set([...document.querySelectorAll('.pick[data-picker="route"] button')].map((b) => b.dataset.id))]);
      assert(ids.length === 8 && Object.keys(expected).every((id) => ids.includes(id)), `路段按钮：${ids}`);
      for (const id of ids) {
        const r = await page.evaluate(async (routeId) => {
          const g = window.game;
          await g.selectRoute(routeId);
          g.reset(Math.round(g.length * 0.5));
          g.step(1 / 60);
          const active = [...new Set([...document.querySelectorAll('.pick[data-picker="route"] button')]
            .filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.id))];
          const lake = g.terrain.root.getObjectByName('lake');
          return {
            id: g.route.id, length: g.length, name: g.route.name,
            hud: document.getElementById('route-name').textContent,
            finish: document.getElementById('finish-title').textContent,
            active,
            veil: document.getElementById('veil').hidden,
            terrainName: g.terrain.root.name,
            meshes: g.terrain.root.children.length,
            water: lake ? lake.children.length : -1,
            camp: !!g.props.group.getObjectByName('camp-tents'),
            glow: !!g.props.group.getObjectByName('camp-glow'),
            salt: !!g.props.group.getObjectByName('salt-piles'),
            skyRot: +g.atmosphere.skyRot.toFixed(4),
            sunAz: +Math.atan2(g.atmosphere.sunDir.x, -g.atmosphere.sunDir.z).toFixed(4),
            snowBase: g.terrain.uniforms.uSnowBase.value,
            tint: g.route.terrain.ground.tint.join(','),
            waterWave: g.route.terrain.water.wave,
            light: g.light, weather: g.weather,
            headlight: g.headlight.active,
            stored: localStorage.getItem('changthang.route'),
            obstacles: g.obstacles.length,
          };
        }, id);
        assert(r.id === id && r.length === expected[id], `路段 ${id} 长度错误：${r.length}`);
        assert(r.veil && r.terrainName === 'terrain' && r.meshes > 0 && r.obstacles > 0, `路段 ${id} 未重建地形`);
        assert(r.hud === r.name && r.finish === r.name, `路段 ${id} 名称未同步：${r.hud}/${r.finish}`);
        assert(r.active.length === 1 && r.active[0] === id, `路段 ${id} 按钮状态：${r.active}`);
        // 初始路段本身就是 beian，重复选择会直接返回，不写入本地存储
        if (id !== 'beian') assert(r.stored === id, `路段 ${id} 未写入本地存储`);
        if (id === 'huangyuan') assert(r.water === 0, '无人荒原不应有水面');
        else assert(r.water > 0, `路段 ${id} 缺少水面（${r.water}）`);
        assert(r.camp === (id === 'camp') && r.glow === (id === 'camp'), `营地地标状态错误：${id}`);
        if (id === 'xueshan') assert(r.light === 'golden' && r.weather === 'clear', `雪山垭口自动档 ${r.light}/${r.weather}`);
        else if (id === 'camp') assert(r.light === 'night' && r.weather === 'clear', `星空营地自动档 ${r.light}/${r.weather}`);
        else assert(r.light === 'day' && r.weather === 'clear', `路段 ${id} 默认大气 ${r.light}/${r.weather}`);
        assert(r.headlight === (id === 'camp'), `路段 ${id} 夜间大灯状态错误：${r.headlight}`);
      }
      // 风景区分度：每条路段的天空朝向、地表色调、积水/积雪都必须不同
      const seen = await page.evaluate(async (routeIds) => {
        const g = window.game;
        const out = {};
        for (const id of routeIds) {
          await g.selectRoute(id);
          out[id] = {
            skyRot: g.atmosphere.skyRot, sunAz: Math.atan2(g.atmosphere.sunDir.x, -g.atmosphere.sunDir.z),
            tint: g.route.terrain.ground.tint.join(','), snow: g.terrain.uniforms.uSnowBase.value,
            shoreMin: g.route.terrain.shore.min, cliff: g.route.terrain.left.cliff,
            farShore: g.route.terrain.farShore.base, wave: g.route.terrain.water.wave,
            lake: g.route.terrain.right.lake,
          };
        }
        return out;
      }, ids);
      await page.evaluate(async () => { await window.game.selectRoute('beian'); window.game.reset(0); });
      const uniq = (key) => new Set(ids.map((id) => seen[id][key])).size;
      assert(uniq('skyRot') === ids.length, `天空朝向未区分：${JSON.stringify(Object.fromEntries(ids.map((id) => [id, seen[id].skyRot])))}`);
      assert(uniq('tint') === ids.length, `地表色调未区分：${JSON.stringify(Object.fromEntries(ids.map((id) => [id, seen[id].tint])))}`);
      assert(seen.xueshan.snow >= 0.6 && ids.filter((id) => id !== 'xueshan').every((id) => seen[id].snow <= 0.2), `路段积雪错误：${JSON.stringify(Object.fromEntries(ids.map((id) => [id, seen[id].snow])))}`);
      assert(seen.xiagu.cliff >= 1.2 && seen.xiagu.farShore < 80, `峡谷地貌参数错误：${JSON.stringify(seen.xiagu)}`);
      assert(seen.shenghu.farShore >= 1000 && seen.mirror.wave <= 0.25 && seen.mirror.farShore >= 1300, '圣湖 / 天空之镜开阔度错误');
      assert(seen.beian.skyRot === 0, `北岸垭口应保持原始朝向：${seen.beian.skyRot}`);
      return `${ids.length} 条路段`;
    });

    await check('光线与天气：自动解析、手动切换与雨雪粒子', async () => {
      const r = await page.evaluate(() => {
        const g = window.game;
        g.selectLight('auto');
        g.selectWeather('auto');
        g.reset(600);
        g.step(1 / 60);
        const rain = () => g.scene.getObjectByName('weather-rain').visible;
        const snow = () => g.scene.getObjectByName('weather-snow').visible;
        const pressed = (key) => [...new Set([...document.querySelectorAll(`.pick[data-picker="${key}"] button`)].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.id))];
        const base = { light: g.light, weather: g.weather, sun: g.sun.intensity, fog: g.scene.fog.density, color: g.scene.fog.color.getHexString() };
        g.selectLight('night');
        g.step(1 / 60);
        const night = { light: g.light, sun: g.sun.intensity, fog: g.scene.fog.density, color: g.scene.fog.color.getHexString(), pressed: pressed('light') };
        g.selectWeather('rain');
        g.step(1 / 60);
        const rainy = { weather: g.weather, rain: rain(), snow: snow(), fog: g.scene.fog.density, sun: g.sun.intensity, pressed: pressed('weather') };
        g.selectWeather('snow');
        g.step(1 / 60);
        const snowy = { weather: g.weather, rain: rain(), snow: snow(), fog: g.scene.fog.density };
        g.selectWeather('clear');
        g.selectLight('golden');
        g.step(1 / 60);
        const golden = { light: g.light, weather: g.weather, rain: rain(), snow: snow(), sun: g.sun.intensity, fog: g.scene.fog.density, pressed: pressed('light') };
        g.selectLight('auto');
        g.selectWeather('auto');
        g.step(1 / 60);
        const stored = [localStorage.getItem('changthang.light'), localStorage.getItem('changthang.weather')];
        return { base, night, rainy, snowy, golden, stored };
      });
      assert(r.base.light === 'day' && r.base.weather === 'clear', `自动档未解析为白昼 / 晴朗：${r.base.light}/${r.base.weather}`);
      assert(r.night.light === 'night' && r.night.sun < r.base.sun * 0.5 && r.night.fog > r.base.fog, `星夜光照异常：${JSON.stringify(r.night)}`);
      assert(r.night.color !== r.base.color && r.night.pressed.length === 1 && r.night.pressed[0] === 'night', `星夜 UI / 雾色未更新：${r.night.pressed}`);
      assert(r.rainy.weather === 'rain' && r.rainy.rain && !r.rainy.snow && r.rainy.fog > r.base.fog && r.rainy.sun < r.base.sun * 0.5, `阵雨参数异常：${JSON.stringify(r.rainy)}`);
      assert(r.rainy.pressed.length === 1 && r.rainy.pressed[0] === 'rain', `阵雨按钮状态：${r.rainy.pressed}`);
      assert(r.snowy.snow && !r.snowy.rain && r.snowy.fog > r.base.fog, `飘雪粒子异常：${JSON.stringify(r.snowy)}`);
      assert(r.golden.light === 'golden' && r.golden.sun > r.base.sun && !r.golden.rain && !r.golden.snow && r.golden.fog > r.base.fog, `日照金山参数异常：${JSON.stringify(r.golden)}`);
      assert(r.golden.pressed.length === 1 && r.golden.pressed[0] === 'golden', `日照金山按钮状态：${r.golden.pressed}`);
      assert(r.stored[0] === 'auto' && r.stored[1] === 'auto', `大气选择未写入本地存储：${r.stored}`);
    });

    await check('夜间自动大灯：星夜开启、白昼关闭、雨雾更亮、换车同步', async () => {
      const r = await page.evaluate(() => {
        const g = window.game;
        g.selectLight('day');
        g.selectWeather('clear');
        g.step(1 / 60);
        const day = { active: g.headlight.active, intensity: g.headlight.spot.intensity, visible: g.headlight.spot.visible, glow: g.headlight.glow.visible };
        g.selectLight('night');
        g.step(1 / 60);
        const clear = { active: g.headlight.active, intensity: g.headlight.spot.intensity, visible: g.headlight.spot.visible, glow: g.headlight.glow.visible, beam: g.headlight.beam };
        g.selectWeather('rain');
        g.step(1 / 60);
        const rain = { active: g.headlight.active, beam: g.headlight.beam };
        g.selectWeather('fog');
        g.step(1 / 60);
        const fog = { active: g.headlight.active, beam: g.headlight.beam };
        g.selectLight('day');
        g.selectWeather('clear');
        g.step(1 / 60);
        const off = { active: g.headlight.active, intensity: g.headlight.spot.intensity, visible: g.headlight.spot.visible };
        return { day, clear, rain, fog, off };
      });
      assert(!r.day.active && r.day.intensity === 0 && !r.day.visible && !r.day.glow, `白昼不应开大灯：${JSON.stringify(r.day)}`);
      assert(r.clear.active && r.clear.intensity > 0 && r.clear.visible && r.clear.glow, `星夜未自动开灯：${JSON.stringify(r.clear)}`);
      assert(r.rain.active && r.rain.beam > r.clear.beam && r.fog.beam > r.clear.beam, `雨雾光束未增强：${JSON.stringify({ clear: r.clear.beam, rain: r.rain.beam, fog: r.fog.beam })}`);
      assert(!r.off.active && r.off.intensity === 0 && !r.off.visible, `切回白昼应关灯：${JSON.stringify(r.off)}`);

      const swapped = await page.evaluate(() => {
        const g = window.game;
        g.selectLight('night');
        g.action('pause');
        g.action('selectBike', '450sr');
        const sport = { name: g.car.name, active: g.headlight.active, intensity: g.headlight.spot.intensity };
        g.action('pause');
        g.action('selectBike', '368g');
        g.selectLight('auto');
        return { sport };
      });
      assert(swapped.sport.name.includes('450SR') && swapped.sport.active && swapped.sport.intensity > 0, `夜间换车大灯未同步：${JSON.stringify(swapped.sport)}`);
    });

    await check('选择器按钮点击：起点与暂停菜单生效', async () => {
      await page.evaluate(() => window.game.reset(0));
      await page.click('#start-setup .pick[data-picker="light"] button[data-id="golden"]');
      await page.click('#start-setup .pick[data-picker="weather"] button[data-id="fog"]');
      const choice = await page.evaluate(() => ({ light: window.game.lightChoice, weather: window.game.weatherChoice, sky: window.game.light, skyWeather: window.game.weather }));
      assert(choice.light === 'golden' && choice.weather === 'fog' && choice.sky === 'golden' && choice.skyWeather === 'fog', `点击后选择未生效：${JSON.stringify(choice)}`);

      await page.click('#start-setup .pick[data-picker="route"] button[data-id="xiagu"]');
      await page.waitForFunction(() => window.game.route.id === 'xiagu' && document.getElementById('veil').hidden, null, { timeout: 60000 });
      const switched = await page.evaluate(() => ({ length: window.game.length, name: document.getElementById('route-name').textContent, veil: document.getElementById('veil').hidden, started: document.getElementById('start-setup').hidden }));
      assert(switched.length === 2300 && switched.name === '峡谷河流' && switched.veil && !switched.started, `点击切换路段异常：${JSON.stringify(switched)}`);

      await page.evaluate(() => window.game.action('pause'));
      await page.locator('#pause').waitFor({ state: 'visible' });
      await page.click('#pause .pick[data-picker="route"] button[data-id="beian"]');
      await page.waitForFunction(() => window.game.route.id === 'beian' && document.getElementById('veil').hidden, null, { timeout: 60000 });
      const keptPaused = await page.evaluate(() => ({ length: window.game.length, paused: !document.getElementById('pause').hidden }));
      assert(keptPaused.length === 2400 && keptPaused.paused, `暂停菜单切换路段异常：${JSON.stringify(keptPaused)}`);
      await page.evaluate(async () => {
        window.game.action('pause');
        window.game.selectLight('auto');
        window.game.selectWeather('auto');
        window.game.reset(0);
      });
    });

    await check('行驶中锁定路段，暂停中切换保持暂停', async () => {
      await page.evaluate(async () => {
        await window.game.selectRoute('beian');
        window.game.selectLight('auto');
        window.game.selectWeather('auto');
        window.game.reset(0);
        window.game.input.gas = true;
        for (let i = 0; i < 90; i++) window.game.step(1 / 60);
        window.game.input.gas = false;
      });
      const before = await page.evaluate(() => ({
        s: window.game.drive.s,
        running: document.getElementById('start-setup').hidden,
      }));
      assert(before.s > 4 && before.running, `未能起步：${JSON.stringify(before)}`);
      const locked = await page.evaluate(async () => {
        await window.game.selectRoute('xiagu');
        return { id: window.game.route.id, length: window.game.length };
      });
      assert(locked.id === 'beian' && locked.length === 2400, `行驶中不应切换路段：${JSON.stringify(locked)}`);

      await page.evaluate(() => window.game.action('pause'));
      const kept = await page.evaluate(async () => {
        await window.game.selectRoute('xiagu');
        return {
          id: window.game.route.id, length: window.game.length,
          pauseVisible: !document.getElementById('pause').hidden,
          setupHidden: document.getElementById('start-setup').hidden,
          s: window.game.drive.s,
        };
      });
      assert(kept.id === 'xiagu' && kept.length === 2300 && kept.s === 0, `暂停中切换失败：${JSON.stringify(kept)}`);
      assert(kept.pauseVisible && kept.setupHidden, `暂停中切换后应保持暂停：${JSON.stringify(kept)}`);
      await page.evaluate(async () => {
        window.game.action('pause');
        await window.game.selectRoute('beian');
        window.game.reset(0);
      });
    });

    await check('普通模式可启动', async () => {
      const normal = await context.newPage();
      watch(normal, 'normal');
      await normal.goto(url, { waitUntil: 'load', timeout: 120000 });
      await normal.locator('#loader.done').waitFor({ state: 'attached', timeout: 120000 });
      await normal.locator('#loader').waitFor({ state: 'hidden' });
      await normal.close();
    });

    await check('SHANWAN 原始读数（模拟空 mapping、13 键 10 轴）', async () => {
      const source = await readFile(path.join(root, 'gamepad.js'), 'utf8');
      const unit = await context.newPage();
      try {
        watch(unit, 'shanwan');
        const problems = await unit.evaluate(async (moduleUrl) => {
          const { createGamepad } = await import(moduleUrl);
          let pad = null;
          Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
          const problems = [];
          const expect = (label, actual, wanted) => {
            const [a, w] = [JSON.stringify(actual), JSON.stringify(wanted)];
            if (a !== w) problems.push(`${label} 得到 ${a}，应为 ${w}`);
          };
          let reader = createGamepad();
          const read = ({ axes = {}, buttons = [], count = 10, size = 13, mapping = '',
            id = 'PS3/PC Gamepad (Vendor: 2563 Product: 0575)' } = {}) => {
            pad = {
              id, mapping, index: 0, connected: true,
              axes: Array.from({ length: count }, (_, i) => axes[i] ?? 0),
              buttons: Array.from({ length: size }, (_, i) => ({ pressed: buttons.includes(i), value: +buttons.includes(i) })),
            };
            return reader.poll();
          };
          const drive = (controls) => { const f = read(controls); return [f.gas, f.brake, f.steer]; };
          const hat = (n) => ({ axes: { 9: 2 * n / 7 - 1 } });

          expect('型号类型', read().type, 'shanwan');
          for (const [name, v] of [['初始 0', 0], ['n=8', 9 / 7], ['n=15', 23 / 7]]) {
            expect(`帽子中立 ${name}`, drive({ axes: { 9: v } }), [0, 0, 0]);
          }
          [[1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 1, -1], [0, 0, -1], [1, 0, -1]]
            .forEach((wanted, n) => expect(`帽子方向 ${n}`, drive(hat(n)), wanted));

          let f = read({ axes: { 2: 1, 5: -1 } });
          expect('右摇杆用轴 2 / 5', [f.lookX > 0.5, f.lookY < -0.5], [true, true]);
          f = read({ axes: { 3: 1, 4: 1 } });
          expect('10 轴时忽略轴 3 / 4', [f.lookX, f.lookY], [0, 0]);
          expect('短数组右 Y 回落轴 3', read({ count: 4, axes: { 3: 1 } }).lookY > 0.9, true);

          expect('左摇杆前推', drive({ axes: { 1: -1 } }), [1, 0, 0]);
          expect('左摇杆后拉', drive({ axes: { 1: 1 } }), [0, 1, 0]);
          expect('左摇杆死区', drive({ axes: { 0: 0.1, 1: -0.1 } }), [0, 0, 0]);
          const half = read({ axes: { 1: -0.6 } }).gas;
          expect('左摇杆半推是模拟量', half > 0.3 && half < 0.7, true);
          for (const i of [5, 7]) expect(`肩键 ${i} 加速`, drive({ buttons: [i] }), [1, 0, 0]);
          for (const i of [4, 6]) expect(`肩键 ${i} 制动`, drive({ buttons: [i] }), [0, 1, 0]);

          for (const [index, standard] of [[2, 0], [1, 1], [3, 2], [0, 3], [8, 9], [9, 8]]) {
            read();
            expect(`原始键 ${index} 边沿`, [...read({ buttons: [index] }).pressed], [standard]);
            expect(`原始键 ${index} 按住不重复`, [...read({ buttons: [index] }).pressed], []);
          }
          read();
          f = read({ buttons: [12] });
          expect('Guide 不当方向上', [f.gas, [...f.pressed]], [0, []]);

          reader = createGamepad();
          const held = { axes: { 1: -1, 9: -1 }, buttons: [2, 5] };
          read(held);
          f = read(held);
          expect('连接时已按住的控件忽略', [f.gas, f.hand, [...f.pressed]], [0, false, []]);
          read();
          expect('松开后生效', drive({ axes: { 1: -1 } }), [1, 0, 0]);

          reader = createGamepad();
          expect('其他无映射手柄仍忽略', read({ id: 'Unknown Pad' }).connected, false);
          const standard = { mapping: 'standard', size: 17, count: 4 };
          reader = createGamepad();
          expect('同名 standard 手柄类型', read(standard).type, 'ps');
          expect('standard 键 12 仍是上', drive({ ...standard, buttons: [12] }), [1, 0, 0]);
          expect('standard 左摇杆 Y 不驱动', drive({ ...standard, axes: { 1: -1 } }), [0, 0, 0]);
          return problems;
        }, `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
        assert(!problems.length, problems.join('；'));
      } finally {
        await unit.close();
      }
    });

    // 手柄测试用独立页面：模拟只装在这一页，不影响上面的测试；结束即关页。
    await check('手柄页面启动（模拟 standard 与 SHANWAN 手柄，index=1）', async () => {
      const padPage = await context.newPage();
      try {
        watch(padPage, 'gamepad');
        await padPage.addInitScript(() => {
          let pad = null;
          let stamp = 0;
          const button = (value) => ({ pressed: value > 0.12, touched: value > 0, value });
          // 与 Chrome 一样每次返回快照；0、2、3 号位为空
          Object.defineProperty(navigator, 'getGamepads', {
            configurable: true,
            value: () => {
              const list = [null, pad && { ...pad, axes: [...pad.axes], buttons: pad.buttons.map((b) => ({ ...b })) }, , null];
              return list;
            },
          });
          const announce = (type, gamepad) => {
            const event = new Event(type);
            Object.defineProperty(event, 'gamepad', { value: gamepad });
            window.dispatchEvent(event);
          };
          // 每次给出完整状态，没写到的轴和按键都回中
          window.fakePad = {
            set({ axes = {}, buttons = {}, raw = false } = {}) {
              const added = !pad;
              pad = {
                id: raw ? 'PS3/PC Gamepad (Vendor: 2563 Product: 0575)' : 'Test Controller (STANDARD GAMEPAD)',
                index: 1, connected: true, mapping: raw ? '' : 'standard',
                timestamp: ++stamp,
                axes: Array.from({ length: raw ? 10 : 4 }, (_, i) => axes[i] ?? 0),
                buttons: Array.from({ length: raw ? 13 : 17 }, (_, i) => button(buttons[i] ?? 0)),
              };
              if (added) announce('gamepadconnected', pad);
            },
            disconnect() {
              const old = pad;
              pad = null;
              if (old) announce('gamepaddisconnected', { ...old, connected: false });
            },
          };
        });
        await padPage.goto(`${url}?test`, { waitUntil: 'load', timeout: 120000 });
        await padPage.waitForFunction(() => window.game?.step, null, { timeout: 120000 });
        await padPage.locator('#loader').waitFor({ state: 'hidden' });
        await checkGamepad(padPage);
      } finally {
        await padPage.close();
      }
    });
  }

  await check('WebGL 状态正常', async () => {
    const gl = await page.evaluate(() => {
      window.game.render();
      const context = window.game.renderer.getContext();
      return { lost: context.isContextLost(), error: context.getError() };
    });
    assert(!gl.lost && gl.error === 0, JSON.stringify(gl));
  });
} catch (error) {
  failures.push('启动');
  console.log(`✗ 启动失败：${error.message.split('\n')[0]}`);
} finally {
  await browser.close();
}

await check('没有控制台 / shader / 联网错误', () => {
  if (errors.length) console.log([...new Set(errors)].slice(0, 20).join('\n'));
  assert(!errors.length, `${errors.length} 条`);
});

console.log(failures.length ? `\n失败 ${failures.length} 项：${failures.join('、')}` : '\n全部通过');
process.exit(failures.length ? 1 : 0);
