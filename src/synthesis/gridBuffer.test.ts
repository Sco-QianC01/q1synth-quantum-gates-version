import { waveSampleRate } from './gridBuffer';

test('reads the source rate after a padded ancillary WAV chunk', () => {
    const bytes = new ArrayBuffer(46);
    const view = new DataView(bytes);
    view.setUint32(0, 0x52494646);
    view.setUint32(8, 0x57415645);
    view.setUint32(12, 0x4a554e4b);
    view.setUint32(16, 1, true);
    view.setUint32(22, 0x666d7420);
    view.setUint32(26, 16, true);
    view.setUint32(34, 88200, true);
    expect(waveSampleRate(bytes)).toBe(88200);
    expect(waveSampleRate(bytes.slice(0, 35))).toBeUndefined();
    view.setUint32(16, 0xffffffff, true);
    expect(waveSampleRate(bytes)).toBeUndefined();
});

test('the audio thread scans both grid axes and keeps note phase in source-frame units', () => {
    const vm = require('vm');
    const fs = require('fs');
    const path = require('path');
    let Processor: any;
    const sandbox = {
        AudioWorkletProcessor: class { port = { postMessage() {} }; },
        sampleRate: 8000,
        registerProcessor: (_name: string, processor: any) => { Processor = processor; },
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public/q1-wavegrid-v1.js'), 'utf8'), sandbox);
    const params = { frequency: [2000], detune: [0], gridSize: [4], gridRows: [2], gridXRate: [0], gridYRate: [0] };
    const samples = new Float32Array([0, 1, 0, -1, 0.2, 0.2, 0.2, 0.2, 0.4, 0.4, 0.4, 0.4, 0.8, 0.8, 0.8, 0.8]);
    const voice = new Processor({ processorOptions: { id: 1, samples } });
    const out = new Float32Array(4);
    voice.process([], [[out]], params);
    expect(Array.from(out)).toEqual([0, 0.5, 0, -0.5]);
    for (const [x, y, level] of [[0.5, 0, 0.1], [0, 0.5, 0.2], [0.5, 0.5, 0.4]]) {
        voice.xPhase = x;
        voice.yPhase = y;
        voice.process([], [[out]], params);
        expect(out[0]).toBeCloseTo(level);
    }
    const next = new Processor({ processorOptions: { id: 1 } });
    next.process([], [[out]], { ...params, gridXRate: [10], gridYRate: [4] });
    expect(next.xPhase).toBeCloseTo(0.005);
    expect(next.yPhase).toBeCloseTo(0.002);
    next.port.onmessage({ data: 'dispose' });
    expect(next.process([], [[out]], params)).toBe(false);
});
