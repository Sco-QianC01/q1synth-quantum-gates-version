const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const probe = process.argv.includes('--probe');
    const directory = path.resolve(__dirname, '../.deployment/measurement-continuity');
    fs.mkdirSync(directory, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.argv[3], headless: true, args: ['--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const checks = {};
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
        const requestFrame = window.requestAnimationFrame.bind(window);
        const cancelFrame = window.cancelAnimationFrame.bind(window);
        const waitingFrames = new Map();
        window.__pauseFrames = false;
        window.requestAnimationFrame = callback => {
            const id = requestFrame(time => {
                if (window.__pauseFrames) waitingFrames.set(id, callback);
                else callback(time);
            });
            return id;
        };
        window.cancelAnimationFrame = id => { waitingFrames.delete(id); cancelFrame(id); };
        window.__resumeFrames = () => {
            window.__pauseFrames = false;
            const callbacks = [...waitingFrames.values()];
            waitingFrames.clear();
            callbacks.forEach(callback => requestFrame(callback));
        };
        const connect = AudioNode.prototype.connect;
        window.__meters = [];
        AudioNode.prototype.connect = function(destination, ...args) {
            if (destination instanceof AudioDestinationNode) {
                const meter = this.context.createAnalyser();
                meter.fftSize = 4096;
                connect.call(this, meter);
                connect.call(meter, destination, ...args);
                window.__meters.push(meter);
                return destination;
            }
            return connect.call(this, destination, ...args);
        };
        window.__readAudio = () => {
            let peak = 0;
            let frequency = 0;
            let time = 0;
            for (const meter of window.__meters) {
                if (meter.context.state !== 'running') continue;
                time = meter.context.currentTime;
                const data = new Float32Array(meter.fftSize);
                meter.getFloatTimeDomainData(data);
                const crossings = [];
                for (let i = 1; i < data.length; i++) {
                    peak = Math.max(peak, Math.abs(data[i]));
                    if (data[i - 1] <= 0 && data[i] > 0) {
                        crossings.push(i - 1 - data[i - 1] / (data[i] - data[i - 1]));
                    }
                }
                if (crossings.length > 2) {
                    frequency = meter.context.sampleRate * (crossings.length - 1) /
                        (crossings[crossings.length - 1] - crossings[0]);
                }
            }
            return { peak, frequency, time };
        };
    });
    async function range(label, value) {
        await page.getByLabel(label, { exact: true }).evaluate((element, value) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, String(value));
            element.dispatchEvent(new Event('input', { bubbles: true }));
        }, value);
    }
    async function peak() {
        return page.evaluate(async () => {
            let peak = 0;
            for (let i = 0; i < 5; i++) {
                await new Promise(resolve => setTimeout(resolve, 60));
                peak = Math.max(peak, window.__readAudio().peak);
            }
            return peak;
        });
    }
    async function measure() {
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        await page.getByLabel('取消测量', { exact: true }).waitFor();
    }
    const idle = () => page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
    const panic = () => page.getByLabel('全部停音', { exact: true }).click();
    try {
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3191/');
        await page.locator('.bloch-stage').waitFor();
        await range('释放振幅包络', 0);
        await range('调制范围 A', 0);
        await range('调制范围 B', 0);
        await page.getByLabel('测后归零', { exact: true }).uncheck();
        await range('q0 theta', 90);
        await page.getByLabel('测量过渡秒数').fill('3');
        await measure();
        const trajectory = await page.evaluate(async () => {
            const samples = [];
            for (let i = 0; i < 26; i++) {
                await new Promise(resolve => setTimeout(resolve, 95));
                const { peak, frequency } = window.__readAudio();
                samples.push({
                    progress: document.querySelector('[aria-label="测量进度"]').value, peak, frequency,
                });
            }
            return samples;
        });
        const outcome = await page.getByLabel('测量结果').innerText();
        const from = 440 * 2 ** ((43 - 69) / 12);
        const to = 440 * 2 ** (((outcome === '|1⟩' ? 36 : 48) - 69) / 12);
        const usable = trajectory.filter(sample => sample.progress > 0.15 &&
            sample.progress < 0.9 && sample.peak > 0.01 && sample.frequency > 0);
        const normalizedError = usable.reduce((sum, sample) =>
            sum + Math.abs(sample.frequency - from * (to / from) ** sample.progress) /
            Math.abs(to - from), 0) / usable.length;
        checks.sweep = { outcome, normalizedError, samples: trajectory };
        if (!probe) {
            assert.ok(usable.length >= 10, 'Not enough audible frequency samples');
            assert.ok(normalizedError < 0.04, `Measurement does not follow a continuous endpoint glide: ${normalizedError}`);
        }
        await idle();
        await panic();

        await range('q0 theta', 90);
        await measure();
        await page.waitForTimeout(600);
        const frozen = await page.evaluate(async () => {
            window.__pauseFrames = true;
            await new Promise(resolve => setTimeout(resolve, 100));
            const before = {
                ...window.__readAudio(),
                progress: document.querySelector('[aria-label="测量进度"]').value,
            };
            await new Promise(resolve => setTimeout(resolve, 900));
            const after = {
                ...window.__readAudio(),
                progress: document.querySelector('[aria-label="测量进度"]').value,
            };
            window.__resumeFrames();
            return { before, after };
        });
        const frozenOutcome = await page.getByLabel('测量结果').innerText();
        const frozenTarget = 440 * 2 ** (((frozenOutcome === '|1⟩' ? 36 : 48) - 69) / 12);
        const expectedRatio = (frozenTarget / from) ** ((frozen.after.time - frozen.before.time) / 3);
        checks.animationPause = {
            ...frozen, outcome: frozenOutcome, expectedRatio,
            actualRatio: frozen.after.frequency / frozen.before.frequency,
        };
        if (!probe) {
            assert.equal(frozen.after.progress, frozen.before.progress, 'Animation pause did not hold the display');
            assert.ok(frozen.before.peak > 0.01 && frozen.after.peak > 0.01, 'Audio stopped with rendering paused');
            assert.ok(Math.abs(checks.animationPause.actualRatio - expectedRatio) < 0.02,
                'The sound glide depends on animation frames');
        }
        await idle();
        await panic();

        await page.getByLabel('测后归零', { exact: true }).check();
        await page.getByLabel('测量过渡秒数').fill('5');
        await page.getByRole('button', { name: '持续音', exact: true }).click();
        await page.locator('h1').click();
        await page.keyboard.press('z');
        checks.latchedBefore = await peak();
        await measure();
        await idle();
        await page.waitForTimeout(200);
        checks.latchedAfter = {
            enabled: await page.getByRole('button', { name: '持续音', exact: true }).getAttribute('aria-pressed'),
            notes: await page.locator('.piano-key.held').count(), peak: await peak(),
        };
        if (!probe) {
            assert.equal(checks.latchedAfter.enabled, 'true', 'Measurement disabled the latch setting');
            assert.equal(checks.latchedAfter.notes, 1, 'Measurement released a latched note');
            assert.ok(checks.latchedAfter.peak > 0.001, 'Latched audio stopped at measurement completion');
        }
        await page.screenshot({ path: path.join(directory, probe ? 'before-desktop.png' : 'after-desktop.png') });
        await panic();

        await page.getByLabel('测后归零', { exact: true }).uncheck();
        await page.getByLabel('测量过渡秒数').fill('4');
        await measure();
        checks.afterResetOutcome = await page.getByLabel('测量结果').innerText();
        if (!probe) assert.equal(checks.afterResetOutcome, '|0⟩', 'A repeated measurement sampled the old preparation after reset');
        checks.automaticBeforeTakeover = await peak();
        await page.locator('h1').click();
        await page.keyboard.down('m');
        checks.keyTakeover = await peak();
        await page.keyboard.up('m');
        await page.waitForTimeout(200);
        checks.afterKeyRelease = await peak();
        if (!probe) assert.ok(checks.afterKeyRelease > 0.001, 'Releasing a temporary key silences the remaining measurement');
        await panic();
        await page.waitForTimeout(200);
        checks.panic = await peak();
        if (!probe) assert.ok(checks.panic < 0.001, 'Measurement resumed after panic');
        await page.getByLabel('取消测量', { exact: true }).click();
        checks.errors = errors;
        assert.deepEqual(errors, []);
        const report = path.join(directory, probe ? 'before.json' : 'after.json');
        fs.writeFileSync(report, JSON.stringify(checks, null, 2));
        console.log(JSON.stringify({
            ...checks, sweep: { outcome, normalizedError, samples: trajectory.length }, report,
        }, null, 2));
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
