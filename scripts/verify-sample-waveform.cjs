const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

// A real decoded WAV with an audible first half and a silent second half.
function testWave() {
    const rate = 16000;
    const samples = 4 * rate;
    const wave = Buffer.alloc(44 + samples * 2);
    wave.write('RIFF', 0);
    wave.writeUInt32LE(wave.length - 8, 4);
    wave.write('WAVEfmt ', 8);
    wave.writeUInt32LE(16, 16);
    wave.writeUInt16LE(1, 20);
    wave.writeUInt16LE(1, 22);
    wave.writeUInt32LE(rate, 24);
    wave.writeUInt32LE(rate * 2, 28);
    wave.writeUInt16LE(2, 32);
    wave.writeUInt16LE(16, 34);
    wave.write('data', 36);
    wave.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples / 2; i++) {
        wave.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + 2 * i);
    }
    return wave;
}

async function main() {
    const directory = path.resolve(__dirname, '../.deployment/actias-sound-panel');
    fs.mkdirSync(directory, { recursive: true });
    const browser = await chromium.launch({ executablePath: process.argv[3], headless: true, args: ['--enable-unsafe-swiftshader'] });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('dialog', dialog => dialog.accept());
        await page.route('https://tonejs.github.io/**', route => route.abort());
        const fixture = testWave();
        let fixtureRequests = 0;
        await page.route('**/samples/waveform-check.wav', route => ++fixtureRequests === 1
            ? route.abort() : route.fulfill({ body: fixture, contentType: 'audio/wav' }));
        await page.addInitScript(() => {
            const connect = AudioNode.prototype.connect;
            window.__meters = [];
            AudioNode.prototype.connect = function (destination, ...args) {
                if (!(destination instanceof AudioDestinationNode)) return connect.call(this, destination, ...args);
                const meter = this.context.createAnalyser();
                connect.call(this, meter);
                connect.call(meter, destination, ...args);
                window.__meters.push(meter);
                return destination;
            };
        });
        const peak = () => page.evaluate(async () => {
            let max = 0;
            for (let frame = 0; frame < 12; frame++) {
                await new Promise(resolve => setTimeout(resolve, 60));
                for (const meter of window.__meters.filter(meter => meter.context.state === 'running')) {
                    const signal = new Float32Array(meter.fftSize);
                    meter.getFloatTimeDomainData(signal);
                    for (const value of signal) max = Math.max(max, Math.abs(value));
                }
            }
            return max;
        });
        const button = name => page.getByRole('button', { name, exact: true });
        const canvas = page.getByRole('img', { name: '采样波形', exact: true });
        const moveHandle = async (edge, to) => {
            const handle = page.locator('[data-edge="' + edge + '"]');
            await handle.scrollIntoViewIfNeeded();
            const a = await handle.boundingBox();
            const plot = await page.locator('.sample-wave-plot').boundingBox();
            await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
            await page.mouse.down();
            await page.mouse.move(plot.x + plot.width * to, a.y + a.height / 2, { steps: 8 });
            await page.mouse.up();
        };
        const start = page.getByLabel('循环起点', { exact: true });
        const end = page.getByLabel('循环终点', { exact: true });
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await button('预设').click();
        await page.getByLabel('载入冷雾颗粒', { exact: true }).click();
        await button('声音').click();
        await canvas.waitFor();
        const visiblePixels = await canvas.evaluate(element =>
            element.getContext('2d').getImageData(0, 0, element.width, element.height).data.reduce(
                (sum, value, i) => sum + Number(i % 4 === 3 && value > 0), 0));
        assert.ok(visiblePixels > 100, 'the built-in sample has no waveform');
        await page.screenshot({ path: path.join(directory, 'granular-original.png') });
        await page.getByLabel('采样', { exact: true }).selectOption('0');
        await page.getByText('采样载入失败，请选择其他采样', { exact: true }).waitFor();
        await page.getByLabel('采样', { exact: true }).selectOption({ label: 'IBM_Refrigerators.wav' });
        await canvas.waitFor();
        await button('保存工程').click();
        const snapshot = await page.evaluate(() => JSON.parse(localStorage.getItem('q1synth.project.v1')));
        snapshot.synthesis.sampleSource = '/samples/waveform-check.wav';
        for (const param of Object.values(snapshot.synthesis.params).flat()) {
            if (param.id === 'reverb') param.values = [0, 0];
        }
        await page.locator('input[type=file]').setInputFiles({
            name: 'waveform.q1synth.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(snapshot)),
        });
        await button('重试采样').waitFor();
        const failedSelection = await page.getByLabel('采样', { exact: true }).inputValue();
        await button('重试采样').click();
        await page.getByText('4.00 s', { exact: true }).last().waitFor();
        assert.equal(await page.getByLabel('采样', { exact: true }).inputValue(), failedSelection);
        assert.equal(fixtureRequests, 2);
        await moveHandle('end', 0.28);
        assert.equal(await end.inputValue(), '0.28');
        await moveHandle('begin', 0.9);
        assert.equal(await start.inputValue(), '0.27');
        await start.press('Home');
        assert.equal(await start.inputValue(), '0');
        await button('启用音频').click();
        await page.keyboard.down('z');
        const audible = await peak();
        assert.ok(audible > 0.01);
        await page.keyboard.up('z');
        await button('全部停音').click();
        await moveHandle('end', 0.9);
        await moveHandle('begin', 0.62);
        assert.equal(await start.inputValue(), '0.62');
        await page.keyboard.down('z');
        const silent = await peak();
        assert.ok(silent < 0.001, 'the selected silent loop is audible: ' + silent);
        await page.keyboard.up('z');
        await button('全部停音').click();
        await end.press('ArrowRight');
        assert.equal(await end.inputValue(), '0.91');
        await button('保存工程').click();
        await page.reload();
        await button('声音').click();
        await canvas.waitFor();
        assert.equal(await start.inputValue(), '0.62');
        assert.equal(await end.inputValue(), '0.91');
        await page.getByLabel('开始来源', { exact: true }).selectOption('q0:z');
        assert.equal(await start.isDisabled(), true);
        assert.equal(await start.inputValue(), '0.31');
        assert.equal(await end.isDisabled(), false);
        await page.getByLabel('开始来源', { exact: true }).selectOption('');
        assert.equal(await start.isDisabled(), false);
        assert.equal(await start.inputValue(), '0.62');
        for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            await canvas.scrollIntoViewIfNeeded();
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
            await page.screenshot({ path: path.join(directory, 'granular-' + width + '.png') });
        }
        assert.deepEqual(errors, []);
        const report = { visiblePixels, sampleLoadRecovery: true, retrySameSample: true, audible, silent, restoredRegion: [0.62, 0.91],
            mapping: true, narrowWidths: [390, 320], errors };
        fs.writeFileSync(path.join(directory, 'waveform-checks.json'), JSON.stringify(report, null, 2));
        console.log(JSON.stringify(report, null, 2));
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
