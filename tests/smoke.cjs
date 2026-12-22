// Run with Playwright and Google Chrome installed: node tests/smoke.cjs
// Set PREVIEW to a file prefix to save screenshots of the animation phases.
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

async function traceConstellation(page) {
  // Observe the numbered targets painted on canvas without exposing game state.
  await page.waitForFunction(() => window.targets?.length >= 3);
  const points = await page.evaluate(() => window.targets);
  for (const [x, y] of points) await page.mouse.move(x, y, {steps: 3});
}

async function brushEar(page, side) {
  const {x,y} = await page.locator('#ear-' + side + '-lean .ear').evaluate(node => {
    const left = node.parentNode.id === 'ear-left-lean';
    const point = new DOMPoint(left ? 248 : 345, 146).matrixTransform(node.getScreenCTM());
    return {x:point.x, y:point.y};
  });
  const session = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', {type, touchPoints});
  await touch('touchStart', [{x:x-5, y}]);
  await touch('touchMove', [{x:x+12, y}]);
  await touch('touchEnd', []);
  await session.detach();
  const flicks = await page.evaluate(() => document.getAnimations()
    .filter(a => a.id === 'ear-flick').map(a => a.effect.target.id));
  assert.deepEqual(flicks, ['ear-' + side + '-lean']);
}

async function check(browser, width, height, input, reducedMotion = 'no-preference') {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: input === 'touch', reducedMotion
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fonts.**', route => route.abort());
  if (input === 'stars') {
    await page.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const draw = proto.fillText;
      window.targets = [];
      proto.fillText = function (number, x, y, ...rest) {
        if (this.canvas.id === 'magic-canvas' && Number.isInteger(number)) {
          window.targets[number - 1] = [x, y - 28.5];
        }
        return draw.call(this, number, x, y, ...rest);
      };
    });
  }
  await page.goto(pathToFileURL(require.resolve('../index.html')).href);
  async function preview(phase, delay = 0) {
    if (!process.env.PREVIEW) return;
    await page.waitForTimeout(delay);
    await page.screenshot({path: process.env.PREVIEW + width + '-' + phase + '.png'});
  }
  const state = name => page.waitForSelector('#stage[data-state="' + name + '"]');
  await preview('intro');
  await page.click('#start-button');
  await page.click('#settings-button');
  await page.selectOption('#duration', '3');
  if (input === 'touch') {
    await page.selectOption('#mode', 'click');
    await page.check('#dove-toggle');
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('#settings-panel', {state:'hidden'});
  await preview('idle', 240);
  if (input === 'stars') await traceConstellation(page);
  if (input === 'touch') {
    await brushEar(page, 'left');
    await page.locator('.gem-light').tap({force:true});
  }
  if (input === 'keyboard') {
    await page.focus('#stage');
    await page.keyboard.press('Space');
  }
  await state('charging');
  await preview('charge', 420);
  await state('reveal');
  await page.waitForSelector('#history-mini span');
  assert.equal(await page.textContent('#card-value'), await page.textContent('#history-mini span'));
  await preview('jump', 320);
  if (input === 'touch') {
    await page.waitForFunction(() => document.querySelector('#rabbit').getAnimations().length === 0);
    await brushEar(page, 'right');
  }
  if (input === 'stars') {
    for (const direction of [-1, 1]) {
      await page.mouse.move(width * (.5 + direction * .3), height * .38);
      await page.waitForFunction(sign => {
        const shift = document.querySelector('#pupils').transform.baseVal.getItem(0).matrix.e;
        const tilt = document.querySelector('#head-turn').transform.baseVal.getItem(1).angle;
        return shift * sign > 1.5 && tilt * sign > 3;
      }, direction, {timeout: 1000});
    }
  }
  if (reducedMotion === 'reduce') {
    await page.mouse.move(width * .8, height * .38);
    await page.waitForFunction(() => document.querySelector('#pupils').hasAttribute('transform'));
    const offset = await page.locator('#pupils').evaluate(el => {
      const {e, f} = el.transform.baseVal.getItem(0).matrix;
      return [e, f];
    });
    assert.deepEqual(offset, [0, 0]);
    assert.equal(await page.locator('#head-turn').evaluate(el => el.transform.baseVal.getItem(1).angle), 0);
  }
  await preview('reveal', 750);
  if (input === "keyboard" && reducedMotion !== 'reduce') {
    await page.waitForFunction(() => document.querySelector("#rabbit").getAnimations().length === 0);
    const crown = await page.locator('.rabbit-body').evaluate(node => {
      const point = new DOMPoint(300, 210).matrixTransform(node.getScreenCTM());
      return {x: point.x, y: point.y};
    });
    await page.mouse.move(crown.x - 12, crown.y);
    assert.equal(await page.locator('#rabbit.content').count(), 0);
    await page.mouse.move(crown.x + 12, crown.y, {steps: 8});
    await page.waitForSelector('#rabbit.content', {timeout: 600});
    const timer = page.locator('#timer-fill');
    const paused = Number(await timer.getAttribute('width'));
    // Keep stroking past the configured three-second reveal.
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(420);
      await page.mouse.move(crown.x + (i % 2 ? 12 : -12), crown.y, {steps: 6});
      assert.ok(await page.locator('#rabbit.up.content').count());
      assert.ok(Math.abs(Number(await timer.getAttribute('width')) - paused) < .01);
    }
    await page.waitForSelector('#rabbit.up:not(.content)', {timeout: 1800});
    await page.waitForFunction(value => Number(document.querySelector('#timer-fill').getAttribute('width')) < value, paused);
  }
  if (input === 'stars') {
    await page.waitForFunction(() => document.querySelector('#rabbit').getAnimations().length === 0);
    const nose = await page.locator('.muzzle').evaluate(node => {
      const point = new DOMPoint(300, 256).matrixTransform(node.getScreenCTM());
      return {x: point.x, y: point.y};
    });
    await page.mouse.move(nose.x - 12, nose.y);
    await page.mouse.move(nose.x + 12, nose.y, {steps: 12});
    await page.waitForSelector('#rabbit.sneezing:not(.content)', {timeout: 600});
    await page.waitForSelector('#rabbit.up:not(.sneezing)', {timeout: 1600});
  }
  await state('hiding');
  await preview('exit', 380);
  await state('idle');
  assert.equal(await page.locator('#history-mini span').count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width, height, input, reducedMotion, 'OK');
}

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    await check(browser, 1280, 800, 'stars');
    await check(browser, 390, 844, 'touch');
    await check(browser, 667, 320, 'keyboard');
    await check(browser, 820, 640, 'keyboard', 'reduce');
  } finally {
    await browser.close();
  }
})();
