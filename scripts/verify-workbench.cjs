const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const checkBlochRender = require('./check-bloch-render.cjs');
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
        await page.getByRole('button', { name: '演奏模式', exact: true }).waitFor();
        assert.equal(await page.getByRole('button', { name: '单量子版', exact: true }).count(), 0);
        await font();
        checks.keyboardKeys = await page.locator('.piano-key').count();
        assert.equal(checks.keyboardKeys, 25);
        [checks.canvas] = await page.locator('.bloch-stage canvas').evaluateAll(checkBlochRender);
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
        await page.getByRole('button', { name: '演奏模式', exact: true }).click();
        await page.getByRole('button', { name: '退出演奏', exact: true }).click();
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
        await page.getByRole('button', { name: '演奏模式', exact: true }).waitFor();
        await font();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '浏览器验收');
        assert.ok(await page.getByLabel('添加量子比特', { exact: true }).isDisabled());
        await page.getByRole('button', { name: '声音', exact: true }).click();
        await page.screenshot({ path: path.join(directory, 'sound.png') });
        await page.getByRole('button', { name: '量子比特', exact: true }).click();
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            assert.equal(await page.getByRole('button', { name: '单量子版', exact: true }).count(), 0);
            checks[`overflow${width}`] = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
            assert.equal(checks[`overflow${width}`], false);
            const piano = await page.locator('.piano').boundingBox();
            assert.ok(piano.y >= 0 && piano.y + piano.height <= 844, 'Keyboard must remain visible on mobile');
            const canvases = await page.locator('.bloch-stage canvas').evaluateAll(checkBlochRender);
            assert.equal(canvases.length, 6, 'All six qubit spheres must remain mounted');
            assert.ok(canvases.every(({ colored }) => colored > 100), 'Every mobile Bloch sphere must render');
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
        const tab = name => page.getByRole('button', { name, exact: true }).click();
        const midi = data => page.evaluate(data => window.__midi(data), data);
        const midiKey = page.locator('[data-midi-note="60"]');
        const waitForNote = pressed => midiKey.and(page.locator('[aria-pressed="' + pressed + '"]')).waitFor();
        const releasePeak = async () => {
            let value = await peak();
            for (let i = 0; value >= 0.001 && i < 7; i++) value = await peak();
            return value;
        };
        const sourcePort = (qubit, component) => page.getByLabel(`从 q${qubit} ${component} 连接`, { exact: true });
        const jack = name => page.getByLabel(`接入${name}`, { exact: true });
        const gainSource = page.getByLabel('增益来源', { exact: true });
        const setDryGain = async () => {
            for (const [label, value] of [['增益范围 A', '0'], ['增益范围 B', '1'], ['混响范围 A', '0']]) {
                await page.getByLabel(label, { exact: true }).evaluate((element, value) => {
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value);
                    element.dispatchEvent(new Event('input', { bubbles: true }));
                }, value);
            }
        };
        const dragTo = async (from, to, fraction = 0.5, during) => {
            await from.scrollIntoViewIfNeeded();
            await to.scrollIntoViewIfNeeded();
            const a = await from.boundingBox();
            const b = await to.boundingBox();
            await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
            await page.mouse.down();
            await page.mouse.move(b.x + b.width * fraction, b.y + b.height / 2, { steps: 10 });
            try { if (during) await during(); } finally { await page.mouse.up(); }
        };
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
            if (engine === 'FM') {
                await presets.click();
                await tab('存入当前');
                await presets.click();
            }
            await midi([0x90, 60, 100]);
            await waitForNote('true');
            let value = await peak();
            if (sample && value < 0.001) value = await peak();
            assert.ok(value > 0.001, name + ' is silent');
            await midi([0xb0, 64, 64]);
            await midi([0x80, 60, 0]);
            await waitForNote('true');
            const pedalPeak = await peak();
            assert.ok(pedalPeak > 0.001, name + ' loses audio under the sustain pedal');
            await midi([0xb0, 64, 63]);
            await waitForNote('false');
            const pedalReleasePeak = await releasePeak();
            assert.ok(pedalReleasePeak < 0.001, name + ' keeps sounding after the pedal is released');
            await tab('全部停音');

            await tab('测量 Z');
            const measurementPeak = await peak();
            assert.ok(measurementPeak > 0.001, name + ' does not voice standalone measurements');
            await page.getByLabel('取消测量', { exact: true }).click();
            await tab('全部停音');
            await tab('持续音');
            await midi([0x90, 60, 100]);
            await waitForNote('true');
            await midi([0x80, 60, 0]);
            const latchedPeak = await peak();
            assert.ok(latchedPeak > 0.001, name + ' loses the latched note');

            await page.getByLabel('测后归零', { exact: true }).check();
            await page.getByLabel('测量过渡秒数').fill('0.4');
            await tab('测量 Z');
            const heldMeasurementPeak = await peak();
            assert.ok(heldMeasurementPeak > 0.001, name + ' is silent during measurement with a held note');
            await page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
            await waitForNote('true');

            await tab('映射');
            await setDryGain();
            await dragTo(sourcePort(0, 'z'), jack('增益'));
            const livePeak = await peak();
            assert.ok(livePeak > 0.001, name + ' fails to voice the connected gain');
            await dragTo(sourcePort(qubits - 1, 'P(1)'), jack('增益'));
            const sourceLabel = await gainSource.locator('option:checked').innerText();
            assert.equal(sourceLabel, 'q' + (qubits - 1) + ' · P(1)');
            await page.waitForTimeout(220);
            const mutedPeak = await peak();
            assert.ok(mutedPeak < 0.001, name + ' does not mute the live voice: ' + mutedPeak);
            await dragTo(sourcePort(0, 'z'), jack('增益'));
            const restoredPeak = await peak();
            assert.ok(restoredPeak > 0.001, name + ' fails to restore gain on a live voice');
            await waitForNote('true');
            await tab('持续音');
            await waitForNote('false');
            const latchReleasePeak = await releasePeak();
            assert.ok(latchReleasePeak < 0.001, name + ' keeps sounding after disabling latch');
            await tab('全部停音');
            await tab('量子比特');
            checks.factoryPresets.push({ name, qubits, peak: value, pedalPeak, pedalReleasePeak, latchedPeak, latchReleasePeak,
                measurementPeak, heldMeasurementPeak, livePeak, mutedPeak, restoredPeak });
        }
        await page.reload();
        await presets.click();
        assert.match(await page.getByLabel('自订槽位').innerText(), /玻璃脉冲/);
        await page.getByRole('button', { name: '载入槽位', exact: true }).click();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '玻璃脉冲');
        checks.presetRestoredAfterReload = true;

        await presets.click();
        await page.getByLabel('载入双星合鸣', { exact: true }).click();
        await tab('量子电路');
        const gateType = page.getByLabel('量子门', { exact: true });
        await page.getByLabel('从电路图编辑门 1', { exact: true }).click();
        assert.equal(await gateType.inputValue(), 'H');
        await gateType.selectOption('X');
        await tab('应用修改');
        assert.equal(await page.getByLabel('编辑门 1', { exact: true }).innerText(), 'X');

        await gateType.selectOption('Ry');
        const target = page.getByLabel('目标量子比特', { exact: true });
        const q1 = await target.locator('option').filter({ hasText: /^q1$/ }).getAttribute('value');
        await target.selectOption(q1);
        await page.getByLabel('量子门角度').fill('90');
        await page.getByLabel('添加量子门', { exact: true }).click();
        await page.setViewportSize({ width: 320, height: 844 });
        await page.getByLabel('编辑门 3', { exact: true }).click();
        await page.getByLabel('量子门角度').fill('180');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({ path: path.join(directory, 'gate-editor-320.png') });
        await tab('应用修改');
        await tab('量子比特');
        checks.editedCircuit = await page.locator('.probability-list').innerText();
        assert.match(checks.editedCircuit, /\|01⟩\s+100\.0%/);

        await tab('映射');
        await gainSource.selectOption(q1 + ':z');
        // Measure the gain route with a dry signal so the preset's reverb tail cannot mask it.
        await setDryGain();
        await page.getByLabel('快速选择量子比特 q1', { exact: true }).click();
        await tab('仅当前球');
        assert.equal(await page.getByLabel('音符来源', { exact: true }).count(), 0);
        assert.ok(Number(await page.getByLabel('增益来源读数', { exact: true }).getAttribute('value')) > 0.99);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({ path: path.join(directory, 'mapping-320.png') });
        await page.locator('h1').click();
        await page.keyboard.down('z');
        checks.mappingBeforeReverse = await peak();
        assert.ok(checks.mappingBeforeReverse > 0.001);
        await page.getByLabel('反转增益范围', { exact: true }).click();
        await page.waitForTimeout(180);
        checks.mappingAfterReverse = await peak();
        assert.ok(checks.mappingAfterReverse < 0.001, 'Dry signal after reversing gain: ' + checks.mappingAfterReverse);
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await page.keyboard.up('z');
        await page.getByLabel('全部停音', { exact: true }).click();

        await page.getByLabel('工程名称').fill('电路与映射验收');
        await presets.click();
        await page.getByLabel('自订槽位').selectOption('2');
        await tab('存入当前');
        await page.reload();
        await presets.click();
        await page.getByLabel('自订槽位').selectOption('2');
        await tab('载入槽位');
        assert.equal(await page.getByLabel('工程名称').inputValue(), '电路与映射验收');
        assert.equal(await page.locator('.probability-list').innerText(), checks.editedCircuit);
        await tab('映射');
        assert.equal(await gainSource.inputValue(), q1 + ':z');
        assert.equal(await page.getByLabel('增益范围 A', { exact: true }).inputValue(), '1');
        assert.equal(await page.getByLabel('增益范围 B', { exact: true }).inputValue(), '0');
        checks.editedPresetRestored = true;

        await page.setViewportSize({ width: 1440, height: 1000 });
        await presets.click();
        await page.getByLabel('载入双星合鸣', { exact: true }).click();
        await tab('量子电路');
        const wire = i => page.locator('.circuit-wire').nth(i);
        const cell = (row, column) => wire(row).locator(`[data-circuit-cell="${column}"]`);
        const editor = i => page.getByLabel(`从电路图编辑门 ${i}`, { exact: true });
        const gateOrder = () => page.locator('.gate-list-edit').allTextContents();
        await gateType.selectOption('Ry');
        await page.getByLabel('量子门角度').fill('180');
        await dragTo(page.getByLabel('门库 Ry', { exact: true }), cell(1, 1), 0.2, async () => {
            assert.equal(await cell(1, 1).getAttribute('data-drop-edge'), 'left');
            await page.screenshot({ path: path.join(directory, 'circuit-drag.png') });
        });
        assert.deepEqual(await gateOrder(), ['H', 'Ry', 'CX']);
        assert.equal(await wire(1).locator('.wire-gate').first().innerText(), 'Ry');
        await dragTo(editor(2), wire(1).locator('.wire-end'));
        assert.deepEqual(await gateOrder(), ['H', 'CX', 'Ry']);
        await dragTo(editor(2), wire(0).locator('.wire-end'));
        assert.deepEqual(await gateOrder(), ['H', 'CX', 'Ry']);
        await dragTo(editor(1), cell(1, 0), 0.2);
        assert.equal(await wire(1).locator('.wire-gate').first().innerText(), 'H');
        await dragTo(editor(1), cell(0, 0), 0.2);
        await editor(1).click();
        await gateType.selectOption('X');
        await tab('应用修改');
        await editor(3).click();
        assert.equal(await page.getByLabel('量子门角度').inputValue(), '180');
        await tab('取消修改');
        checks.draggedGateOrder = await gateOrder();
        assert.deepEqual(checks.draggedGateOrder, ['X', 'CX', 'Ry']);
        await tab('量子比特');
        assert.match(await page.locator('.probability-list').innerText(), /\|01⟩\s+100\.0%/);
        await tab('映射');
        const q0Z = await gainSource.locator('option').filter({ hasText: /^q0 · z$/ }).getAttribute('value');
        const q1Z = await gainSource.locator('option').filter({ hasText: /^q1 · z$/ }).getAttribute('value');
        await dragTo(sourcePort(0, 'x'), jack('声像'), 0.5, async () => {
            assert.equal(await page.locator('.patch-lead').count(), 1);
            assert.equal(await jack('声像').locator('xpath=../..').getAttribute('data-drop-active'), 'true');
            await page.screenshot({ path: path.join(directory, 'patch-drag.png') });
        });
        const panSource = page.getByLabel('声像来源', { exact: true });
        const panValue = await panSource.locator('option').filter({ hasText: /^q0 · x$/ }).getAttribute('value');
        assert.equal(await panSource.inputValue(), panValue);
        await dragTo(sourcePort(1, 'z'), jack('增益'));
        assert.equal(await gainSource.inputValue(), q1Z);
        await setDryGain();
        await page.locator('h1').click();
        await page.keyboard.down('z');
        checks.dragConnectedPeak = await peak();
        assert.ok(checks.dragConnectedPeak > 0.001);
        await dragTo(sourcePort(0, 'z'), jack('增益'));
        assert.equal(await gainSource.inputValue(), q0Z);
        await page.waitForTimeout(200);
        checks.dragMutedPeak = await peak();
        assert.ok(checks.dragMutedPeak < 0.001);
        await dragTo(sourcePort(1, 'z'), jack('增益'));
        checks.dragRestoredPeak = await peak();
        assert.ok(checks.dragRestoredPeak > 0.001);
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await page.keyboard.up('z');
        await page.getByLabel('全部停音', { exact: true }).click();
        await sourcePort(0, 'y').click();
        await page.keyboard.press('Escape');
        assert.equal(await sourcePort(0, 'y').getAttribute('aria-pressed'), 'false');
        assert.equal(await gainSource.inputValue(), q1Z);
        await page.getByLabel('工程名称').fill('多球接线验收');
        await page.getByLabel('保存工程', { exact: true }).click();
        const projectJSON = await page.evaluate(() => localStorage.getItem('q1synth.project.v1'));
        await presets.click();
        await page.getByLabel('自订槽位').selectOption('3');
        await tab('存入当前');
        await page.reload();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '多球接线验收');
        await tab('量子电路');
        assert.deepEqual(await gateOrder(), checks.draggedGateOrder);
        await tab('映射');
        assert.equal(await panSource.inputValue(), panValue);
        assert.equal(await gainSource.inputValue(), q1Z);
        await presets.click();
        await page.getByLabel('载入玻璃脉冲', { exact: true }).click();
        await presets.click();
        await page.getByLabel('自订槽位').selectOption('3');
        await tab('载入槽位');
        await page.getByLabel('保存工程', { exact: true }).click();
        const reopened = await page.evaluate(() => localStorage.getItem('q1synth.project.v1'));
        assert.deepEqual(JSON.parse(reopened), JSON.parse(projectJSON));
        checks.draggedProjectAndPresetRestored = true;

        const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        touch.on('pageerror', error => errors.push(error.message));
        await touch.goto(page.url());
        await touch.getByRole('button', { name: '预设', exact: true }).tap();
        touch.on('dialog', dialog => dialog.accept());
        await touch.getByLabel('载入双星合鸣', { exact: true }).tap();
        await touch.getByRole('button', { name: '映射', exact: true }).tap();
        await touch.getByLabel('快速选择量子比特 q1', { exact: true }).tap();
        await touch.getByLabel('从 q1 z 连接', { exact: true }).tap();
        await touch.getByLabel('接入增益', { exact: true }).tap();
        assert.equal(await touch.getByLabel('增益来源', { exact: true }).inputValue(), q1Z);
        assert.equal(await touch.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await touch.screenshot({ path: path.join(directory, 'patch-touch.png') });
        await touch.getByRole('button', { name: '量子电路', exact: true }).tap();
        await touch.getByLabel('量子门', { exact: true }).selectOption('Z');
        for (let i = 0; i < 6; i++) await touch.getByLabel('添加量子门', { exact: true }).tap();
        const scroll = touch.locator('.circuit-scroll');
        const firstGate = touch.getByLabel('从电路图编辑门 1', { exact: true });
        await scroll.scrollIntoViewIfNeeded();
        await firstGate.scrollIntoViewIfNeeded();
        const firstBox = await firstGate.boundingBox();
        const boardBox = await scroll.boundingBox();
        const client = await touch.context().newCDPSession(touch);
        const y = firstBox.y + firstBox.height / 2;
        await client.send('Input.dispatchTouchEvent', {
            type: 'touchStart', touchPoints: [{ x: firstBox.x + firstBox.width / 2, y }],
        });
        await client.send('Input.dispatchTouchEvent', {
            type: 'touchMove', touchPoints: [{ x: boardBox.x + boardBox.width - 8, y }],
        });
        await touch.waitForFunction(() => {
            const board = document.querySelector('.circuit-scroll');
            return board.scrollLeft > 0 && board.scrollLeft + board.clientWidth >= board.scrollWidth - 1;
        }, null, { timeout: 5000 });
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        assert.deepEqual(await touch.locator('.gate-list-edit').allTextContents(), ['CX', 'Z', 'Z', 'Z', 'Z', 'Z', 'Z', 'H']);
        await touch.close();
        checks.touchPatch = true;
        checks.touchCircuitScroll = true;

        await page.evaluate(() => localStorage.removeItem('q1synth.project.v1'));
        await page.reload();
        await tab('量子电路');
        const ccx = page.getByLabel('门库 CCX', { exact: true });
        const addWire = page.getByLabel('添加量子比特', { exact: true });
        assert.equal(await ccx.isDisabled(), true);
        await addWire.click();
        assert.equal(await ccx.isDisabled(), true);
        await addWire.click();
        assert.equal(await ccx.isEnabled(), true);
        await addWire.click();
        const x = page.getByLabel('门库 X', { exact: true });
        await dragTo(x, wire(0).locator('.wire-end'));
        await dragTo(x, wire(1).locator('.wire-end'));
        await dragTo(ccx, wire(2).locator('.wire-end'));
        assert.deepEqual(await gateOrder(), ['X', 'X', 'CCX']);
        assert.equal(await cell(0, 2).innerText(), '●');
        assert.equal(await cell(1, 2).innerText(), '●');
        assert.equal(await cell(2, 2).innerText(), 'CCX');
        await tab('量子比特');
        assert.match(await page.locator('.probability-list').innerText(), /\|0111⟩\s+100\.0%/);
        await tab('量子电路');
        await editor(3).click();
        await page.getByLabel('第二控制量子比特').selectOption({ label: 'q3' });
        await tab('应用修改');
        assert.equal(await cell(3, 2).innerText(), '●');
        await tab('量子比特');
        assert.match(await page.locator('.probability-list').innerText(), /\|0011⟩\s+100\.0%/);
        await tab('量子电路');
        const controlPoint = number => page.getByRole('button', { name: `第 3 门控制点 ${number}`, exact: true });
        await dragTo(controlPoint(1), cell(1, 0));
        assert.equal(await cell(1, 2).locator('.wire-control').getAttribute('aria-label'), '第 3 门控制点 1');
        await dragTo(controlPoint(2), cell(2, 2));
        assert.equal(await cell(2, 2).locator('.wire-control').getAttribute('aria-label'), '第 3 门控制点 2');
        assert.equal(await cell(3, 2).locator('.wire-gate').innerText(), 'CCX');
        await dragTo(editor(3), cell(0, 2), 0.25);
        assert.equal(await cell(0, 2).locator('.wire-gate').innerText(), 'CCX');
        await dragTo(editor(3), cell(1, 2), 0.25);
        assert.equal(await cell(1, 2).locator('.wire-gate').innerText(), 'CCX');
        assert.equal(await cell(0, 2).locator('.wire-control').getAttribute('aria-label'), '第 3 门控制点 1');
        assert.deepEqual(await gateOrder(), ['X', 'X', 'CCX']);
        await tab('映射');
        const modulation = page.getByLabel('调制来源', { exact: true });
        const oldSource = await modulation.inputValue();
        assert.notEqual(oldSource, '');
        const lock = page.getByRole('button', { name: '锁定调制接线', exact: true });
        await lock.click();
        assert.equal(await modulation.isDisabled(), true);
        await tab('清除接线');
        assert.equal(await modulation.inputValue(), oldSource);
        assert.equal(await gainSource.inputValue(), '');
        await tab('自动接线');
        assert.equal(await modulation.inputValue(), oldSource);
        assert.notEqual(await gainSource.inputValue(), '');
        const rail = page.getByRole('group', { name: '增益范围', exact: true });
        assert.equal(await rail.getByRole('slider').count(), 2);
        await rail.getByRole('slider', { name: '增益范围 A', exact: true }).press('Home');
        assert.equal(await rail.getByRole('slider', { name: '增益范围 A', exact: true }).inputValue(), '0');
        await page.getByLabel('保存工程', { exact: true }).click();
        await page.reload();
        await tab('量子电路');
        assert.equal(await cell(1, 2).locator('.wire-gate').innerText(), 'CCX');
        assert.equal(await cell(0, 2).locator('.wire-control').getAttribute('aria-label'), '第 3 门控制点 1');
        assert.equal(await cell(2, 2).locator('.wire-control').getAttribute('aria-label'), '第 3 门控制点 2');
        await tab('映射');
        assert.equal(await lock.getAttribute('aria-pressed'), 'true');
        assert.equal(await modulation.inputValue(), oldSource);
        assert.equal(await rail.getByRole('slider', { name: '增益范围 A', exact: true }).inputValue(), '0');
        await lock.click();
        assert.equal(await modulation.isEnabled(), true);
        checks.actiasCircuitAndMapping = true;

        await page.evaluate(() => localStorage.removeItem('q1synth.project.v1'));
        await page.reload();
        const removeWire = page.getByRole('button', { name: '删除量子比特', exact: true });
        const activeSpheres = page.locator('.bloch-overview-item');
        for (const [width, height, total] of [[1366, 768, 2], [390, 844, 6], [320, 740, 6]]) {
            await page.setViewportSize({ width, height });
            assert.equal(await removeWire.isDisabled(), true);
            for (let i = 1; i < total; i++) await addWire.click();
            assert.equal(await activeSpheres.count(), total);
            await page.getByLabel('快速选择量子比特 q' + (total - 1), { exact: true }).click();
            assert.match(await removeWire.innerText(), new RegExp('q' + (total - 1) + '$'));
            const actionsVisible = await page.getByRole('group', { name: '量子比特管理' }).evaluate(group =>
                [...group.querySelectorAll('button')].every(button => {
                    const rect = button.getBoundingClientRect();
                    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                    return hit?.closest('button') === button;
                }));
            assert.equal(actionsVisible, true, 'Qubit controls are clipped at viewport width ' + width);
            for (let remaining = total - 1; remaining >= 1; remaining--) {
                await removeWire.click();
                assert.equal(await activeSpheres.count(), remaining);
            }
            assert.equal(await removeWire.isDisabled(), true);
            assert.equal(await addWire.isEnabled(), true);
        }
        checks.qubitControlsVisibleAndDeletable = true;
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
