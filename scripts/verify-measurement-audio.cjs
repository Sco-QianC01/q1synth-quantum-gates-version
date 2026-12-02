const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

async function main() {
    const directory = path.resolve(__dirname, '../.deployment/measurement-audio');
    fs.mkdirSync(directory, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.argv[3], headless: true, args: ['--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const checks = {};
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const meterScript = () => {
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
    };
    await page.addInitScript(meterScript);
    if (process.env.QA_FONT) await page.route('**/__qa-font', route => route.fulfill({
        contentType: 'font/ttf', body: fs.readFileSync(process.env.QA_FONT),
    }));
    const peak = () => page.evaluate(async () => {
        let peak = 0;
        for (let i = 0; i < 6; i++) {
            await new Promise(resolve => setTimeout(resolve, 55));
            for (const meter of window.__meters) {
                if (meter.context.state !== 'running') continue;
                const data = new Float32Array(meter.fftSize);
                meter.getFloatTimeDomainData(data);
                for (const sample of data) peak = Math.max(peak, Math.abs(sample));
            }
        }
        return peak;
    });
    async function range(label, value) {
        await page.getByLabel(label, { exact: true }).evaluate((element, value) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, String(value));
            element.dispatchEvent(new Event('input', { bubbles: true }));
        }, value);
    }
    const idle = () => page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
    try {
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        await page.getByRole('button', { name: '演奏模式', exact: true }).waitFor();
        if (process.env.QA_FONT) {
            await page.addStyleTag({ content: '@font-face {font-family:"Microsoft YaHei";src:url("/__qa-font");}' });
            await page.evaluate(() => document.fonts.load('14px "Microsoft YaHei"'));
        }
        if (!process.argv.includes('--probe')) await range('释放振幅包络', 0);
        await page.getByLabel('测量过渡秒数').fill('1.2');
        await page.getByRole('button', { name: '测量 Z', exact: true }).click();
        checks.standaloneMeasurementPeak = await peak();
        if (!process.argv.includes('--probe')) {
            assert.ok(checks.standaloneMeasurementPeak > 0.001, 'Measurement without a keyboard note is silent');
        }
        await idle();
        if (!process.argv.includes('--probe')) {
            await page.waitForTimeout(200);
            checks.finishedPeak = await peak();
            assert.ok(checks.finishedPeak < 0.001, 'Finished measurement did not release its own voice');
            await page.getByLabel('测量过渡秒数').fill('3');
            await page.getByRole('button', { name: '测量 Z', exact: true }).click();
            await page.getByLabel('取消测量', { exact: true }).waitFor();
            checks.cancelBeforePeak = await peak();
            assert.ok(checks.cancelBeforePeak > 0.001);
            await page.getByLabel('取消测量', { exact: true }).click();
            await page.waitForTimeout(200);
            checks.cancelledPeak = await peak();
            assert.ok(checks.cancelledPeak < 0.001, 'Cancelled measurement is still sounding');

            await page.getByRole('button', { name: '测量 Z', exact: true }).click();
            await page.getByLabel('取消测量', { exact: true }).waitFor();
            await page.getByLabel('全部停音', { exact: true }).click();
            checks.panicPeak = await peak();
            assert.ok(checks.panicPeak < 0.001);
            await page.waitForTimeout(300);
            assert.ok(await peak() < 0.001, 'Measurement progress revived a panicked voice');
            await page.getByLabel('取消测量', { exact: true }).click();

            await page.getByLabel('测量过渡秒数').fill('0.5');
            await page.locator('h1').click();
            await page.keyboard.down('z');
            await page.getByRole('button', { name: '测量 Z', exact: true }).click();
            await page.getByLabel('取消测量', { exact: true }).waitFor();
            await idle();
            assert.equal(await page.locator('.piano-key.held').count(), 1);
            checks.physicalNoteAfterMeasurementPeak = await peak();
            assert.ok(checks.physicalNoteAfterMeasurementPeak > 0.001, 'Measurement completion cut a physically held note');
            await page.keyboard.up('z');
            await page.getByLabel('全部停音', { exact: true }).click();
        }
        checks.errors = errors;
        if (!process.argv.includes('--probe')) assert.deepEqual(errors, []);
        fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify(checks, null, 2));
        console.log(JSON.stringify(checks, null, 2));
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
