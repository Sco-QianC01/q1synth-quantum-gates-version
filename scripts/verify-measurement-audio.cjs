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
    let page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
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
        await page.getByRole('button', { name: '单量子版', exact: true }).waitFor();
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
        await page.close();

        // A fresh context proves classic measurement unlocks audio on its own gesture.
        page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        page.on('pageerror', error => errors.push(`classic: ${error.message}`));
        await page.addInitScript(meterScript);
        if (!process.argv.includes('--probe')) await page.addInitScript(() => {
            const resume = AudioContext.prototype.resume;
            const failure = new DOMException('Test audio startup failure', 'NotAllowedError');
            window.__allowResume = false;
            window.__injectedResumeRejections = 0;
            // Tone's native gesture listeners also receive this deliberately injected failure.
            window.addEventListener('unhandledrejection', event => {
                if (event.reason !== failure) return;
                window.__injectedResumeRejections++;
                event.preventDefault();
            });
            AudioContext.prototype.resume = function() {
                return window.__allowResume ? resume.call(this) : Promise.reject(failure);
            };
        });
        if (process.env.QA_FONT) await page.route('**/__qa-font', route => route.fulfill({
            contentType: 'font/ttf', body: fs.readFileSync(process.env.QA_FONT),
        }));
        await page.goto(process.env.Q1SYNTH_URL || 'http://127.0.0.1:3190/');
        if (process.env.QA_FONT) {
            await page.addStyleTag({ content: '@font-face {font-family:"Microsoft YaHei";src:url("/__qa-font");}' });
            await page.evaluate(() => document.fonts.load('14px "Microsoft YaHei"'));
        }
        await page.getByRole('button', { name: '单量子版', exact: true }).click();
        await page.locator('.App:not(.App--quantum) canvas').waitFor();
        await page.waitForTimeout(200);
        if (!process.argv.includes('--probe')) {
            await page.getByRole('tabpanel', { name: '设置', exact: true }).waitFor();
            await page.getByRole('group', { name: '测量时间', exact: true }).getByRole('button', { name: '1', exact: true }).click();
            await page.getByRole('button', { name: '测量', exact: true }).click();
            await page.getByText('音频启动失败，请重试。', { exact: true }).waitFor();
            assert.ok(await page.getByRole('button', { name: '测量', exact: true }).isEnabled());
            await page.evaluate(() => { window.__allowResume = true; });
            await page.getByRole('button', { name: '测量', exact: true }).click();
            checks.classicAudioRetry = true;
            checks.classicMeasurementPeak = await peak();
            assert.ok(checks.classicMeasurementPeak > 0.001, 'Fresh classic measurement is silent');
            assert.ok(await page.getByRole('button', { name: '多量子工作台', exact: true }).isVisible(), 'Classic measurement forced fullscreen');
            await page.getByLabel('全部停音', { exact: true }).click();
            checks.classicPanicPeak = await peak();
            assert.ok(checks.classicPanicPeak < 0.001);
            await page.getByRole('button', { name: '测量', exact: true }).waitFor();
            assert.ok(await page.getByRole('button', { name: '测量', exact: true }).isEnabled(), 'Cancelled classic measurement remains locked');
            await page.getByRole('button', { name: '播放', exact: true }).click();
            assert.ok(await peak() > 0.001, 'Classic play is silent');
            await page.getByLabel('全部停音', { exact: true }).click();
            assert.ok(await peak() < 0.001);

            await page.getByRole('tab', { name: '量子门', exact: true }).click();
            await page.getByRole('button', { name: 'H', exact: true }).click();
            assert.equal(await page.getByRole('button', { name: '删除', exact: true }).count(), 1);
            await page.getByRole('button', { name: '删除', exact: true }).click();
            await page.getByRole('tab', { name: '设置', exact: true }).click();
            const preset = page.getByRole('group', { name: '预设', exact: true }).getByRole('button', { name: '1', exact: true });
            await preset.click({ modifiers: ['Shift'] });
            const stored = await page.evaluate(() => localStorage.getItem('q1synth'));
            assert.ok(JSON.parse(stored)['0']);
            await page.getByLabel('乐器', { exact: true }).selectOption('subtractive');
            await preset.click();
            assert.equal(await page.getByLabel('乐器', { exact: true }).inputValue(), 'fm');
        }
        await page.screenshot({ path: path.join(directory, 'classic-desktop.png') });
        if (!process.argv.includes('--probe')) {
            for (const [width, height] of [[1366, 768], [1101, 800], [1024, 768], [390, 844], [320, 844]]) {
                await page.setViewportSize({ width, height });
                await page.waitForTimeout(80);
                assert.ok(await page.getByRole('button', { name: '高级模式', exact: true }).getAttribute('aria-pressed') === 'true');
                assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Classic overflow at ${width}`);
                const fits = await page.evaluate(() => {
                    const sphere = document.querySelector('.main canvas').getBoundingClientRect();
                    const main = document.querySelector('.main').getBoundingClientRect();
                    return sphere.x >= main.x && sphere.right <= main.right + 1;
                });
                assert.ok(fits, `Classic canvas overlaps controls at ${width}`);
                await page.getByRole('tab', { name: '量子门', exact: true }).click();
                await page.getByRole('button', { name: 'H', exact: true }).waitFor();
                await page.getByRole('tab', { name: '设置', exact: true }).click();
                await page.locator('.App--classic').evaluate(element => { element.scrollTop = 0; });
                await page.screenshot({ path: path.join(directory, `classic-${width}.png`), fullPage: true });
            }
            await page.getByRole('button', { name: '简单模式', exact: true }).click();
            assert.ok(await page.getByRole('tab', { name: '设置', exact: true }).isVisible());
            await page.getByRole('button', { name: '多量子工作台', exact: true }).click();
            await page.getByRole('button', { name: '测量 Z', exact: true }).waitFor();
            const name = await page.getByLabel('工程名称').inputValue();
            await page.getByLabel('保存工程', { exact: true }).click();
            const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('q1synth.project.v1')));
            await page.evaluate(() => {
                const read = File.prototype.text;
                File.prototype.text = function() {
                    return new Promise(resolve => { window.__finishImport = () => read.call(this).then(resolve); });
                };
            });
            await page.locator('input[type=file]').setInputFiles({
                name: 'slow.json', mimeType: 'application/json',
                buffer: Buffer.from(JSON.stringify({ ...saved, name: '迟到的导入' })),
            });
            await page.getByRole('button', { name: '单量子版', exact: true }).click();
            await page.evaluate(() => window.__finishImport());
            await page.getByRole('button', { name: '多量子工作台', exact: true }).click();
            assert.equal(await page.getByLabel('工程名称').inputValue(), name, 'Unmounted file read overwrote the current project');
            checks.retiredImportIgnored = true;
        } else {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.screenshot({ path: path.join(directory, 'classic-mobile.png'), fullPage: true });
        }
        checks.classicOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (!process.argv.includes('--probe')) checks.injectedAudioResumeRejections = await page.evaluate(() => window.__injectedResumeRejections);
        checks.errors = errors;
        if (!process.argv.includes('--probe')) assert.deepEqual(errors, []);
        fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify(checks, null, 2));
        console.log(JSON.stringify(checks, null, 2));
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
