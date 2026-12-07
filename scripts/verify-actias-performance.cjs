const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const browser = await chromium.launch({ headless: true, executablePath: process.argv[3], args: ['--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1460, height: 960 } });
    const errors = [];
    const levels = {};
    const playingChecks = {};
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept(dialog.type() === 'prompt' ? '两线演奏' : undefined));
    await page.addInitScript(() => {
        const connect = AudioNode.prototype.connect;
        window.meters = [];
        AudioNode.prototype.connect = function(destination, ...args) {
            if (destination instanceof AudioDestinationNode) {
                const meter = this.context.createAnalyser();
                connect.call(this, meter);
                window.meters.push(meter);
            }
            return connect.call(this, destination, ...args);
        };
    });
    const level = () => page.evaluate(async () => {
        let peak = 0;
        for (let i = 0; i < 15; i++) {
            await new Promise(r => setTimeout(r, 70));
            for (const meter of window.meters) {
                const data = new Float32Array(meter.fftSize);
                meter.getFloatTimeDomainData(data);
                for (const value of data) peak = Math.max(peak, Math.abs(value));
            }
        }
        return peak;
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const save = async () => {
        await button('保存工程').click();
        return page.evaluate(() => JSON.parse(localStorage.getItem('q1synth.project.v1')));
    };
    try {
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        const credit = page.locator('footer a[href="/credits.html"]');
        await credit.waitFor();
        assert.equal(await credit.count(), 1);
        const source = await page.request.get(new URL('/credits.html', page.url()).href);
        assert.equal(source.status(), 200);
        assert.match(await source.text(), /音频素材与输出/);
        const samples = await page.evaluate(async () => {
            const urls = await (await fetch('/samples/samples.json')).json();
            const ctx = new OfflineAudioContext(1, 1, 44100);
            const decoded = [];
            for (const url of urls.filter(url => url.startsWith('/samples/actias/'))) {
                const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
                assertFiniteAudio(buffer);
                decoded.push(url);
            }
            function assertFiniteAudio(buffer) {
                const data = buffer.getChannelData(0);
                if (!data.length || !data.some(v => Math.abs(v) > 0.0001) || data.some(v => !Number.isFinite(v))) {
                    throw new Error('Invalid audio buffer');
                }
            }
            return decoded;
        });
        assert.equal(samples.length, 18);

        for (const name of ['a demo', 'CT glass synth', 'ct resonant combs', 'ct drone pads', '冷雾颗粒']) {
            await button('预设').click();
            await button(name === '冷雾颗粒' ? '载入冷雾颗粒' : '载入演奏工程 ' + name).click();
            assert.equal(await page.getByLabel('工程名称').inputValue(), name);
            await page.locator('.drone-button').click();
            await page.locator('[data-midi-note="60"]').click();
            levels[name] = await level();
            assert.ok(levels[name] > 0.0001 && levels[name] < 0.97, name + ' invalid held-note level: ' + levels[name]);
            if (name !== '冷雾颗粒') {
                const stage = page.locator('.bloch-stage').first();
                const sphere = stage.locator('canvas');
                const parameter = {
                    'a demo': 'op2ratio', 'CT glass synth': 'modi', 'ct resonant combs': 'samplerRate', 'ct drone pads': 'gridRows',
                }[name];
                const routedValue = page.locator('.performance-side [data-patch-param="' + parameter + '"] .route-name output');
                const originalParameter = await routedValue.textContent();
                const phaseDrag = name === 'ct drone pads';
                const phase = page.getByLabel('q0 lambda', { exact: true });
                const before = phaseDrag ? Number(await phase.inputValue()) : await stage.getAttribute('data-rotation');
                await sphere.scrollIntoViewIfNeeded();
                const box = await sphere.boundingBox();
                assert.ok(box && box.width > 40);
                const x = box.x + box.width / 2, y = box.y + box.height / 2;
                if (phaseDrag) await page.keyboard.down('Shift');
                await page.mouse.move(x, y);
                await page.mouse.down();
                await page.mouse.move(x + box.width * 0.13, y + (phaseDrag ? 0 : box.height * 0.17), { steps: 12 });
                await page.mouse.up();
                if (phaseDrag) {
                    await page.keyboard.up('Shift');
                    assert.ok(Number(await phase.inputValue()) > before + 1, name + ' did not change phase');
                } else {
                    await page.waitForFunction(old => document.querySelector('.bloch-stage').dataset.rotation !== old, before);
                }
                assert.equal(await page.locator('.piano-key.held').count(), 1);
                assert.notEqual(await routedValue.textContent(), originalParameter, name + ' route did not respond');
                const dragged = await level();
                assert.ok(dragged > 0.0001 && dragged < 0.97, name + ' invalid dragged level: ' + dragged);
                await button('全部停音').click();
                await page.getByLabel('测量过渡秒数').fill('1.8');
                await button('测量 Z').click();
                const measured = await level();
                assert.ok(measured > 0.0001 && measured < 0.97, name + ' invalid measurement level: ' + measured);
                await page.getByLabel('取消测量').click();
                playingChecks[name] = { dragged, measured };
            }
            const project = await save();
            await button('全部停音').click();
            if (name === 'ct resonant combs') {
                await page.route('**/samples/samples.json', async route => {
                    await new Promise(resolve => setTimeout(resolve, 600));
                    await route.continue();
                }, { times: 1 });
            }
            await page.reload();
            await page.waitForFunction(name => document.querySelector('[aria-label="工程名称"]')?.value === name, name);
            assert.deepEqual(await save(), project);
            await page.locator('.drone-button').click();
            await page.locator('[data-midi-note="60"]').click();
            assert.ok(await level() > 0.0001, name + ' reopened without audio');
            await button('全部停音').click();
        }
        await button('量子电路').click();
        await page.getByLabel('量子门', { exact: true }).selectOption('H');
        await page.locator('.gate-tools button[aria-label]').first().click();
        const count = await page.locator('.wire-gate').count();
        await button('存电路').click();
        await page.locator('.wire-gate').last().click();
        await page.keyboard.press('Backspace');
        assert.equal(await page.locator('.wire-gate').count(), count - 1);
        await button('重载电路').click();
        assert.equal(await page.locator('.wire-gate').count(), count);
        await page.reload();
        await button('量子电路').click();
        await page.getByLabel('电路预设').selectOption({ label: '两线演奏' });
        assert.equal(await page.locator('.wire-gate').count(), count);

        await button('映射').click();
        // A previously unconnected target can now be patched starting at the parameter end.
        const port = page.getByLabel('从 q0 λ 连接', { exact: true });
        const jack = page.locator('.patch-jack[data-connected="false"]').first();
        const row = jack.locator('xpath=ancestor::*[@data-patch-param][1]');
        const param = await row.getAttribute('data-patch-param');
        const target = page.locator(`[data-patch-param="${param}"]`);
        await jack.dragTo(port);
        assert.equal(await target.locator('.patch-jack').getAttribute('data-component'), 'lambda');
        const lock = target.locator('.route-lock');
        await lock.click();
        const blankLock = page.locator('.route-row').filter({ has: page.locator('.patch-jack[data-connected="false"]') }).first();
        const blankId = await blankLock.getAttribute('data-patch-param');
        await blankLock.locator('.route-lock').click();
        const frozen = await save();
        await button('声音').click();
        await button('随机化音源参数范围').click();
        await button('随机化音高与增益范围').click();
        await button('随机化效果范围').click();
        const shuffled = await save();
        const storedParam = (p, id) => Object.values(p.synthesis.params).flat().find(item => item.id === id);
        for (const id of [param, blankId]) assert.deepEqual(storedParam(frozen, id).values, storedParam(shuffled, id).values);
        assert.equal(storedParam(shuffled, blankId).rangeLocked, true);
        await page.reload();
        assert.equal(storedParam(await save(), blankId).rangeLocked, true);
        assert.notDeepEqual(frozen.synthesis.params, shuffled.synthesis.params);
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ samples: samples.length, peaks: levels, playingChecks, circuitRecall: true, reversePatch: true, lockedShuffle: true, errors }, null, 2));
    } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
