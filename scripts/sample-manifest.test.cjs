const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.resolve(__dirname, '../public/samplesToJSON.js');

for (const scenario of ['missing', 'empty', 'nested']) {
    test(`sample manifest: ${scenario}`, (t) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-manifest-'));
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const samples = path.join(root, 'public', 'samples');
        if (scenario !== 'missing') fs.mkdirSync(samples, { recursive: true });
        if (scenario === 'nested') {
            fs.mkdirSync(path.join(samples, 'folder'));
            fs.writeFileSync(path.join(samples, 'top.wav'), '');
            fs.writeFileSync(path.join(samples, 'folder', 'sound.mp3'), '');
            fs.writeFileSync(path.join(samples, 'folder', 'ignore.txt'), '');
            fs.writeFileSync(path.join(samples, 'folder', 'sound.v2.WAV'), '');
            fs.writeFileSync(path.join(samples, 'space #.mp3'), '');
        }
        const result = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
        const manifest = JSON.parse(fs.readFileSync(path.join(samples, 'samples.json'), 'utf8'));
        assert.deepEqual(manifest.sort(), scenario === 'nested'
            ? ['/samples/folder/sound.mp3', '/samples/folder/sound.v2.WAV', '/samples/space%20%23.mp3', '/samples/top.wav']
            : []);
    });
}
