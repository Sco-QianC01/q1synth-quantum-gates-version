const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const directory = path.resolve(__dirname, '../.deployment/new-engines');
    fs.mkdirSync(directory, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.argv[3], headless: true, args: ['--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.route('https://tonejs.github.io/**', route => route.abort());
    await page.addInitScript(() => {
        const connect = AudioNode.prototype.connect;
        window.__meters = [];
        AudioNode.prototype.connect = function (destination, ...args) {
            if (!(destination instanceof AudioDestinationNode)) return connect.call(this, destination, ...args);
            const meter = this.context.createAnalyser();
            meter.fftSize = 4096;
            connect.call(this, meter);
            connect.call(meter, destination, ...args);
            window.__meters.push(meter);
            return destination;
        };
        const scheduledValues = new WeakMap();
        const setValueAtTime = AudioParam.prototype.setValueAtTime;
        AudioParam.prototype.setValueAtTime = function (value, time) {
            scheduledValues.set(this, value);
            return setValueAtTime.call(this, value, time);
        };
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (time, offset, ...rest) {
            if (window.__grains && this.loop && this.buffer?.duration > 1) {
                window.__grains.push({
                    time, offset, loop: this.loopEnd - this.loopStart,
                    pitch: scheduledValues.get(this.playbackRate) ?? this.playbackRate.value,
                });
            }
            return start.call(this, time, offset, ...rest);
        };
    });
    const readPeak = () => page.evaluate(async () => {
        let peak = 0;
        for (let frame = 0; frame < 5; frame++) {
            await new Promise(resolve => setTimeout(resolve, 45));
            for (const meter of window.__meters.filter(node => node.context.state === 'running')) {
                const samples = new Float32Array(meter.fftSize);
                meter.getFloatTimeDomainData(samples);
                for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
            }
        }
        return peak;
    });
    const secondHarmonic = () => page.evaluate(() => {
        const meter = window.__meters.find(node => node.context.state === 'running');
        const db = new Float32Array(meter.frequencyBinCount);
        meter.getFloatFrequencyData(db);
        const dbAt = frequency => {
            const bin = Math.round(frequency * meter.fftSize / meter.context.sampleRate);
            return Math.max(...db.slice(bin - 2, bin + 3));
        };
        return dbAt(2 * 261.626) - dbAt(261.626);
    });
    const spectralCentroid = () => page.evaluate(async () => {
        const meter = window.__meters.find(node => node.context.state === 'running');
        const db = new Float32Array(meter.frequencyBinCount);
        let weighted = 0;
        let energy = 0;
        for (let frame = 0; frame < 8; frame++) {
            await new Promise(resolve => setTimeout(resolve, 40));
            meter.getFloatFrequencyData(db);
            for (let bin = 1; bin < db.length; bin++) {
                const frequency = bin * meter.context.sampleRate / meter.fftSize;
                if (frequency < 50 || frequency > 8000) continue;
                const power = 10 ** (db[bin] / 10);
                weighted += frequency * power;
                energy += power;
            }
        }
        return weighted / energy;
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const field = name => page.getByLabel(name, { exact: true });
    const setRange = (name, value) => field(name).evaluate((input, value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    const pianoOn = async () => { await page.locator('h1').click(); await page.keyboard.down('q'); };
    const pianoOff = () => page.keyboard.up('q');
    const dragSphere = async (index, horizontal = 0.34, vertical = 0.23) => {
        const stage = page.locator('.bloch-stage').nth(index);
        await stage.scrollIntoViewIfNeeded();
        const before = await stage.getAttribute('data-rotation');
        const box = await stage.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * (0.5 + horizontal), box.y + box.height * (0.5 + vertical), { steps: 10 });
        await page.mouse.up();
        await page.waitForFunction(({ index, before }) =>
            document.querySelectorAll('.bloch-stage')[index].getAttribute('data-rotation') !== before, { index, before });
    };
    const openPreset = async name => {
        await button('预设').click();
        await field('载入' + name).click();
        await button('声音').click();
    };
    const writeSlot = async (slot, name) => {
        await field('工程名称').fill(name);
        await button('预设').click();
        await page.getByLabel('自订槽位').selectOption(slot);
        await button('存入当前').click();
    };
    const readSlot = async slot => {
        await page.reload();
        await button('预设').click();
        await page.getByLabel('自订槽位').selectOption(slot);
        await button('载入槽位').click();
        await button('声音').click();
    };

    try {
        const checks = {};
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await openPreset('磁带切片');
        const picker = field('采样');
        const mode = field('采样触发方式');
        const wave = page.getByRole('img', { name: '采样波形' });
        await wave.waitFor();
        assert.equal(await picker.locator('option:checked').innerText(), 'IBM_Refrigerators.wav');
        await page.screenshot({ path: path.join(directory, 'sampler.png') });
        await setRange('播放起点', '0.04');
        await setRange('播放终点', '0.10');
        await setRange('混响范围 A', '0');
        await button('启用音频').click();
        await pianoOn();
        checks.singleShot = await readPeak();
        assert.ok(checks.singleShot > 0.005, 'Sampler did not play the actual WAV');
        await page.waitForTimeout(900);
        checks.singleShotEnd = await readPeak();
        assert.ok(checks.singleShotEnd < 0.001, 'One-shot sampler kept playing');
        await pianoOff();
        await mode.selectOption('1');
        await pianoOn();
        await page.keyboard.down('w');
        await page.waitForTimeout(900);
        assert.equal(await page.locator('.piano-key.held').count(), 2);
        checks.loop = await readPeak();
        assert.ok(checks.loop > 0.005, 'Looping sampler is silent');
        await page.keyboard.up('w');
        await pianoOff();
        await button('全部停音').click();
        await page.waitForTimeout(130);
        checks.panic = await readPeak();
        assert.ok(checks.panic < 0.001, 'Sampler kept playing after panic');
        await button('测量 Z').click();
        checks.measurement = await readPeak();
        assert.ok(checks.measurement > 0.003, 'Sampler measurement did not voice');
        await field('取消测量').click();
        await writeSlot('2', '采样循环验收');
        await readSlot('2');
        await wave.waitFor();
        assert.equal(await field('工程名称').inputValue(), '采样循环验收');
        assert.equal(await mode.inputValue(), '1');
        assert.equal(await field('循环起点').inputValue(), '0.04');
        assert.equal(await field('循环终点').inputValue(), '0.1');
        assert.equal(await picker.locator('option:checked').innerText(), 'IBM_Refrigerators.wav');
        await pianoOn();
        checks.samplerReopened = await readPeak();
        assert.ok(checks.samplerReopened > 0.005, 'Saved sampler could not play');
        await pianoOff();
        await button('全部停音').click();

        await openPreset('绒面弦波');
        const trace = page.getByRole('img', { name: '波表周期' });
        await trace.waitFor();
        await page.screenshot({ path: path.join(directory, 'wavetable.png') });
        const table = field('波表选择');
        const scan = field('波表扫描位置');
        const scanRoute = field('波表位置来源');
        await scanRoute.selectOption('');
        await table.selectOption('0');
        await setRange('波表扫描位置', '0');
        await setRange('截止频率范围 A', '1');
        await setRange('混响范围 A', '0');
        await pianoOn();
        await page.waitForTimeout(420);
        checks.wavetablePeak = await readPeak();
        assert.ok(checks.wavetablePeak > 0.01, 'Wavetable did not render audio');
        checks.sineSecondHarmonicDb = await secondHarmonic();
        await setRange('波表扫描位置', '0.67');
        await page.waitForTimeout(350);
        checks.sawSecondHarmonicDb = await secondHarmonic();
        assert.ok(checks.sineSecondHarmonicDb < -25, 'Sine frame already has a second harmonic');
        assert.ok(checks.sawSecondHarmonicDb - checks.sineSecondHarmonicDb > 14 &&
            checks.sawSecondHarmonicDb > -18, 'Wavetable scan did not modify the live spectrum');
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await page.keyboard.down('w');
        assert.equal(await page.locator('.piano-key.held').count(), 2);
        await page.keyboard.up('w');
        await pianoOff();
        await button('全部停音').click();
        await table.selectOption('1');
        await scanRoute.selectOption('q0:z');
        assert.equal(await scan.isDisabled(), true);
        assert.equal(await scan.inputValue(), '0.55');
        await writeSlot('3', '波表映射验收');
        await readSlot('3');
        assert.equal(await field('工程名称').inputValue(), '波表映射验收');
        assert.equal(await table.inputValue(), '1');
        assert.equal(await scanRoute.inputValue(), 'q0:z');
        assert.equal(await scan.inputValue(), '0.55');
        await pianoOn();
        await page.waitForTimeout(220);
        checks.wavetableReopened = await readPeak();
        assert.ok(checks.wavetableReopened > 0.005, 'Saved wavetable could not play');
        await pianoOff();
        await button('全部停音').click();

        checks.presets = [];
        for (const [name, engine] of [
            ['玻璃钟', '采样器'], ['柔弦循环', '采样器'],
            ['钟影泛音', '波表'], ['慢雾垫', '波表'], ['脉冲低音', '波表'],
            ['a demo', 'FM'], ['ct drone pads', '波表'], ['CT glass synth', 'FM'], ['ct resonant combs', '采样器'],
        ]) {
            await openPreset(name);
            assert.equal(await button(engine).getAttribute('aria-pressed'), 'true');
            if (engine === '采样器') await wave.waitFor();
            await pianoOn();
            if (name === '慢雾垫' || name === 'ct drone pads') await page.waitForTimeout(390);
            const played = await readPeak();
            assert.ok(played > 0.003 && played < 0.99, name + ' did not play within headroom: ' + played);
            await pianoOff();
            await button('全部停音').click();
            await button('测量 Z').click();
            if (name === '慢雾垫' || name === 'ct drone pads') await page.waitForTimeout(330);
            const measurement = await readPeak();
            assert.ok(measurement > 0.003, name + ' did not voice measurement: ' + measurement);
            await field('取消测量').click();
            await button('全部停音').click();
            checks.presets.push({ name, played, measurement });
        }
        checks.granular = [];
        for (const [name, sample, params] of [
            ['冷雾颗粒', 'IBM_Refrigerators.wav', ['bend', 'reverb', 'amp']],
            ['细雾颗粒', 'IBM_Refrigerators.wav', ['locut', 'reverb', 'amp']],
            ['深湾冷雾', 'IBM_Refrigerators.wav', ['hicut', 'amp']],
            ['弦雾漂移', 'Soft_String.wav', ['hicut', 'amp']],
            ['碎冰回声', 'IBM_Refrigerators.wav', ['locut', 'reverb', 'amp']],
        ]) {
            await openPreset(name);
            await wave.waitFor();
            assert.equal(await button('颗粒').getAttribute('aria-pressed'), 'true');
            assert.equal(await picker.locator('option:checked').innerText(), sample);
            await button('持续音').click();
            await pianoOn();
            await pianoOff();
            await page.waitForTimeout(700);
            assert.equal(await page.locator('.piano-key.held').count(), 1);
            const peak = await readPeak();
            assert.ok(peak > 0.003 && peak < 0.96, name + ' held-note level is outside headroom: ' + peak);
            const centroid = await spectralCentroid();
            assert.ok(Number.isFinite(centroid) && centroid > 50, name + ' has no measurable spectrum');
            await button('映射').click();
            const output = param => page.locator(`[data-patch-param="${param}"] .route-name output`);
            const drag = [];
            for (const [index, param] of params.entries()) {
                const row = page.locator(`[data-patch-param="${param}"]`);
                const component = param === 'bend' ? 'gestureX' : 'gesture';
                assert.equal(await row.locator('select').inputValue(), `q${index}:${component}`);
                const before = await Promise.all(params.map(item => output(item).textContent()));
                await dragSphere(index);
                const after = await Promise.all(params.map(item => output(item).textContent()));
                assert.notEqual(after[index], before[index], `${name} q${index} did not change ${param}`);
                assert.deepEqual(after.filter((_, i) => i !== index), before.filter((_, i) => i !== index));
                drag.push({ param, before: Number(before[index]), after: Number(after[index]) });
            }
            assert.equal(await page.locator('.piano-key.held').count(), 1);
            await button('全部停音').click();
            await page.waitForTimeout(120);
            assert.ok(await readPeak() < 0.001, name + ' kept sounding after all notes off');
            await button('测量 Z').click();
            await page.waitForTimeout(620);
            const measurement = await readPeak();
            assert.ok(measurement > 0.003, name + ' did not voice measurement: ' + measurement);
            await field('取消测量').click();
            await button('全部停音').click();
            checks.granular.push({ name, sample, peak, centroid, measurement, drag });
        }
        assert.ok(checks.granular[2].centroid < checks.granular[1].centroid,
            'The deep and fine granular spectra are out of order: ' +
            checks.granular.map(({ name, centroid }) => name + ' ' + Math.round(centroid) + ' Hz').join(', '));
        // Use a fresh audio graph to exclude the previous presets' tails from the silence measurement.
        await page.reload();
        await openPreset('冷雾颗粒');
        await wave.waitFor();
        await field('混响来源').selectOption('');
        await setRange('混响范围 A', '0');
        await setRange('增益范围 A', '0');
        await setRange('增益范围 B', '1');
        await button('启用音频').click();
        await button('量子比特').click();
        await button('持续音').click();
        await pianoOn();
        await pianoOff();
        const q2 = page.locator('.bloch-stage').nth(2);
        const stateBefore = await q2.getAttribute('aria-label');
        const silent = await readPeak();
        await dragSphere(2);
        const sounding = await readPeak();
        assert.equal(await q2.getAttribute('aria-label'), stateBefore, 'Gesture changed the maximally mixed local Bloch vector');
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await button('复位旋转 q2').click();
        await page.waitForTimeout(150);
        const reset = await readPeak();
        assert.ok(silent < 0.001 && sounding > 0.005 && reset < 0.001,
            `Dragging the mixed-state sphere should control held audio: ${silent} → ${sounding} → ${reset}`);
        checks.granularDragAudio = { silent, sounding, reset };
        await button('全部停音').click();

        await openPreset('冷雾颗粒');
        await wave.waitFor();
        await button('量子比特').click();
        await button('持续音').click();
        await pianoOn();
        await pianoOff();
        const grainStats = async () => {
            // Only collect newly scheduled grains after the previous parameter ramp settles.
            await page.waitForTimeout(300);
            const grains = await page.evaluate(async () => {
                window.__grains = [];
                await new Promise(resolve => setTimeout(resolve, 1050));
                const result = window.__grains;
                window.__grains = null;
                return result;
            });
            assert.ok(grains.length >= 4, 'The held note did not schedule enough actual audio grains');
            const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
            const step = median(grains.slice(1).map((grain, i) => grain.offset - grains[i].offset));
            const cadence = median(grains.slice(1).map((grain, i) => grain.time - grains[i].time));
            return { pitch: median(grains.map(grain => grain.pitch)), step, cadence, scan: step / cadence };
        };
        const readMotion = () => page.locator('.route-table.compact').evaluate(table =>
            Object.fromEntries(['滑音（半音）', '大小', '速率'].map(label => {
                const row = [...table.querySelectorAll('.route-row')].find(row =>
                    row.querySelector('.route-name span')?.textContent === label);
                return [label, Number(row.querySelector('.route-name output').textContent)];
            })));
        const baseline = { values: await readMotion(), audio: await grainStats() };
        assert.ok(baseline.audio.step > 0 && baseline.audio.cadence > 0);
        checks.granularDirections = { baseline };
        const stateBeforeDirection = await page.locator('.bloch-stage').first().getAttribute('aria-label');
        for (const [name, x, y, pitchSign] of [['left', -0.21, 0, -1], ['right', 0.21, 0, 1], ['up', 0, -0.24, 0], ['down', 0, 0.24, 0]]) {
            await button('复位旋转 q0').click();
            if (name === 'up') {
                await page.evaluate(() => { window.__grains = []; });
                await page.waitForTimeout(480);
            }
            await dragSphere(0, x, y);
            assert.equal(await page.locator('.piano-key.held').count(), 1);
            assert.equal(await page.locator('.bloch-stage').first().getAttribute('aria-label'), stateBeforeDirection);
            const values = await readMotion();
            if (name === 'up') {
                await page.waitForTimeout(350);
                const grains = await page.evaluate(() => { const grains = window.__grains; window.__grains = null; return grains; });
                assert.ok(grains.length > 5);
                const jumps = grains.slice(1).map(({ time, offset, loop }, i) => {
                    const previous = grains[i];
                    const error = offset - previous.offset - baseline.audio.scan * (time - previous.time);
                    return Math.abs(error - Math.round(error / loop) * loop);
                });
                checks.granularScanError = Math.max(...jumps);
                assert.ok(checks.granularScanError < 0.035,
                    'Changing grain size jumped the sample cursor: ' + checks.granularScanError + ' seconds');
            }
            const audio = await grainStats();
            const peak = await readPeak();
            assert.ok(peak > 0.005 && peak < 0.96, name + ' held audio peak ' + peak);
            if (pitchSign) {
                assert.ok(values['滑音（半音）'] * pitchSign > 2 && Math.log2(audio.pitch / baseline.audio.pitch) * pitchSign > 2 / 12,
                    name + ' pitch does not match the drag: ' + JSON.stringify({ values, audio, baseline }));
                assert.equal(values['大小'], baseline.values['大小']);
                assert.equal(values['速率'], baseline.values['速率']);
            } else {
                assert.equal(values['滑音（半音）'], 0);
                assert.ok(Math.abs(audio.pitch - baseline.audio.pitch) < 0.001);
                if (name === 'up') {
                    assert.ok(values['大小'] < baseline.values['大小'] * 0.8 && audio.step < baseline.audio.step * 0.8);
                    assert.equal(values['速率'], baseline.values['速率']);
                } else {
                    assert.ok(values['速率'] > baseline.values['速率'] * 1.3 && audio.scan > baseline.audio.scan * 1.3);
                    assert.equal(values['大小'], baseline.values['大小']);
                    assert.ok(Math.abs(audio.step - baseline.audio.step) < 0.01);
                }
            }
            checks.granularDirections[name] = { values, audio, peak };
        }
        await button('全部停音').click();
        await writeSlot('5', '方向拖动验收');
        await readSlot('5');
        assert.equal(await field('滑音（半音）来源').inputValue(), 'q0:gestureX');
        assert.equal(await field('大小来源').inputValue(), 'q0:gestureUp');
        assert.equal(await field('速率来源').inputValue(), 'q0:gestureDown');

        await openPreset('冷雾颗粒');
        await wave.waitFor();
        await button('演奏模式').click();
        await button('展开键盘').click();
        const livePatch = page.getByRole('region', { name: '演奏接线' });
        await livePatch.waitFor();
        assert.equal(await page.getByRole('navigation', { name: '工作台' }).isVisible(), false);
        const fullControls = livePatch.getByRole('button', { name: '完整控制', exact: true });
        const ports = page.locator('[data-cable-wire]');
        const readouts = page.locator('.state-view .vector-values');
        const compactPortCount = await ports.count();
        assert.ok(compactPortCount > 0 && compactPortCount < 27);
        assert.equal(await page.locator('[data-cable-wire][data-connected="false"]').count(), 0);
        assert.equal(await readouts.count(), 0);
        assert.equal(await livePatch.getByRole('button', { name: '断开线缆', exact: true }).evaluate(button =>
            getComputedStyle(button).opacity), '0');
        await button('持续音').click();
        await pianoOn();
        await pianoOff();
        await page.evaluate(() => { window.__grains = []; });
        const wire = param => page.locator(`path[data-cable-param="${param}"]`);
        const outputPort = name => page.getByRole('button', { name, exact: true });
        const wirePoint = locator => locator.evaluate(element => {
            const matrix = element.getScreenCTM();
            const length = element.getTotalLength();
            for (const portion of [0.36, 0.48, 0.62, 0.75, 0.83, 0.92, 0.96, 0.24, 0.14]) {
                const point = element.getPointAtLength(portion * length).matrixTransform(matrix);
                if (document.elementFromPoint(point.x, point.y) === element) return { x: point.x, y: point.y };
            }
            throw new Error('No visible hit area for ' + element.dataset.cableParam);
        });
        const originalCables = await Promise.all(['bend', 'reverb', 'amp'].map(param => wire(param).evaluate(element => {
            const board = element.closest('.qubits-view');
            const port = [...board.querySelectorAll('[data-cable-wire]')].find(port =>
                port.dataset.outputQubit === element.dataset.cableQubit && port.dataset.component === element.dataset.cableComponent);
            const jack = board.querySelector('[data-cable-input="' + element.dataset.cableParam + '"]');
            const matrix = element.getScreenCTM();
            const start = element.getPointAtLength(0).matrixTransform(matrix);
            const end = element.getPointAtLength(element.getTotalLength()).matrixTransform(matrix);
            const gap = (point, { x, y, width, height }) => Math.hypot(point.x - x - width / 2, point.y - y - height / 2);
            return { color: getComputedStyle(element).color, source: element.dataset.cableQubit,
                visibility: getComputedStyle(element).visibility,
                error: Math.max(gap(start, port.getBoundingClientRect()), gap(end, jack.getBoundingClientRect())) };
        })));
        assert.deepEqual(originalCables.map(item => item.source), ['q0', 'q1', 'q2']);
        assert.equal(new Set(originalCables.map(item => item.color)).size, 3);
        assert.ok(originalCables.every(item => item.visibility === 'visible' && item.error < 1), JSON.stringify(originalCables));
        const laneSpacing = await page.locator('.performance-cable-hit:visible').evaluateAll(paths => {
            const lanes = paths.map(path => {
                const lane = path.getAttribute('d').match(/H [^ ]+ Q ([^ ]+) ([^\s]+)/);
                const jack = path.closest('.qubits-view').querySelector('[data-cable-input="' + path.dataset.cableParam + '"]');
                return { x: Number(lane[1]), y: Number(lane[2]), target: jack.getBoundingClientRect().top };
            }).sort((a, b) => a.target - b.target);
            return lanes.slice(1).map((lane, i) => ({ horizontal: lane.y - lanes[i].y, vertical: lane.x - lanes[i].x }));
        });
        assert.ok(laneSpacing.length >= 5 && laneSpacing.every(space => space.horizontal >= 3 && space.vertical >= 3),
            'Parallel cable lanes overlap: ' + JSON.stringify(laneSpacing));
        const selectedPoint = await wirePoint(wire('amp'));
        await page.mouse.click(selectedPoint.x, selectedPoint.y);
        assert.equal(await outputPort('从 q2 拖动 连接').getAttribute('data-cable-active'), 'true');
        assert.equal(await livePatch.getByRole('button', { name: '接入增益', exact: true }).getAttribute('data-cable-active'), 'true');
        assert.equal(await wire('bend').locator('..').getAttribute('data-dimmed'), 'true');
        await page.keyboard.press('Escape');
        assert.equal(await wire('bend').locator('..').getAttribute('data-dimmed'), null);
        const heldSound = async () => {
            await page.waitForTimeout(150);
            const peak = await readPeak();
            const pitch = await page.evaluate(() => window.__grains.at(-1)?.pitch);
            assert.ok(peak > 0.005 && Number.isFinite(pitch), 'Live patching interrupted the held voice');
            assert.equal(await page.locator('.piano-key.held').count(), 1);
            return { peak, pitch };
        };
        const live = { initial: await heldSound(), originalCables, laneSpacing };

        const horizontalDrag = async (positions, interval = 0) => {
            await button('复位旋转 q0').click();
            const sphere = page.locator('.bloch-stage').first();
            await sphere.scrollIntoViewIfNeeded();
            const box = await sphere.boundingBox();
            const size = Math.min(box.width, box.height);
            const x = box.x + box.width / 2, y = box.y + box.height / 2;
            let pose = await sphere.getAttribute('data-rotation');
            const angles = [];
            await page.mouse.move(x, y);
            await page.mouse.down();
            for (const position of positions) {
                if (interval) await page.waitForTimeout(interval);
                await page.mouse.move(x + size * position, y);
                await page.waitForFunction(before => document.querySelector('.bloch-stage').dataset.rotation !== before, pose);
                pose = await sphere.getAttribute('data-rotation');
                const [qx, qy, qz, qw] = pose.split(',').map(Number);
                angles.push(Math.sign(qz) * 2 * Math.atan2(Math.hypot(qx, qy, qz), qw));
            }
            await page.mouse.up();
            const releasedPose = await sphere.getAttribute('data-rotation');
            const audio = await heldSound();
            assert.equal(await sphere.getAttribute('data-rotation'), releasedPose, 'The sphere drifted after release');
            return { angles, ...audio };
        };
        const slow = await horizontalDrag(Array.from({ length: 8 }, (_, i) => 0.065 * (i + 1) / 8), 35);
        const fast = await horizontalDrag([0.065]);
        const reversed = await horizontalDrag([0.065, -0.065]);
        assert.ok(slow.angles.every((angle, i) => angle > (slow.angles[i - 1] ?? 0)), 'Slow samples should each move the sphere');
        assert.ok(slow.angles.at(-1) < fast.angles[0] * 0.72 && fast.angles[0] > 0.17,
            'The same travel should give finer control at low speed');
        assert.ok(reversed.angles[0] > 0.17 && reversed.angles[1] < -0.17, 'A fast reversal should change direction immediately');
        assert.ok(slow.pitch > live.initial.pitch && fast.pitch > slow.pitch * 1.01 &&
            reversed.pitch < live.initial.pitch * 0.99, 'The held grains should follow slow, fast and reversed drags');
        live.dragResponse = { slow, fast, reversed };
        await button('复位旋转 q0').click();
        await dragSphere(0, 0.2, 0);
        live.dragged = await heldSound();
        assert.ok(live.dragged.pitch > live.initial.pitch * 1.12, 'Dragging q0 did not bend the held pitch');

        const onlyCurrent = livePatch.getByRole('button', { name: '只看当前球', exact: true });
        const visibleSources = () => page.locator('.performance-cable-hit:visible')
            .evaluateAll(paths => [...new Set(paths.map(path => path.dataset.cableQubit))].sort());
        await onlyCurrent.click();
        assert.equal(await onlyCurrent.getAttribute('aria-pressed'), 'true');
        assert.deepEqual(await visibleSources(), ['q0']);
        const pitchSource = livePatch.getByLabel('滑音（半音）来源', { exact: true });
        await dragSphere(1, 0.22, 0);
        await button('快速选择量子比特 q1').click();
        assert.deepEqual(await visibleSources(), ['q1']);
        assert.equal(await pitchSource.inputValue(), 'q0:gestureX');
        live.filtered = await heldSound();
        assert.ok(Math.abs(live.filtered.pitch - live.dragged.pitch) < 0.002,
            'Hiding the q0 cable changed its modulation on the held note');
        const port = outputPort('从 q1 拖动 连接');
        const target = livePatch.getByRole('button', { name: '接入滑音（半音）', exact: true });
        const dragPatch = async (origin, destination) => {
            await destination.scrollIntoViewIfNeeded();
            const svg = await origin.evaluate(element => element instanceof SVGPathElement);
            if (!svg) await origin.scrollIntoViewIfNeeded();
            const from = svg ? await wirePoint(origin) : await origin.boundingBox();
            const to = await destination.boundingBox();
            await page.mouse.move(from.x + (svg ? 0 : from.width / 2), from.y + (svg ? 0 : from.height / 2));
            await page.mouse.down();
            await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
            await page.mouse.up();
        };
        await dragPatch(port, target);
        const source = livePatch.getByLabel('滑音（半音）来源', { exact: true });
        const cable = wire('bend');
        const range = livePatch.getByRole('group', { name: '滑音（半音）范围', exact: true });
        const value = livePatch.getByLabel('滑音（半音）当前值', { exact: true });
        assert.equal(await source.inputValue(), 'q1:gesture');
        assert.ok(await cable.isVisible());
        assert.equal(await range.locator('.performance-range-track').count(), 1);
        assert.equal(await range.getByRole('slider').count(), 2);
        live.repatched = await heldSound();
        const beforeValue = await value.textContent();
        assert.ok(live.repatched.pitch < live.dragged.pitch * 0.85, 'Repatching did not reach the active voice');
        await onlyCurrent.click();
        assert.deepEqual(await visibleSources(), ['q0', 'q1', 'q2']);

        await fullControls.click();
        const bendLock = livePatch.getByRole('button', { name: '锁定滑音（半音）接线', exact: true });
        await bendLock.click();
        assert.equal(await source.isDisabled(), true);
        assert.equal(await cable.locator('..').getAttribute('data-locked'), 'true');
        await dragPatch(outputPort('从 q0 横拖 连接'), target);
        assert.equal(await source.inputValue(), 'q1:gesture');
        live.locked = await heldSound();
        assert.ok(Math.abs(live.locked.pitch - live.repatched.pitch) < 0.002, 'A lock changed the existing modulation');

        const adjustRange = async (name, position) => {
            const slider = livePatch.getByLabel(name, { exact: true });
            const before = await slider.inputValue();
            await slider.scrollIntoViewIfNeeded();
            const box = await slider.boundingBox();
            const y = box.y + box.height / 2;
            const x = value => box.x + 5 + (box.width - 10) * value;
            await page.mouse.move(x(Number(before)), y);
            await page.mouse.down();
            for (let step = 1; step <= 6; step++) {
                const point = Number(before) + (position - Number(before)) * step / 6;
                await page.mouse.move(x(point), y);
                await page.waitForTimeout(45);
            }
            await page.mouse.up();
            const after = await slider.inputValue();
            assert.notEqual(after, before, name + ' did not change');
            return Number(after);
        };
        const a = await adjustRange('滑音（半音）范围 A', 0.62);
        live.rangeA = await heldSound();
        assert.ok(live.rangeA.pitch > live.repatched.pitch * 1.12);
        const b = await adjustRange('滑音（半音）范围 B', 0.39);
        live.rangeB = await heldSound();
        assert.ok(live.rangeB.pitch < live.rangeA.pitch * 0.96);
        assert.notEqual(await value.textContent(), beforeValue);
        assert.equal(await source.inputValue(), 'q1:gesture');
        await livePatch.getByRole('button', { name: '反转滑音（半音）范围' }).click();
        assert.equal(Number(await livePatch.getByLabel('滑音（半音）范围 A').inputValue()), b);
        assert.equal(Number(await livePatch.getByLabel('滑音（半音）范围 B').inputValue()), a);
        assert.equal(await bendLock.getAttribute('aria-pressed'), 'true');
        await bendLock.click();
        assert.equal(await source.isEnabled(), true);
        await fullControls.click();

        await button('快速选择量子比特 q2').click();
        const q2Port = outputPort('从 q2 拖动 连接');
        await dragPatch(cable, q2Port);
        assert.equal(await source.inputValue(), 'q2:gesture');
        assert.ok(await cable.isVisible());
        live.sourceMoved = await heldSound();
        await dragSphere(2, 0.26, 0);
        const beforeDisconnect = await heldSound();
        await dragPatch(cable, livePatch.getByRole('button', { name: '断开线缆', exact: true }));
        assert.equal(await source.inputValue(), '');
        assert.equal(await cable.count(), 0);
        live.disconnected = await heldSound();
        assert.ok(live.disconnected.pitch < beforeDisconnect.pitch * 0.98,
            'Disconnecting did not return the held pitch to its fixed value');
        await q2Port.click();
        await target.click();
        await dragPatch(cable, livePatch.getByRole('button', { name: '接入混响', exact: true }));
        assert.equal(await source.inputValue(), '');
        assert.equal(await livePatch.getByLabel('混响来源', { exact: true }).inputValue(), 'q2:gesture');
        assert.equal(await wire('reverb').getAttribute('data-cable-qubit'), 'q2');
        live.targetMoved = await heldSound();
        await q2Port.click();
        await target.click();
        assert.equal(await source.inputValue(), 'q2:gesture');
        live.tapped = await heldSound();
        await fullControls.click();
        assert.equal(await ports.count(), 36);
        for (const axis of ['theta', 'phi', 'lambda']) {
            assert.equal(await ports.evaluateAll((nodes, axis) => nodes.filter(node => node.dataset.component === axis).length, axis), 3);
        }
        assert.equal(await readouts.count(), 3);
        assert.ok(await livePatch.getByLabel('高切来源', { exact: true }).count());
        live.expanded = await heldSound();
        await fullControls.click();
        assert.equal(await readouts.count(), 0);
        assert.ok(await ports.count() < 27);
        live.collapsed = await heldSound();
        live.maxGrainGap = await page.evaluate(() => {
            const grains = window.__grains;
            window.__grains = null;
            return Math.max(...grains.slice(1).map((grain, i) => grain.time - grains[i].time));
        });
        assert.ok(live.maxGrainGap > 0 && live.maxGrainGap < 0.18, 'Live edits interrupted grain scheduling');
        live.narrowWidths = [];
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            await onlyCurrent.click();
            assert.equal(await onlyCurrent.getAttribute('aria-pressed'), 'true');
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            assert.equal(await source.inputValue(), 'q2:gesture');
            assert.ok(await readPeak() > 0.005);
            assert.equal(await page.locator('.piano-key.held').count(), 1);
            await onlyCurrent.click();
            await button('复位旋转 q0').click();
            live.narrowWidths.push(width);
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        checks.performancePatch = live;
        await page.locator('.performance-side').evaluate(panel => { panel.scrollTop = 0; });
        await page.screenshot({ path: path.join(directory, 'performance-patch.png') });

        await button('快速选择量子比特 q2').click();
        await button('复位旋转 q2').click();
        await page.evaluate(() => { window.__grains = []; });
        const beforeStage = await heldSound();
        await button('舞台视图').click();
        await button('返回演奏').waitFor();
        assert.equal(await page.locator('.bloch-stage:visible').count(), 1);
        assert.equal(await page.locator('.piano').isVisible(), false);
        assert.equal(await livePatch.isVisible(), false);
        assert.match(await page.locator('.bloch-stage:visible').getAttribute('aria-label'), /^q2 /);
        await dragSphere(2, 0.20, 0);
        const onStage = await heldSound();
        assert.ok(Math.abs(onStage.pitch - beforeStage.pitch) > 0.02, 'The stage sphere did not modulate the held voice');
        const stageWidths = [];
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            const sphere = await page.locator('.bloch-stage:visible').boundingBox();
            assert.ok(sphere.width >= width - 8 && sphere.height > 600 && sphere.y + sphere.height <= 844);
            assert.equal(await button('返回演奏').isVisible(), true);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            stageWidths.push(width);
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        const stageRotation = await page.locator('.bloch-stage:visible').getAttribute('data-rotation');
        await page.keyboard.press('Escape');
        await livePatch.waitFor();
        assert.equal(await page.locator('.bloch-stage').nth(2).getAttribute('data-rotation'), stageRotation);
        const returned = await heldSound();
        assert.ok(Math.abs(returned.pitch - onStage.pitch) < 0.002);
        checks.stage = { beforeStage, onStage, returned, stageWidths };
        await fullControls.click();
        await bendLock.click();
        live.savedLock = await heldSound();
        await page.evaluate(() => { window.__grains = null; });
        await button('退出演奏').click();
        assert.equal(await page.locator('.piano-key.held').count(), 1);
        await button('全部停音').click();
        await writeSlot('6', '演奏接线验收');
        await readSlot('6');
        assert.equal(await field('滑音（半音）来源').inputValue(), 'q2:gesture');
        assert.equal(Number(await field('滑音（半音）范围 A').inputValue()), b);
        assert.equal(Number(await field('滑音（半音）范围 B').inputValue()), a);
        await button('演奏模式').click();
        await cable.waitFor({ state: 'visible' });
        assert.equal(await cable.getAttribute('data-cable-qubit'), 'q2');
        assert.equal(await bendLock.getAttribute('aria-pressed'), 'true');
        assert.equal(await source.isDisabled(), true);
        await button('退出演奏').click();

        await openPreset('弦雾漂移');
        await wave.waitFor();
        await setRange('循环起点', '0.32');
        await writeSlot('4', '弦雾循环验收');
        await readSlot('4');
        await wave.waitFor();
        assert.equal(await field('工程名称').inputValue(), '弦雾循环验收');
        assert.equal(await field('循环起点').inputValue(), '0.32');
        assert.equal(await field('速率来源').inputValue(), 'q0:p1');
        assert.equal(await field('增益来源').inputValue(), 'q1:gesture');
        assert.equal(await picker.locator('option:checked').innerText(), 'Soft_String.wav');
        await pianoOn();
        await page.waitForTimeout(630);
        checks.granularReopened = await readPeak();
        assert.ok(checks.granularReopened > 0.003);
        await pianoOff();
        await button('全部停音').click();
        await button('预设').click();
        const presetLibrary = page.getByRole('region', { name: '预设库' });
        assert.equal(await presetLibrary.locator('.factory-preset').count(), 22);
        assert.equal(await presetLibrary.getByRole('button', { name: /^载入演奏工程 / }).count(), 4);
        await field('载入冷雾颗粒').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(directory, 'granular-presets.png') });
        await button('预设').click();
        await openPreset('绒面弦波');
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            const toolbar = await page.locator('.engine-tabs').boundingBox();
            assert.ok(toolbar.x >= 0 && toolbar.x + toolbar.width <= width);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            await page.screenshot({ path: path.join(directory, 'wavetable-' + width + '.png') });
        }
        assert.deepEqual(errors, []);
        fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify({ ...checks, errors }, null, 2));
        console.log(JSON.stringify({ ...checks, errors }, null, 2));
    } catch (error) {
        await page.screenshot({ path: path.join(directory, 'failure.png') }).catch(() => {});
        throw error;
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
