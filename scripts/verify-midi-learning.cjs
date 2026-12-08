const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const directory = path.resolve(__dirname, '../.deployment/craft-anything/20261103-followup/midi-learning');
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
        const port = id => ({
            id, name: id === 'learn-midi' ? 'Control Surface' : 'Second Input',
            manufacturer: 'Test', version: '1', type: 'input', state: 'connected',
            connection: 'closed', onmidimessage: null, onstatechange: null,
            async open() { this.connection = 'open'; return this; },
            async close() { this.connection = 'closed'; return this; },
        });
        const inputs = [port('learn-midi'), port('other-midi')];
        const access = { inputs: new Map(inputs.map(input => [input.id, input])),
            outputs: new Map(), sysexEnabled: false, onstatechange: null };
        Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access });
        window.__midi = (data, id = 'learn-midi') =>
            access.inputs.get(id).onmidimessage?.({ data: new Uint8Array(data), timeStamp: performance.now() });
    });
    const tab = name => page.locator('.wb-nav').getByRole('button', { name, exact: true }).click();
    const learn = name => page.getByRole('button', { name: `学习 ${name}`, exact: true });
    const row = name => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    const midi = (data, id) => page.evaluate(({ data, id }) => window.__midi(data, id), { data, id });
    const cc = (controller, value, channel = 2, id) => midi([0xB0 + channel - 1, controller, value], id);
    const settleAngles = () => page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const idle = () => page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
    async function peak() {
        return page.evaluate(async () => {
            let peak = 0;
            for (let i = 0; i < 5; i++) {
                await new Promise(resolve => setTimeout(resolve, 60));
                for (const meter of window.__meters) {
                    if (meter.context.state !== 'running') continue;
                    const values = new Float32Array(meter.fftSize);
                    meter.getFloatTimeDomainData(values);
                    for (const value of values) peak = Math.max(peak, Math.abs(value));
                }
            }
            return peak;
        });
    }
    async function vector() {
        const text = await page.locator('.bloch-stage').getAttribute('aria-label');
        const values = [...text.matchAll(/(?: x | y | z | r )(-?[\d.]+)/g)].map(match => Number(match[1]));
        return { x: values[0], y: values[1], z: values[2], radius: values[3] };
    }
    try {
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3191/');
        await page.waitForFunction(() => document.querySelector('[aria-label="MIDI 输入"]').value === 'learn-midi');
        await page.getByLabel('释放振幅包络', { exact: true }).evaluate(element => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, '0');
            element.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await tab('MIDI');
        await learn('q0 θ').click();
        await cc(21, 32);
        assert.match(await row('q0 θ').innerText(), /CC 21/);
        assert.equal(await learn('q0 θ').getAttribute('aria-pressed'), 'false');
        await tab('量子比特');
        assert.equal((await vector()).z, 1, 'Learning applied the captured controller value');
        await cc(21, 127, 1);
        assert.equal((await vector()).z, 1, 'Wrong MIDI channel changed the qubit');
        await cc(21, 127);
        await settleAngles();
        assert.equal((await vector()).z, -1);
        await cc(21, 64);
        await settleAngles();
        checks.theta = await vector();
        assert.ok(Math.hypot(checks.theta.x, checks.theta.y) > 0.99 && Math.abs(checks.theta.z) < 0.02,
            `Polar control missed the equator: ${JSON.stringify(checks.theta)}`);
        await tab('MIDI');
        await learn('q0 φ').click();
        await cc(22, 64);
        await cc(22, 64);
        await tab('量子比特');
        checks.phiCenter = await vector();
        assert.ok(checks.phiCenter.x > 0.99 && Math.abs(checks.phiCenter.y) < 0.01);
        await cc(22, 127);
        await settleAngles();
        checks.phi = await vector();
        assert.ok(checks.phi.x < -0.99 && Math.abs(checks.phi.y) < 0.01);
        await cc(21, 0);
        await cc(22, 32);
        await settleAngles();
        assert.equal((await vector()).z, 1);
        await cc(21, 64);
        await settleAngles();
        checks.azimuthAtPole = await vector();
        assert.ok(checks.azimuthAtPole.y < -0.99 && Math.abs(checks.azimuthAtPole.x) < 0.01);
        const burst = (first, last) => page.evaluate(({ first, last }) => {
            const step = Math.sign(last - first);
            for (let value = first; value !== last; value += step) window.__midi([0xB1, 21, value]);
            window.__midi([0xB1, 21, last]);
        }, { first, last });
        await burst(65, 105);
        await settleAngles();
        checks.angleBurstForward = await vector();
        assert.ok(Math.abs(checks.angleBurstForward.z - Math.cos(105 * Math.PI / 127)) < 0.002);
        await burst(104, 64);
        await settleAngles();
        checks.angleBurstReverse = await vector();
        assert.ok(Math.abs(checks.angleBurstReverse.z - Math.cos(64 * Math.PI / 127)) < 0.002);
        await tab('MIDI');
        checks.learningPeak = await peak();
        assert.ok(checks.learningPeak < 0.001, 'Learning unexpectedly started a voice');

        await learn('总音量').click();
        await cc(7, 127);
        await midi([0x91, 60, 100]);
        checks.notePeak = await peak();
        assert.ok(checks.notePeak > 0.001);
        await cc(7, 0);
        await page.waitForTimeout(180);
        checks.mutedPeak = await peak();
        assert.ok(checks.mutedPeak < 0.001);
        await cc(7, 64);
        checks.restoredPeak = await peak();
        assert.ok(checks.restoredPeak > 0.001);
        await cc(64, 127);
        await midi([0x81, 60, 0]);
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await learn('测量 Z').click();
        await cc(64, 127);
        assert.equal(await learn('测量 Z').getAttribute('aria-pressed'), 'true');
        await page.getByText('CC64 已用于延音', { exact: true }).waitFor();
        await cc(80, 0);
        assert.equal(await page.locator('.piano-key.held').count(), 1, 'Learning released the sustained note');
        await cc(64, 0);
        assert.equal(await page.locator('.piano-key.held').count(), 0);

        await page.getByLabel('测量过渡秒数').fill('1');
        await page.getByLabel('测后归零', { exact: true }).uncheck();
        await page.evaluate(() => {
            window.__shots = 0;
            let previous = false;
            new MutationObserver(() => {
                const active = !!document.querySelector('[aria-label="取消测量"]');
                if (active && !previous) window.__shots++;
                previous = active;
            }).observe(document.body, { subtree: true, childList: true, attributes: true });
        });
        await cc(80, 127);
        await page.getByLabel('取消测量', { exact: true }).waitFor();
        checks.measurementPeak = await peak();
        assert.ok(checks.measurementPeak > 0.001);
        await cc(80, 120);
        await cc(80, 127);
        await idle();
        await cc(80, 127);
        await page.waitForTimeout(150);
        assert.equal(await page.evaluate(() => window.__shots), 1, 'Held pedal retriggered measurement');
        await cc(80, 0);
        await cc(80, 127);
        await page.getByLabel('取消测量', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.__shots), 2);
        await cc(123, 0);
        await page.waitForTimeout(150);
        checks.panicPeak = await peak();
        assert.ok(checks.panicPeak < 0.001, 'MIDI panic did not silence the measurement');
        await page.getByLabel('取消测量', { exact: true }).click();
        await cc(80, 127);
        await page.waitForTimeout(150);
        assert.equal(await page.evaluate(() => window.__shots), 2, 'Panic lost the pedal edge state');

        await page.getByLabel('工程名称').fill('MIDI 演奏工程');
        await page.getByLabel('保存工程', { exact: true }).click();
        const saved = await page.evaluate(() => localStorage.getItem('q1synth.project.v1'));
        const project = JSON.parse(saved);
        assert.equal(project.midiMappings.length, 4);
        assert.ok(project.midiMappings.every(mapping => mapping.channel === 2 && mapping.controller !== 64));
        assert.ok(!JSON.stringify(project).includes('learn-midi'));
        checks.savedMappings = project.midiMappings;
        await page.reload();
        await page.locator('.bloch-stage').waitFor();
        await tab('MIDI');
        assert.match(await row('q0 θ').innerText(), /CC 21/);
        assert.match(await row('测量 Z').innerText(), /CC 80/);
        checks.savedReload = true;

        const malformed = JSON.parse(saved);
        malformed.midiMappings[0].controller = 64;
        await page.locator('input[type="file"]').setInputFiles({
            name: 'invalid-midi.q1synth.json', mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(malformed)),
        });
        await page.getByText('MIDI映射无效', { exact: true }).waitFor();
        assert.match(await row('q0 θ').innerText(), /CC 21/);
        checks.invalidImportPreservedProject = true;
        await learn('q0 θ').click();
        await page.getByLabel('MIDI 输入', { exact: true }).selectOption('other-midi');
        assert.equal(await learn('q0 θ').getAttribute('aria-pressed'), 'false');
        await cc(99, 127, 2);
        assert.match(await row('q0 θ').innerText(), /CC 21/);
        checks.inputChangeCancelledLearning = true;

        await learn('q0 φ').click();
        await cc(21, 64, 2, 'other-midi');
        assert.match(await row('q0 φ').innerText(), /CC 21/);
        assert.match(await row('q0 θ').innerText(), /CC 21/);
        await cc(21, 78, 2, 'other-midi');
        await cc(99, 51, 2, 'other-midi');
        assert.equal(await row('q0 θ').locator('output').textContent(), '78');
        assert.equal(await row('q0 φ').locator('output').textContent(), '78');
        assert.equal(await page.getByText('此 CC 未映射').count(), 1);
        await tab('量子比特');
        checks.sharedControl = await vector();
        assert.ok(Math.abs(checks.sharedControl.z - Math.cos(78 * Math.PI / 127)) < 0.002 && checks.sharedControl.y > 0.5);
        await tab('MIDI');
        await page.getByLabel('保存工程', { exact: true }).click();
        const sharedProject = await page.evaluate(() => JSON.parse(localStorage.getItem('q1synth.project.v1')));
        assert.equal(sharedProject.midiMappings.filter(mapping => mapping.channel === 2 && mapping.controller === 21).length, 2);
        await page.screenshot({ path: path.join(directory, 'midi-desktop.png') });
        for (const width of [1366, 390, 320]) {
            await page.setViewportSize({ width, height: width > 800 ? 768 : 844 });
            const layout = await page.evaluate(() => ({
                overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                rowsFit: [...document.querySelectorAll('.midi-mapping-row')].every(row => {
                    const bounds = row.getBoundingClientRect();
                    return [...row.children].every(child => child.getBoundingClientRect().right <= bounds.right + 1);
                }),
                keyboard: document.querySelector('.piano').getBoundingClientRect().height,
            }));
            assert.equal(layout.overflow, false, `Horizontal page overflow at ${width}`);
            assert.equal(layout.rowsFit, true, `Mapping cells overflow at ${width}`);
            assert.ok(layout.keyboard > 0, `Keyboard missing at ${width}`);
            checks[`layout${width}`] = layout;
            await page.screenshot({ path: path.join(directory, `midi-${width}.png`) });
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.getByLabel('添加量子比特', { exact: true }).click();
        await page.locator('.qubit-strip button').filter({ hasText: /^q1/ }).click();
        await learn('q1 θ').click();
        await cc(23, 127, 3, 'other-midi');
        await tab('量子比特');
        await page.getByLabel('删除量子比特', { exact: true }).click();
        await tab('MIDI');
        assert.equal(await page.getByRole('rowheader', { name: 'q1 θ', exact: true }).count(), 0);
        await page.getByLabel('保存工程', { exact: true }).click();
        const afterDeletion = await page.evaluate(() => JSON.parse(localStorage.getItem('q1synth.project.v1')));
        assert.equal(afterDeletion.program.qubits.length, 1);
        assert.ok(afterDeletion.midiMappings.every(mapping => !mapping.qubit || mapping.qubit === 'q0'));
        checks.deletedQubitSaved = true;

        const older = JSON.parse(saved);
        delete older.midiMappings;
        await page.evaluate(project => localStorage.setItem('q1synth.project.v1', JSON.stringify(project)), older);
        await page.reload();
        await page.locator('.bloch-stage').waitFor();
        await tab('MIDI');
        const assignedControllers = page.locator('.midi-mapping-row code');
        assert.deepEqual(await assignedControllers.allTextContents(), Array(14).fill('—'));
        checks.legacyProject = true;
        const reference = page.getByRole('button', { name: '补入参考 CC（通道 1）', exact: true });
        await reference.click();
        assert.equal(await reference.isDisabled(), true);
        for (const [controller, label] of ['总音量', '振幅起音', '振幅衰减', '振幅维持', '振幅释放',
            '调制起音', '调制衰减', '调制维持', '调制释放', '测量 Z', '持续音开关', 'q0 θ', 'q0 φ', 'q0 λ'].entries()) {
            assert.equal(await row(label).locator('code').textContent(), 'CC ' + controller);
        }
        await cc(13, 39, 1);
        assert.equal(await row('q0 λ').locator('output').textContent(), '39');
        checks.referenceControllers = 14;

        await tab('量子比特');
        await page.getByLabel('添加量子比特', { exact: true }).click();
        await page.getByRole('button', { name: '演奏模式', exact: true }).click();
        await page.getByRole('button', { name: '展开键盘', exact: true }).click();
        const quick = page.getByRole('button', { name: 'MIDI 学习', exact: true });
        const quickPanel = page.getByRole('region', { name: '演奏 MIDI 学习' });
        await quick.click();
        await quickPanel.waitFor();
        await learn('q0 θ').click();
        await page.getByRole('button', { name: '快速选择量子比特 q1', exact: true }).click();
        assert.equal(await learn('q0 θ').count(), 0);
        await cc(20, 127);
        assert.equal(await row('q1 θ').locator('code').textContent(), '—');
        await learn('q1 θ').click();
        await cc(23, 32, 3);
        await cc(23, 127, 3);
        await settleAngles();
        assert.equal(await row('q1 θ').locator('code').textContent(), 'CC 23');
        assert.equal(await row('q1 θ').locator('output').textContent(), '127');
        assert.match(await page.locator('.bloch-stage').nth(1).getAttribute('aria-label'), / z -1\.000/);
        await page.setViewportSize({ width: 320, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const keyboard = await page.locator('.piano').boundingBox();
        assert.ok(keyboard.y + keyboard.height <= 844);
        await page.keyboard.press('Escape');
        assert.equal(await quick.getAttribute('aria-expanded'), 'false');
        assert.equal(await page.getByRole('button', { name: '退出演奏', exact: true }).isVisible(), true);
        assert.equal(await quickPanel.isVisible(), false);
        checks.quickPerformanceLearning = true;

        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.getByRole('button', { name: '退出演奏', exact: true }).click();
        await tab('MIDI');
        await learn('q0 θ').click();
        await cc(15, 52, 1);
        await page.getByRole('button', { name: '预设', exact: true }).click();
        await page.getByRole('button', { name: '载入冷雾颗粒', exact: true }).click();
        assert.equal(await page.getByLabel('工程名称').inputValue(), '冷雾颗粒');
        assert.equal(await row('q0 θ').locator('code').textContent(), 'CC 15');
        await cc(15, 92, 1);
        await settleAngles();
        assert.equal(await row('q0 θ').locator('output').textContent(), '92');
        await tab('量子比特');
        const stage = page.locator('.bloch-stage').first();
        const beforePresetMotion = await stage.getAttribute('data-rotation');
        await cc(15, 38, 1);
        await settleAngles();
        assert.notEqual(await stage.getAttribute('data-rotation'), beforePresetMotion);
        checks.factoryPresetKeepsLearnedMidi = true;
        assert.deepEqual(errors, []);
        checks.errors = errors;
        checks.midiTransport = 'Simulated MIDIAccess raw bytes into WebMidi and actual Web Audio; physical hardware not tested';
        fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify(checks, null, 2));
        console.log(JSON.stringify(checks, null, 2));
    } catch (error) {
        fs.writeFileSync(path.join(directory, 'failure.json'), JSON.stringify({
            error: error.message, checks, errors,
        }, null, 2));
        await page.screenshot({ path: path.join(directory, 'failure.png') }).catch(() => {});
        throw error;
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
