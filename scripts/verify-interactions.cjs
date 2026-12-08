const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const checkBlochRender = require('./check-bloch-render.cjs');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const directory = path.resolve(__dirname, '../.deployment/interactions');
    fs.mkdirSync(directory, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.argv[3], headless: true, args: ['--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const checks = {};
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
        const port = {
            id: 'qa-midi', name: 'Test MIDI', manufacturer: 'Test', version: '1',
            type: 'input', state: 'connected', connection: 'closed', onmidimessage: null, onstatechange: null,
            async open() { this.connection = 'open'; return this; },
            async close() { this.connection = 'closed'; return this; },
        };
        const access = { inputs: new Map([[port.id, port]]), outputs: new Map(), sysexEnabled: false, onstatechange: null };
        Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access });
        window.__midi = data => port.onmidimessage?.({ data: new Uint8Array(data), timeStamp: performance.now() });
        const other = { ...port, id: 'qa-other', name: 'Other MIDI', onmidimessage: null, onstatechange: null };
        window.__hotplug = async (connected, current = false) => {
            const changed = current ? port : other;
            changed.state = connected ? 'connected' : 'disconnected';
            changed.connection = connected ? 'closed' : 'pending';
            if (connected) access.inputs.set(changed.id, changed);
            else access.inputs.delete(changed.id);
            await access.onstatechange?.({ port: changed });
        };
    });
    if (process.env.QA_FONT) await page.route('**/__qa-font', route => route.fulfill({
        contentType: 'font/ttf', body: fs.readFileSync(process.env.QA_FONT),
    }));
    const vector = async () => {
        const text = await page.locator('.bloch-stage').getAttribute('aria-label');
        const values = [...text.matchAll(/(?: x | y | z | r )(-?[\d.]+)/g)].map(match => Number(match[1]));
        return { x: values[0], y: values[1], z: values[2], radius: values[3] };
    };
    async function peak() {
        return page.evaluate(async () => {
            let peak = 0;
            for (let i = 0; i < 6; i++) {
                await new Promise(resolve => setTimeout(resolve, 70));
                for (const meter of window.__meters) {
                    if (meter.context.state !== 'running') continue;
                    const data = new Float32Array(meter.fftSize);
                    meter.getFloatTimeDomainData(data);
                    for (const value of data) peak = Math.max(peak, Math.abs(value));
                }
            }
            return peak;
        });
    }
    async function range(label, value) {
        await page.getByLabel(label, { exact: true }).evaluate((element, value) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, String(value));
            element.dispatchEvent(new Event('input', { bubbles: true }));
        }, value);
    }
    async function font() {
        if (!process.env.QA_FONT) return;
        await page.addStyleTag({ content: '@font-face {font-family:"Microsoft YaHei";src:url("/__qa-font");}' });
        await page.evaluate(() => document.fonts.load('14px "Microsoft YaHei"'));
    }
    async function idle() {
        await page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
        await page.waitForTimeout(80);
    }
    try {
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await page.locator('.bloch-stage').waitFor();
        await page.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]').value === 'qa-midi');
        await font();
        for (const [width, height] of [[1366, 768], [390, 844]]) {
            await page.setViewportSize({ width, height });
            const layout = await page.locator('.bloch-overview-item.selected').evaluate(card => {
                const bottom = card.getBoundingClientRect().bottom;
                return {
                    framed: getComputedStyle(card).borderColor !== 'rgba(0, 0, 0, 0)',
                    canvasFits: card.querySelector('canvas').getBoundingClientRect().bottom <= bottom,
                    readoutFits: card.querySelector('.vector-values').getBoundingClientRect().bottom <= bottom,
                };
            });
            assert.deepEqual(layout, { framed: false, canvasFits: true, readoutFits: true }, 'Single Bloch sphere at width ' + width);
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.evaluate(() => {
            window.__rotations = [];
            const sphere = document.querySelector('.bloch-stage');
            const observer = new MutationObserver(() => window.__rotations.push({
                label: sphere.getAttribute('aria-label'), rotation: sphere.getAttribute('data-rotation'),
            }));
            observer.observe(sphere, { attributes: true, attributeFilter: ['aria-label'] });
        });
        const box = await page.locator('.bloch-stage').boundingBox();
        const center = box.x + box.width / 2;
        for (let i = 0; i < 4; i++) {
            await page.mouse.move(center, box.y + 20);
            await page.mouse.down();
            await page.mouse.move(center, box.y + box.height - 20, { steps: 70 });
            await page.mouse.up();
            await page.waitForTimeout(80);
        }
        checks.rotationSamples = await page.evaluate(() => window.__rotations);
        const zs = checks.rotationSamples.map(sample => Number(sample.label.match(/ z (-?[\d.]+)/)[1]));
        const minimum = Math.min(...zs), trough = zs.indexOf(minimum);
        checks.rotation360 = { samples: zs.length, minimumZ: minimum, maximumAfterSouth: Math.max(...zs.slice(trough)) };
        assert.ok(minimum < -0.95 && checks.rotation360.maximumAfterSouth > 0.95, 'Rotation must cross the south pole and return through north');
        checks.rotationSamples.forEach(sample => {
            const q = sample.rotation.split(',').map(Number);
            assert.ok(Math.abs(Math.hypot(...q) - 1) < 0.000001, 'Quaternion drift');
        });
        delete checks.rotationSamples;
        const stopped = await page.locator('.bloch-stage').getAttribute('data-rotation');
        await page.waitForTimeout(420);
        assert.equal(await page.locator('.bloch-stage').getAttribute('data-rotation'), stopped, 'Rotation drifts after release');
        await page.screenshot({ path: path.join(directory, 'rotation.png') });

        await page.getByRole('button', { name: '持续音', exact: true }).click();
        assert.equal(await page.locator('.piano-key.held').count(), 0, 'Enabling hold starts a ghost note');
        checks.holdEnablePeak = await peak();
        assert.ok(checks.holdEnablePeak < 0.001);
        await page.getByRole('button', { name: 'C3', exact: true }).click();
        assert.equal(await page.getByRole('button', { name: 'C3', exact: true }).getAttribute('aria-pressed'), 'true');
        checks.heldNotePeak = await peak();
        assert.ok(checks.heldNotePeak > 0.001, 'Latched note is silent');
        await page.getByRole('button', { name: 'E3', exact: true }).click();
        assert.equal(await page.locator('.piano-key.held').count(), 1, 'Old held note did not release');
        assert.equal(await page.getByRole('button', { name: 'E3', exact: true }).getAttribute('aria-pressed'), 'true');
        await page.getByRole('button', { name: '持续音', exact: true }).click();
        assert.equal(await page.locator('.piano-key.held').count(), 0);
        await page.getByLabel('全部停音', { exact: true }).click();
        await page.waitForTimeout(100);
        checks.holdPanicPeak = await peak();
        assert.ok(checks.holdPanicPeak < 0.001);
        await page.getByRole('button', { name: '持续音', exact: true }).click();
        await page.locator('h1').click();
        await page.keyboard.down('z');
        await page.keyboard.up('z');
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await page.getByLabel('全部停音', { exact: true }).click();
        await page.getByRole('button', { name: '持续音', exact: true }).click();
        await page.evaluate(() => { window.__midi([0x90, 60, 100]); window.__midi([0x80, 60, 0]); });
        await page.waitForFunction(() => document.querySelector('[data-midi-note="60"]').getAttribute('aria-pressed') === 'true');
        checks.midiHoldPeak = await peak();
        assert.ok(checks.midiHoldPeak > 0.001);
        await page.evaluate(() => window.__hotplug(true));
        await page.waitForFunction(() => !!document.querySelector('[aria-label="MIDI 输入"] option[value="qa-other"]'));
        assert.equal(await page.getByLabel('MIDI 输入', { exact: true }).inputValue(), 'qa-midi');
        assert.equal(await page.locator('.piano-key.held').count(), 1, 'Unrelated device connection interrupts the note');
        checks.unrelatedMidiConnectPeak = await peak();
        assert.ok(checks.unrelatedMidiConnectPeak > 0.001);
        await page.evaluate(() => window.__hotplug(false));
        await page.waitForFunction(() => !document.querySelector('[aria-label="MIDI 输入"] option[value="qa-other"]'));
        assert.equal(await page.getByRole('button', { name: '持续音', exact: true }).getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('.piano-key.held').count(), 1, 'Unrelated device disconnection interrupts the note');
        checks.unrelatedMidiDisconnectPeak = await peak();
        assert.ok(checks.unrelatedMidiDisconnectPeak > 0.001);
        await page.evaluate(() => window.__hotplug(false, true));
        await page.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]').value === '');
        assert.equal(await page.locator('.piano-key.held').count(), 0);
        checks.selectedMidiDisconnectPeak = await peak();
        assert.ok(checks.selectedMidiDisconnectPeak < 0.001, 'Disconnected selected device leaves a stuck note');
        await page.evaluate(() => window.__hotplug(true, true));
        await page.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]').value === 'qa-midi');
        await page.evaluate(() => { window.__midi([0x90, 60, 100]); });
        checks.reconnectedMidiPeak = await peak();
        assert.ok(checks.reconnectedMidiPeak > 0.001);
        await page.getByLabel('全部停音', { exact: true }).click();

        await page.getByRole('button', { name: '减法', exact: true }).click();
        assert.equal(await page.getByLabel('深度来源', { exact: true }).count(), 1);
        assert.equal(await page.getByLabel('速率来源', { exact: true }).count(), 1);
        await page.getByRole('button', { name: '颗粒', exact: true }).click();
        assert.equal(await page.getByLabel('大小来源', { exact: true }).count(), 1);
        assert.equal(await page.getByLabel('速率来源', { exact: true }).count(), 1);
        await page.getByRole('button', { name: 'FM', exact: true }).click();
        assert.equal(await page.getByLabel('调制来源', { exact: true }).count(), 1);
        await page.getByRole('button', { name: '映射', exact: true }).click();
        await range('增益范围 A', 0);
        await range('增益范围 B', 0);
        await range('声像范围 A', 0.1);
        await range('声像范围 B', 0.1);
        await page.getByRole('button', { name: '持续音', exact: true }).click();
        await page.getByRole('button', { name: 'C3', exact: true }).click();
        for (const name of ['减法', 'FM']) {
            await page.getByRole('button', { name, exact: true }).click();
            assert.equal(await page.getByLabel('增益范围 A', { exact: true }).inputValue(), '0');
            assert.equal(await page.getByLabel('增益范围 B', { exact: true }).inputValue(), '0');
            assert.equal(await page.getByLabel('声像范围 A', { exact: true }).inputValue(), '0.1');
            assert.equal(await page.locator('.piano-key.held').count(), 1, 'Engine switch loses the held note');
            const value = await peak();
            checks[`muted${name}Peak`] = value;
            assert.ok(value < 0.001, `Switching to ${name} unmutes the held note`);
        }
        await page.getByLabel('保存工程', { exact: true }).click();
        await page.reload();
        await page.locator('.bloch-stage').waitFor();
        await font();
        await page.getByRole('button', { name: '映射', exact: true }).click();
        assert.equal(await page.getByLabel('增益范围 A', { exact: true }).inputValue(), '0', 'Muted gain is lost after reload');
        assert.equal(await page.getByLabel('声像范围 A', { exact: true }).inputValue(), '0.1');
        checks.commonParametersPersisted = true;
        await range('增益范围 A', 0.75);
        await range('增益范围 B', 1);
        await range('声像范围 A', 0.5);
        await range('声像范围 B', 0.5);
        await page.getByRole('button', { name: '量子比特', exact: true }).click();
        await page.getByLabel('复位旋转 q0', { exact: true }).click();
        await range('q0 theta', 120);
        assert.ok((await vector()).z < -0.49);
        await page.getByLabel('测后归零', { exact: true }).uncheck();
        await page.getByLabel('测量过渡秒数').fill('1.6');
        const beforeMeasure = await vector();
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await page.waitForTimeout(480);
        checks.measurementMidpoint = await vector();
        assert.notDeepEqual(checks.measurementMidpoint, beforeMeasure);
        assert.ok(Math.abs(checks.measurementMidpoint.z) < 0.999, 'Measurement jumps straight to its endpoint');
        assert.equal(checks.measurementMidpoint.radius, 1);
        assert.equal(await page.locator('.bloch-stage').getAttribute('aria-disabled'), 'true');
        await page.screenshot({ path: path.join(directory, 'measurement-midpoint.png') });
        await idle();
        const measured = await vector();
        assert.equal(Math.abs(measured.z), 1);
        await page.getByRole('group', { name: /布洛赫向量/ }).focus();
        await page.keyboard.press('ArrowUp');
        assert.ok(Math.abs((await vector()).z) > 0.98, 'First edit jumps back to preparation');
        await page.getByLabel('恢复电路输出', { exact: true }).click();
        await page.getByLabel('复位旋转 q0', { exact: true }).click();
        await range('q0 theta', 180);
        await page.getByLabel('测后归零', { exact: true }).check();
        await page.getByLabel('测量过渡秒数').fill('0.5');
        await page.getByRole('button', { name: '持续音', exact: true }).click();
        await page.getByRole('button', { name: 'C3', exact: true }).click();
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await idle();
        checks.resetVector = await vector();
        assert.equal(checks.resetVector.z, 1, 'Reset must return to |0>, not sphere center');
        assert.equal(await page.getByLabel('测量结果').innerText(), '|1⟩', 'Reset loses the sampled result');
        assert.equal(await page.getByRole('button', { name: '持续音', exact: true }).getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('.piano-key.held').count(), 1, 'Reset released the latched note');
        checks.latchedAfterResetPeak = await peak();
        assert.ok(checks.latchedAfterResetPeak > 0.001, 'Reset silenced the latched note');
        await page.getByLabel('测量过渡秒数').fill('1.4');
        await page.getByRole('button', { name: '映射', exact: true }).click();
        await page.getByRole('button', { name: '演奏模式', exact: true }).click();
        const expandKeyboard = page.getByRole('button', { name: '展开键盘', exact: true });
        const foldKeyboard = page.getByRole('button', { name: '收起键盘', exact: true });
        const piano = page.locator('.piano');
        assert.equal(await expandKeyboard.getAttribute('aria-expanded'), 'false');
        assert.equal(await piano.isVisible(), false);
        assert.equal(await page.getByRole('navigation', { name: '工作台' }).isVisible(), false);
        assert.equal(await page.getByLabel('工程名称').isVisible(), false);
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        assert.ok(await peak() > 0.001, 'Collapsing stopped the latched voice');
        await expandKeyboard.click();
        assert.equal(await piano.isVisible(), true);
        await foldKeyboard.click();
        assert.equal(await piano.isVisible(), false);
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await page.getByLabel('取消测量', { exact: true }).waitFor();
        checks.performMeasurementPeak = await peak();
        assert.ok(checks.performMeasurementPeak > 0.001, 'The held note became silent in performance mode');
        await page.keyboard.press('Escape');
        await page.getByRole('heading', { name: '声音参数映射', exact: true }).waitFor();
        assert.ok(await page.getByLabel('取消测量', { exact: true }).isVisible(), 'Exiting performance interrupted measurement');
        await idle();
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        checks.afterPerformPeak = await peak();
        assert.ok(checks.afterPerformPeak > 0.001, 'The held note became silent after leaving performance mode');
        assert.equal(await piano.isVisible(), true);
        await page.getByRole('button', { name: '演奏模式', exact: true }).click();
        assert.equal(await piano.isVisible(), false);
        await page.getByLabel('全部停音', { exact: true }).click();
        await page.evaluate(() => window.__midi([0x90, 60, 100]));
        checks.foldedMidiPeak = await peak();
        assert.ok(checks.foldedMidiPeak > 0.001, 'MIDI note did not play with the panel folded');
        await page.evaluate(() => window.__midi([0x80, 60, 0]));
        await page.keyboard.down('z');
        checks.foldedComputerKeyPeak = await peak();
        assert.ok(checks.foldedComputerKeyPeak > 0.001, 'Computer keyboard stopped working with the panel folded');
        await page.keyboard.up('z');
        await page.getByLabel('全部停音', { exact: true }).click();
        await page.getByRole('button', { name: '退出演奏', exact: true }).click();
        await page.getByRole('button', { name: '量子比特', exact: true }).click();
        await page.getByLabel('全部停音', { exact: true }).click();

        await page.getByLabel('恢复电路输出', { exact: true }).click();
        await page.getByLabel('测量过渡秒数').fill('2');
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await page.getByLabel('取消测量', { exact: true }).click();
        await idle();
        assert.equal(await page.locator('.bloch-stage').getAttribute('aria-disabled'), 'false');
        const cancelled = await vector();
        await page.waitForTimeout(250);
        assert.deepEqual(await vector(), cancelled, 'Cancelled animation is still writing');
        await page.getByLabel('测量过渡秒数').fill('0.3');
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await page.getByRole('button', { name: '量子电路', exact: true }).click();
        await idle();
        await page.getByRole('button', { name: '量子比特', exact: true }).click();
        assert.equal((await vector()).z, 1, 'Measurement does not finish outside qubit view');
        await page.getByLabel('恢复电路输出', { exact: true }).click();
        await page.getByLabel('测量过渡秒数').fill('2');
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await page.reload();
        await idle();
        const remounted = await vector();
        await page.waitForTimeout(180);
        assert.deepEqual(await vector(), remounted, 'Unmounted measurement callback is still running');

        await page.getByLabel('工程名称').fill('已保存 A');
        await page.getByLabel('保存工程', { exact: true }).click();
        const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('q1synth.project.v1')));
        const imported = { ...saved, name: '导入 B' };
        await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) });
        await page.waitForFunction(() => document.querySelector('[aria-label="工程名称"]').value === '导入 B');
        assert.ok(await page.locator('.save-dot:not(.saved)').count(), 'Imported file is incorrectly marked persisted');
        assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('q1synth.project.v1'))).name, '已保存 A');
        await page.getByLabel('保存工程', { exact: true }).click();
        await page.reload();
        await page.locator('.bloch-stage').waitFor();
        await font();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '导入 B');

        const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const touch = await touchContext.newPage();
        touch.on('pageerror', error => errors.push(`touch: ${error.message}`));
        await touch.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        const touchSphere = touch.locator('.bloch-stage');
        await touchSphere.waitFor();
        const touchBefore = await touchSphere.getAttribute('data-rotation');
        const touchBox = await touchSphere.boundingBox();
        const session = await touchContext.newCDPSession(touch);
        const tx = touchBox.x + touchBox.width / 2, ty = touchBox.y + touchBox.height / 2;
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] });
        for (let i = 1; i <= 20; i++) await session.send('Input.dispatchTouchEvent', {
            type: 'touchMove', touchPoints: [{ x: tx + i * 3, y: ty + i * 2 }],
        });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await touch.waitForFunction(before => document.querySelector('.bloch-stage').getAttribute('data-rotation') !== before, touchBefore);
        checks.touchRotation = await touchSphere.getAttribute('data-rotation');
        await touchContext.close();

        const retry = await browser.newPage({ viewport: { width: 1024, height: 768 } });
        retry.on('pageerror', error => errors.push(`MIDI retry: ${error.message}`));
        await retry.addInitScript(() => {
            const port = {
                id: 'retry-midi', name: 'Retry MIDI', manufacturer: 'Test', version: '1', type: 'input',
                state: 'connected', connection: 'closed', onmidimessage: null, onstatechange: null,
                async open() { this.connection = 'open'; return this; },
                async close() { this.connection = 'closed'; return this; },
            };
            const access = { inputs: new Map([[port.id, port]]), outputs: new Map(), sysexEnabled: false, onstatechange: null };
            window.__midiAllowed = false;
            window.__midiRequests = 0;
            Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => {
                window.__midiRequests++;
                if (!window.__midiAllowed) throw new DOMException('Test permission denied', 'NotAllowedError');
                return access;
            } });
            window.__midi = data => port.onmidimessage?.({ data: new Uint8Array(data), timeStamp: performance.now() });
        });
        await retry.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await retry.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]')?.textContent.includes('未授权'));
        await retry.evaluate(() => { window.__midiAllowed = true; });
        await retry.getByLabel('重新连接 MIDI', { exact: true }).click();
        await retry.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]').value === 'retry-midi');
        assert.equal(await retry.evaluate(() => window.__midiRequests), 2);
        await retry.evaluate(() => window.__midi([0x90, 60, 100]));
        await retry.waitForFunction(() => document.querySelector('[data-midi-note="60"]').getAttribute('aria-pressed') === 'true');
        await retry.evaluate(() => window.__midi([0x80, 60, 0]));
        await retry.waitForFunction(() => document.querySelector('[data-midi-note="60"]').getAttribute('aria-pressed') === 'false');
        checks.midiPermissionRetry = true;
        await retry.close();

        const fallback = await browser.newPage({ viewport: { width: 1024, height: 768 } });
        fallback.on('pageerror', error => errors.push(`WebGL fallback: ${error.message}`));
        await fallback.addInitScript(() => {
            const getContext = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(type, ...args) {
                if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
                return getContext.call(this, type, ...args);
            };
        });
        await fallback.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await fallback.getByText('三维显示不可用', { exact: true }).waitFor();
        await fallback.locator('.bloch-stage').focus();
        await fallback.keyboard.press('ArrowUp');
        await fallback.keyboard.press('ArrowLeft');
        await fallback.getByRole('button', { name: '量子电路', exact: true }).click();
        checks.webglFallback = true;
        await fallback.close();

        for (let i = 0; i < 5; i++) await page.getByLabel('添加量子比特', { exact: true }).click();
        assert.equal(await page.locator('.bloch-overview-item').count(), 6);
        assert.equal(await page.locator('.bloch-stage').count(), 6);
        const q0Stage = page.locator('.bloch-stage').nth(0);
        const q1Stage = page.locator('.bloch-stage').nth(1);
        const q0Before = await q0Stage.getAttribute('data-rotation');
        const q1Before = await q1Stage.getAttribute('data-rotation');
        const q1Box = await q1Stage.boundingBox();
        await page.mouse.move(q1Box.x + q1Box.width / 2, q1Box.y + q1Box.height / 2);
        await page.mouse.down();
        await page.mouse.move(q1Box.x + q1Box.width * 0.62, q1Box.y + q1Box.height * 0.65, { steps: 8 });
        await page.mouse.up();
        await page.waitForFunction(before => document.querySelectorAll('.bloch-stage')[1].getAttribute('data-rotation') !== before, q1Before);
        assert.equal(await q0Stage.getAttribute('data-rotation'), q0Before, 'Dragging q1 must not rotate q0');
        checks.independentSphereDrag = true;
        for (const [width, height] of [[1440, 1000], [1366, 768], [1920, 1080], [390, 844], [320, 844]]) {
            await page.setViewportSize({ width, height });
            const piano = await page.locator('.piano').boundingBox();
            const sphere = await page.locator('.state-view').boundingBox();
            const performance = await page.locator('.performance').boundingBox();
            assert.ok(piano.y + piano.height <= height, 'Keyboard clipped');
            if (width > 800) assert.ok(sphere.y + sphere.height <= performance.y + 1, 'Sphere area overlaps the performance panel');
            else {
                await page.locator('.wb-content').evaluate(element => { element.scrollTop = 0; });
                const shortcut = page.getByLabel('快速选择量子比特 q5', { exact: true });
                await shortcut.click();
                assert.equal(await shortcut.getAttribute('aria-pressed'), 'true');
                checks[`lastSphere${width}`] = await page.evaluate(() => {
                    const content = document.querySelector('.wb-content').getBoundingClientRect();
                    const strip = document.querySelector('.qubit-strip').getBoundingClientRect();
                    const sphere = document.querySelectorAll('.bloch-stage')[5].getBoundingClientRect();
                    const piano = document.querySelector('.piano').getBoundingClientRect();
                    return strip.top >= content.top && sphere.top >= strip.bottom &&
                        sphere.bottom <= content.bottom && piano.bottom <= innerHeight;
                });
                assert.equal(checks[`lastSphere${width}`], true, 'Selecting q5 must keep its sphere, shortcuts and keyboard visible');
            }
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            const pixels = await page.locator('.bloch-stage canvas').evaluateAll(checkBlochRender);
            assert.equal(pixels.length, 6, 'Six mounted spheres are required');
            assert.ok(pixels.every(({ colored }) => colored > 100), 'Each Bloch sphere must render');
            await page.screenshot({ path: path.join(directory, `layout-${width}.png`) });
        }
        for (const [width, height] of [[1440, 1000], [390, 844], [320, 844]]) {
            await page.setViewportSize({ width, height });
            const normalKeys = await page.locator('.piano').boundingBox();
            await page.getByRole('button', { name: '演奏模式', exact: true }).click();
            assert.equal(await piano.isVisible(), false);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            assert.ok(await page.getByLabel('全部停音', { exact: true }).isVisible());
            await page.screenshot({ path: path.join(directory, 'folded-' + width + '.png') });
            await expandKeyboard.click();
            const keys = await piano.boundingBox();
            assert.ok(keys.height > normalKeys.height && keys.y + keys.height <= height, 'Larger performance keys must fit in the viewport');
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            assert.equal(await page.locator('.bloch-stage').count(), 6);
            assert.ok(await page.getByRole('button', { name: '测量 Z', exact: true }).isVisible());
            if (width < 480) {
                await page.waitForFunction(() => {
                    const section = document.querySelector('.wb-content').getBoundingClientRect();
                    const strip = document.querySelector('.qubit-strip').getBoundingClientRect();
                    const sphere = document.querySelector('.bloch-overview-item.selected .bloch-stage').getBoundingClientRect();
                    return sphere.top >= Math.max(section.top, strip.bottom) && sphere.bottom <= section.bottom;
                }, null, { timeout: 3000 });
            }
            await page.screenshot({ path: path.join(directory, 'performance-' + width + '.png') });
            await page.getByRole('button', { name: '退出演奏', exact: true }).click();
            assert.ok(await page.getByRole('navigation', { name: '工作台' }).isVisible());
        }
        checks.midiTransport = 'Simulated raw MIDI messages into real Web Audio; physical device not tested';
        assert.deepEqual(errors, []);
        checks.errors = errors;
        fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify(checks, null, 2));
        console.log(JSON.stringify(checks, null, 2));
    } catch (error) {
        console.error('Page errors:', errors);
        await page.screenshot({ path: path.join(directory, 'failure.png') }).catch(() => {});
        throw error;
    } finally {
        await browser.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
