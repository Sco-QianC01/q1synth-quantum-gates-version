const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const directory = path.resolve(__dirname, '../.deployment/workbench');
    fs.mkdirSync(directory, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.argv[3], headless: true,
        args: ['--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(() => {
        const connect = AudioNode.prototype.connect;
        window.__meters = [];
        AudioNode.prototype.connect = function(destination, ...args) {
            if (destination instanceof AudioDestinationNode) {
                const meter = this.context.createAnalyser();
                meter.fftSize = 2048;
                connect.call(this, meter);
                connect.call(meter, destination, ...args);
                window.__meters.push(meter);
                return destination;
            }
            return connect.call(this, destination, ...args);
        };
    });
    async function peak() {
        return page.evaluate(async () => {
            let peak = 0;
            for (let i = 0; i < 8; i++) {
                await new Promise(resolve => setTimeout(resolve, 60));
                for (const meter of window.__meters) {
                    if (meter.context.state !== 'running') continue;
                    const samples = new Float32Array(meter.fftSize);
                    meter.getFloatTimeDomainData(samples);
                    for (const value of samples) peak = Math.max(peak, Math.abs(value));
                }
            }
            return peak;
        });
    }
    async function font() {
        if (!process.env.QA_FONT) return;
        await page.addStyleTag({ content: '@font-face { font-family: "Microsoft YaHei"; src: url("/__qa-font"); }' });
        await page.evaluate(() => document.fonts.load('14px "Microsoft YaHei"'));
    }
    if (process.env.QA_FONT) await page.route('**/__qa-font', route => route.fulfill({
        contentType: 'font/ttf', body: fs.readFileSync(process.env.QA_FONT),
    }));
    const checks = {};
    try {
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await page.getByRole('button', { name: '经典视图', exact: true }).waitFor();
        await font();
        checks.keyboardKeys = await page.locator('.piano-key').count();
        assert.equal(checks.keyboardKeys, 25);
        checks.canvas = await page.locator('canvas').evaluate(canvas => {
            const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
            const pixels = new Uint8Array(canvas.width * canvas.height * 4);
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            return { width: canvas.width, height: canvas.height, colored: pixels.filter((value, i) => i % 4 === 3 && value > 0).length };
        });
        assert.ok(checks.canvas.colored > 100);
        await page.screenshot({ path: path.join(directory, 'desktop.png') });
        checks.performanceEnvelopes = await page.locator('.performance-envelopes input').count();
        assert.equal(checks.performanceEnvelopes, 8);
        const attack = page.getByLabel('起音振幅包络', { exact: true });
        const beforeAttack = Number(await attack.inputValue());
        await attack.press('ArrowRight');
        assert.ok(Number(await attack.inputValue()) > beforeAttack, 'Performance envelope must update');
        await attack.press('ArrowLeft');
        for (const [width, height] of [[1366, 768], [1920, 1080]]) {
            await page.setViewportSize({ width, height });
            const stateView = await page.locator('.state-view').boundingBox();
            const performance = await page.locator('.performance').boundingBox();
            const keys = await page.locator('.piano').boundingBox();
            assert.ok(stateView.y + stateView.height <= performance.y, 'Performance panel clips the sphere');
            assert.ok(keys.y + keys.height <= height, 'Keyboard is outside the viewport');
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            await page.screenshot({ path: path.join(directory, `desktop-${width}.png`) });
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        const sphereBefore = await page.locator('.bloch-stage').first().getAttribute('aria-label');
        const box = await page.locator('.bloch-stage').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.65, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction(before => document.querySelector('.bloch-stage').getAttribute('aria-label') !== before, sphereBefore);
        assert.notEqual(await page.locator('.bloch-stage').first().getAttribute('aria-label'), sphereBefore);
        await page.locator('h1').click();
        await page.keyboard.down('z');
        await page.keyboard.down('x');
        await page.keyboard.down('c');
        assert.equal(await page.locator('.piano-key.held').count(), 3);
        checks.fmPeak = await peak();
        assert.ok(checks.fmPeak > 0.001, 'FM is silent');
        await page.screenshot({ path: path.join(directory, 'desktop-playing.png') });
        await page.keyboard.up('x');
        assert.equal(await page.locator('.piano-key.held').count(), 2);
        await page.keyboard.up('z');
        await page.keyboard.up('c');
        assert.equal(await page.locator('.piano-key.held').count(), 0);
        const firstKey = await page.getByRole('button', { name: 'C3', exact: true }).boundingBox();
        const secondKey = await page.getByRole('button', { name: 'D3', exact: true }).boundingBox();
        await page.mouse.move(firstKey.x + firstKey.width / 2, firstKey.y + firstKey.height - 12);
        await page.mouse.down();
        assert.equal(await page.getByRole('button', { name: 'C3', exact: true }).getAttribute('aria-pressed'), 'true');
        await page.mouse.move(secondKey.x + secondKey.width / 2, secondKey.y + secondKey.height - 12);
        assert.equal(await page.getByRole('button', { name: 'D3', exact: true }).getAttribute('aria-pressed'), 'true');
        assert.equal(await page.getByRole('button', { name: 'C3', exact: true }).getAttribute('aria-pressed'), 'false');
        await page.mouse.up();
        await page.waitForTimeout(5200);
        checks.releasePeak = await peak();
        assert.ok(checks.releasePeak < 0.001, 'Notes did not release');
        await page.getByRole('button', { name: '减法', exact: true }).click();
        await page.keyboard.down('z');
        checks.subtractivePeak = await peak();
        assert.ok(checks.subtractivePeak > 0.001, 'Subtractive is silent');
        await page.keyboard.up('z');
        await page.getByRole('button', { name: '全部停音', exact: true }).click();
        await page.waitForTimeout(150);
        checks.panicPeak = await peak();
        assert.ok(checks.panicPeak < 0.001, 'Panic did not silence release tails');
        await page.getByRole('button', { name: 'FM', exact: true }).click();
        await page.getByRole('button', { name: '量子电路', exact: true }).click();
        await page.getByRole('button', { name: 'Bell', exact: true }).click();
        await page.screenshot({ path: path.join(directory, 'circuit.png') });
        await page.getByRole('button', { name: '量子比特', exact: true }).click();
        const sphere = page.locator('.bloch-stage').first();
        assert.match(await sphere.getAttribute('aria-label'), /r 0\.000/);
        checks.bell = await page.locator('.probability-list').innerText();
        assert.ok(checks.bell.includes('|00⟩') && checks.bell.includes('|11⟩'));
        await page.getByLabel('测后归零', { exact: true }).uncheck();
        await page.getByLabel('测量过渡秒数').fill('0.4');
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        checks.measurement = await page.getByLabel('测量结果').innerText();
        assert.match(checks.measurement, /^\|(00|11)⟩$/);
        await page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
        assert.match(await sphere.getAttribute('aria-label'), /r 1\.000/);
        await page.getByLabel('恢复电路输出').click();
        assert.match(await sphere.getAttribute('aria-label'), /r 0\.000/);
        for (let i = 0; i < 4; i++) await page.getByLabel('添加量子比特', { exact: true }).click();
        assert.ok(await page.getByLabel('添加量子比特', { exact: true }).isDisabled());
        await page.getByRole('button', { name: '映射', exact: true }).click();
        const source = page.getByLabel('音符来源', { exact: true });
        const option = await source.locator('option').allTextContents();
        assert.ok(option.includes('q5 · P(1)'));
        const q5 = await source.locator('option').filter({ hasText: 'q5 · P(1)' }).getAttribute('value');
        await source.selectOption(q5);
        await page.screenshot({ path: path.join(directory, 'routing.png') });
        await page.getByLabel('工程名称').fill('浏览器验收');
        await page.getByLabel('保存工程', { exact: true }).click();
        const saved = await page.evaluate(() => localStorage.getItem('q1synth.project.v1'));
        assert.ok(JSON.parse(saved).program.qubits.length === 6);
        await page.getByLabel('工程名称').fill('未保存的修改');
        await page.getByRole('button', { name: '经典视图', exact: true }).click();
        await page.getByRole('button', { name: '多量子工作台', exact: true }).click();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '未保存的修改');
        assert.ok(await page.getByLabel('添加量子比特', { exact: true }).isDisabled());
        await page.locator('input[type=file]').setInputFiles({
            name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"version":99}'),
        });
        assert.equal(await page.getByLabel('工程名称').inputValue(), '未保存的修改');
        await page.locator('input[type=file]').setInputFiles({
            name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(saved),
        });
        await page.waitForFunction(() => document.querySelector('[aria-label="工程名称"]').value === '浏览器验收');
        assert.equal(await page.getByLabel('工程名称').inputValue(), '浏览器验收');
        await page.reload();
        await page.getByRole('button', { name: '经典视图', exact: true }).waitFor();
        await font();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '浏览器验收');
        assert.ok(await page.getByLabel('添加量子比特', { exact: true }).isDisabled());
        await page.getByRole('button', { name: '声音', exact: true }).click();
        await page.screenshot({ path: path.join(directory, 'sound.png') });
        await page.getByRole('button', { name: '量子比特', exact: true }).click();
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            assert.ok(await page.getByRole('button', { name: '经典视图', exact: true }).isVisible());
            checks[`overflow${width}`] = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
            assert.equal(checks[`overflow${width}`], false);
            const piano = await page.locator('.piano').boundingBox();
            assert.ok(piano.y >= 0 && piano.y + piano.height <= 844, 'Keyboard must remain visible on mobile');
            const canvases = await page.locator('.bloch-stage canvas').evaluateAll(elements => elements.map(element => {
                const gl = element.getContext('webgl2') || element.getContext('webgl');
                if (!gl) return 0;
                const pixels = new Uint8Array(element.width * element.height * 4);
                gl.readPixels(0, 0, element.width, element.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                return pixels.filter((value, i) => i % 4 === 3 && value > 0).length;
            }));
            assert.equal(canvases.length, 6, 'All six qubit spheres must remain mounted');
            assert.ok(canvases.every(pixels => pixels > 100), 'Every mobile Bloch sphere must render');
            await page.screenshot({ path: path.join(directory, `mobile-${width}.png`), fullPage: true });
        }
        await page.addInitScript(() => {
            const port = {
                id: 'qa-midi', name: 'Test MIDI', manufacturer: 'Test', version: '1',
                type: 'input', state: 'connected', connection: 'closed',
                onmidimessage: null, onstatechange: null,
                async open() { this.connection = 'open'; return this; },
                async close() { this.connection = 'closed'; return this; },
            };
            const access = { inputs: new Map([[port.id, port]]), outputs: new Map(), sysexEnabled: false, onstatechange: null };
            Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access });
            window.__midi = data => port.onmidimessage?.({ data: new Uint8Array(data), timeStamp: performance.now() });
        });
        await page.reload();
        await page.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]')?.value === 'qa-midi');
        await page.locator('h1').click();
        await page.evaluate(() => window.__midi([0x90, 60, 100]));
        await page.waitForFunction(() => document.querySelector('[data-midi-note="60"]').getAttribute('aria-pressed') === 'true');
        checks.virtualMidiPeak = await peak();
        assert.ok(checks.virtualMidiPeak > 0.001);
        await page.evaluate(() => { window.__midi([0xb0, 64, 127]); window.__midi([0x80, 60, 0]); });
        assert.equal(await page.locator('[data-midi-note="60"]').getAttribute('aria-pressed'), 'true');
        await page.evaluate(() => window.__midi([0xb0, 64, 0]));
        await page.waitForFunction(() => document.querySelector('[data-midi-note="60"]').getAttribute('aria-pressed') === 'false');
        await page.evaluate(() => { window.__midi([0x90, 60, 100]); window.__midi([0xb0, 120, 0]); });
        await page.waitForTimeout(150);
        checks.virtualMidiPanicPeak = await peak();
        assert.ok(checks.virtualMidiPanicPeak < 0.001);
        checks.midiTransport = 'simulated MIDIAccess; physical hardware not tested';
        const presets = page.getByRole('button', { name: '预设', exact: true });
        await presets.click();
        const panel = await page.getByRole('region', { name: '预设库' }).boundingBox();
        assert.ok(panel.x >= 0 && panel.x + panel.width <= 320, 'Preset panel overflows a narrow viewport');
        await page.screenshot({ path: path.join(directory, 'preset-mobile.png') });
        await presets.click();
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.route('https://tonejs.github.io/**', route => route.abort());
        checks.factoryPresets = [];
        for (const [name, engine, qubits] of [['玻璃脉冲', 'FM', 1], ['双星合鸣', '减法', 2], ['冷雾颗粒', '颗粒', 3]]) {
            await presets.click();
            if (engine === 'FM') await page.screenshot({ path: path.join(directory, 'preset-desktop.png') });
            const sample = engine === '颗粒' ? page.waitForResponse(response =>
                response.url().endsWith('/samples/IBM_Refrigerators.wav') && response.ok()) : null;
            await page.getByLabel('载入' + name, { exact: true }).click();
            if (sample) await (await sample).finished();
            assert.equal(await page.getByLabel('工程名称').inputValue(), name);
            assert.equal(await page.getByRole('button', { name: engine, exact: true }).getAttribute('aria-pressed'), 'true');
            assert.equal(await page.locator('.bloch-stage').count(), qubits);
            await page.locator('h1').click();
            await page.keyboard.down('z');
            let value = await peak();
            if (sample && value < 0.001) value = await peak();
            assert.ok(value > 0.001, name + ' is silent');
            await page.keyboard.up('z');
            await page.getByLabel('全部停音', { exact: true }).click();
            await page.getByRole('button', { name: '测量 Z', exact: true }).click();
            const measurementPeak = await peak();
            assert.ok(measurementPeak > 0.001, name + ' does not voice standalone measurements');
            await page.getByLabel('取消测量', { exact: true }).click();
            await page.getByLabel('全部停音', { exact: true }).click();
            checks.factoryPresets.push({ name, qubits, peak: value, measurementPeak });
            if (engine === 'FM') {
                await presets.click();
                await page.getByRole('button', { name: '存入当前', exact: true }).click();
                await presets.click();
            }
        }
        await page.reload();
        await presets.click();
        assert.match(await page.getByLabel('自订槽位').innerText(), /玻璃脉冲/);
        await page.getByRole('button', { name: '载入槽位', exact: true }).click();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '玻璃脉冲');
        checks.presetRestoredAfterReload = true;
        assert.deepEqual(errors, []);
        checks.errors = errors;
        fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify(checks, null, 2));
        console.log(JSON.stringify(checks, null, 2));
    } catch (error) {
        console.error('Browser page errors:', errors);
        await page.screenshot({ path: path.join(directory, 'failure.png') }).catch(() => {});
        throw error;
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
