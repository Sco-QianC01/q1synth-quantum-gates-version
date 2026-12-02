jest.mock('tone', () => ({
    immediate: jest.fn(() => 0),
    ToneAudioBuffer: jest.fn().mockImplementation(() => {
        const buffer = {
            loaded: false,
            load: jest.fn().mockImplementation(async () => { buffer.loaded = true; }),
            dispose: jest.fn(),
        };
        return buffer;
    }),
}));
jest.mock('./global', () => ({
    delay: { input: {}, setColour: jest.fn(), feedback: { rampTo: jest.fn() }, wet: { rampTo: jest.fn() }, delayTime: { rampTo: jest.fn() } },
    chorus: { wet: { rampTo: jest.fn() }, effect: { depth: 0.5 } },
    distortion: { wet: { rampTo: jest.fn() } },
    reverb: { wet: { rampTo: jest.fn() }, size: { rampTo: jest.fn() } },
    resetEffects: jest.fn(),
}));
jest.mock('./utils', () => ({
    getSynthByType: jest.fn(() => ({
        connect: jest.fn(),
        on: jest.fn(),
        off: jest.fn(),
        kill: jest.fn(),
        mutate: jest.fn(),
        setParams: jest.fn(),
    })),
    formatMutationParams: (params: unknown) => params,
}));

export {};

const params = { n: 48, reverb: 0, delay: 0, pan: 0 };

test('global tune and reference FM ratio reach attack and mutation without rescaling legacy harm', () => {
    jest.isolateModules(() => {
        const sound = require('./sound').default;
        const { getSynthByType } = require('./utils');
        sound.on({ ...params, semitone: 12, harm: 3, op2ratio: 18.5 });
        const voice = getSynthByType.mock.results[0].value;
        expect(voice.on.mock.calls[0][0]).toMatchObject({ n: 60, harm: 18.5 });
        sound.mutate({ ...params, semitone: -12, harm: 3, op2ratio: 17.5 });
        expect(voice.mutate.mock.calls[0][0]).toMatchObject({ n: 36, harm: 17.5 });
        sound.mutate({ ...params, semitone: 0, harm: 3, op2ratio: 0 });
        expect(voice.mutate.mock.calls[1][0]).toMatchObject({ n: 48, harm: 3 });
    });
});

test('zero delay preserves direct sound and maximum delay remains below unity feedback', () => {
    jest.isolateModules(() => {
        const { delay } = require('./global');
        const sound = require('./sound').default;
        sound.mutate(params);
        expect(delay.wet.rampTo).toHaveBeenLastCalledWith(0, 0.05, undefined);
        sound.mutate({ ...params, delay: 1 });
        expect(delay.feedback.rampTo).toHaveBeenLastCalledWith(0.85, 0.05, undefined);
    });
});

test('turning off the drone leaves independently held notes playing', () => {
    jest.isolateModules(() => {
        const sound = require('./sound').default;
        const { getSynthByType } = require('./utils');
        sound.on({ ...params, amp: 1 });
        sound.noteOn('held', 60, 1);
        const [drone, note] = getSynthByType.mock.results.map((result: any) => result.value);
        sound.stopDrone();
        expect(drone.off).toHaveBeenCalledTimes(1);
        expect(note.off).not.toHaveBeenCalled();
        expect(sound.noteOff('held')).toBe(true);
    });
});

test('independent delay time, feedback, chorus and distortion reset to legacy settings', () => {
    jest.isolateModules(() => {
        const { delay, chorus, distortion } = require('./global');
        const sound = require('./sound').default;
        sound.mutate({ ...params, delay: 0.4, dfb: 0, dtime: 1350, chorus: 0.6, chdepth: 0, distWet: 0.3 });
        expect(delay.feedback.rampTo).toHaveBeenLastCalledWith(0, 0.05, undefined);
        expect(delay.delayTime.rampTo).toHaveBeenLastCalledWith(1.35, 0.05, undefined);
        expect(chorus.wet.rampTo).toHaveBeenLastCalledWith(0.6, 0.05, undefined);
        expect(chorus.effect.depth).toBe(0);
        expect(distortion.wet.rampTo).toHaveBeenLastCalledWith(0.3, 0.05, undefined);
        sound.mutate({ ...params, delay: 1 });
        expect(delay.feedback.rampTo).toHaveBeenLastCalledWith(0.85, 0.05, undefined);
        expect(delay.delayTime.rampTo).toHaveBeenLastCalledWith('4n', 0.05, undefined);
        expect(distortion.wet.rampTo).toHaveBeenLastCalledWith(0, 0.05, undefined);
        expect(chorus.wet.rampTo).toHaveBeenLastCalledWith(0, 0.05, undefined);
    });
});

test('initialization and FM playback do not load a remote sample', () => {
    jest.isolateModules(() => {
        const { ToneAudioBuffer } = require('tone');
        const { getSynthByType } = require('./utils');
        const sound = require('./sound').default;
        expect(ToneAudioBuffer).toHaveBeenCalledWith();
        sound.setType('fm');
        sound.on(params);
        expect(getSynthByType).toHaveBeenCalledWith('fm', params, expect.anything());
        const buffer = ToneAudioBuffer.mock.results[0].value;
        expect(buffer.load).not.toHaveBeenCalled();
        sound.off();
    });
});

test('granular playback waits for its sample', async () => {
    let sound: any;
    let getSynthByType: jest.Mock;
    jest.isolateModules(() => {
        sound = require('./sound').default;
        getSynthByType = require('./utils').getSynthByType;
    });
    sound.setType('granular');
    sound.on(params);
    expect(getSynthByType!).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(getSynthByType!).toHaveBeenCalledWith('granular', params, expect.anything());
    sound.off();
});

test('stopping while a sample loads prevents late playback', async () => {
    let sound: any;
    let getSynthByType: jest.Mock;
    jest.isolateModules(() => {
        sound = require('./sound').default;
        getSynthByType = require('./utils').getSynthByType;
    });
    sound.setType('granular');
    sound.on(params);
    sound.off();
    await Promise.resolve();
    await Promise.resolve();
    expect(getSynthByType!).not.toHaveBeenCalled();
});

test('reselecting the loaded sample supersedes an in-flight selection', async () => {
    let sound: any;
    let ToneAudioBuffer: jest.Mock;
    let getSynthByType: jest.Mock;
    jest.isolateModules(() => {
        sound = require('./sound').default;
        ToneAudioBuffer = require('tone').ToneAudioBuffer;
        getSynthByType = require('./utils').getSynthByType;
    });
    await sound.setBuffer('first.wav');
    const firstBuffer = ToneAudioBuffer!.mock.results[1].value;
    let finishLoading: () => void = () => {};
    ToneAudioBuffer!.mockImplementationOnce(() => {
        const buffer = {
            loaded: false,
            load: jest.fn(() => new Promise<void>(resolve => {
                finishLoading = () => { buffer.loaded = true; resolve(); };
            })),
            dispose: jest.fn(),
        };
        return buffer;
    });
    const pending = sound.setBuffer('second.wav');
    await sound.setBuffer('first.wav');
    finishLoading();
    await pending;
    sound.setType('granular');
    sound.on(params);
    expect(getSynthByType!).toHaveBeenCalledWith('granular', params, firstBuffer);
    sound.off();
});

test('reports a sample load failure and clears it on a successful retry', async () => {
    let sound: any;
    let ToneAudioBuffer: jest.Mock;
    jest.isolateModules(() => {
        sound = require('./sound').default;
        ToneAudioBuffer = require('tone').ToneAudioBuffer;
    });
    const report = jest.fn();
    sound.setSampleErrorHandler(report);
    ToneAudioBuffer!.mockImplementationOnce(() => ({
        loaded: false,
        load: jest.fn().mockRejectedValue(new Error('unavailable')),
        dispose: jest.fn(),
    }));
    await sound.setBuffer('missing.wav');
    expect(report).toHaveBeenLastCalledWith(true);
    await sound.setBuffer('available.wav');
    expect(report).toHaveBeenLastCalledWith(false);
});

function setup() {
    let sound: any;
    let getSynthByType: jest.Mock;
    let ToneAudioBuffer: jest.Mock;
    let immediate: jest.Mock;
    jest.isolateModules(() => {
        sound = require('./sound').default;
        getSynthByType = require('./utils').getSynthByType;
        ToneAudioBuffer = require('tone').ToneAudioBuffer;
        immediate = require('tone').immediate;
    });
    return { sound, getSynthByType: getSynthByType!, ToneAudioBuffer: ToneAudioBuffer!, immediate: immediate! };
}

function deferBuffer(ToneAudioBuffer: jest.Mock) {
    let finish: () => void = () => {};
    ToneAudioBuffer.mockImplementationOnce(() => {
        const buffer = {
            loaded: false,
            load: jest.fn(() => new Promise<void>(resolve => {
                finish = () => { buffer.loaded = true; resolve(); };
            })),
            dispose: jest.fn(),
        };
        return buffer;
    });
    return () => finish();
}

test('mutations during initial sample loading resume with the latest complete parameters', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular');
    const loading = sound.setBuffer('initial.wav');
    sound.on(params);
    const latest = { ...params, n: 72, oct: 6, begin: 0.2, end: 0.8 };
    sound.mutate(latest);
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenLastCalledWith('granular', latest, expect.anything());
    expect(getSynthByType.mock.results[0].value.on).toHaveBeenCalledWith(latest, 0.05);
    sound.off();
});

test('sample replacement resumes the latest mutation and releases the previous player', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    await sound.setBuffer('original.wav');
    sound.setType('granular');
    sound.on(params);
    const oldSynth = getSynthByType.mock.results[0].value;
    const finish = deferBuffer(ToneAudioBuffer);
    const loading = sound.setBuffer('replacement.wav');
    const latest = { ...params, n: 67, rate: 2 };
    sound.mutate(latest);
    finish();
    await loading;
    expect(oldSynth.off).toHaveBeenCalledWith(0);
    expect(getSynthByType).toHaveBeenLastCalledWith('granular', latest, expect.anything());
    sound.off();
});

test('stopping a replacement load releases the player and does not resume it', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    await sound.setBuffer('original.wav');
    sound.setType('granular');
    sound.on(params);
    const finish = deferBuffer(ToneAudioBuffer);
    const loading = sound.setBuffer('replacement.wav');
    sound.mutate({ ...params, n: 72 });
    sound.off();
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenCalledTimes(1);
});

test('changing type while playing releases the old synth and starts the new type with mapped parameters', () => {
    const { sound, getSynthByType } = setup();
    sound.on(params);
    const oldSynth = getSynthByType.mock.results[0].value;
    const mapped = { ...params, n: 64, depth: 0.7, rate: 0.4 };
    sound.setType('subtractive', mapped);
    expect(oldSynth.off).toHaveBeenCalledTimes(1);
    expect(getSynthByType).toHaveBeenLastCalledWith('subtractive', mapped, expect.anything());
    expect(getSynthByType.mock.results[1].value.on).toHaveBeenCalledWith(mapped, 0.05);
    sound.setType('subtractive', { ...mapped, n: 65 });
    expect(getSynthByType).toHaveBeenCalledTimes(2);
    sound.setType('fm');
    expect(getSynthByType).toHaveBeenLastCalledWith('fm', { ...mapped, n: 65 }, expect.anything());
    sound.off();
});

test('changing away from a loading sample starts once and its completion cannot restart playback', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular');
    const loading = sound.setBuffer('pending.wav');
    sound.on(params);
    const mapped = { ...params, n: 60, modi: 3 };
    sound.setType('fm', mapped);
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    expect(getSynthByType).toHaveBeenLastCalledWith('fm', mapped, expect.anything());
    sound.off();
});

test('selecting a type while stopped does not start audio', () => {
    const { sound, getSynthByType } = setup();
    sound.setType('subtractive', { ...params, n: 60 });
    expect(getSynthByType).not.toHaveBeenCalled();
});

test('collapse retains its terminal parameters across sample replacement', async () => {
    const { sound, getSynthByType } = setup();
    await sound.setBuffer('original.wav');
    sound.setType('granular');
    const target = { ...params, n: 72, oct: 6, overlap: 0, begin: 0.3, end: 0.7 };
    sound.collapse(params, target, 0.5);
    const collapsed = getSynthByType.mock.results[0].value;
    expect(collapsed.mutate).toHaveBeenCalledWith(target, 0.1, 0.5);
    expect(collapsed.setParams).toHaveBeenCalledWith({ oct: 6 });
    await sound.setBuffer('replacement.wav');
    expect(getSynthByType).toHaveBeenLastCalledWith('granular', target, expect.anything());
    sound.off();
});

test('a newer mutation supersedes a pending collapse while loading', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular');
    const loading = sound.setBuffer('pending.wav');
    sound.collapse(params, { ...params, n: 72 }, 0.5);
    const latest = { ...params, n: 65, begin: 0.4 };
    sound.mutate(latest);
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenLastCalledWith('granular', latest, expect.anything());
    sound.off();
});

test('switching a playing oscillator to granular releases it while waiting for the latest parameters', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    sound.on(params);
    const oldSynth = getSynthByType.mock.results[0].value;
    const finish = deferBuffer(ToneAudioBuffer);
    const loading = sound.setBuffer('pending.wav');
    sound.setType('granular', { ...params, begin: 0.1 });
    expect(oldSynth.off).toHaveBeenCalledTimes(1);
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    const latest = { ...params, n: 70, begin: 0.4, end: 0.9 };
    sound.mutate(latest);
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenLastCalledWith('granular', latest, expect.anything());
    sound.off();
});

test('collapse queued during sample loading keeps its terminal state for the next type', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular');
    const loading = sound.setBuffer('pending.wav');
    const target = { ...params, n: 75, begin: 0.6, end: 0.9 };
    sound.collapse(params, target, 0.5);
    finish();
    await loading;
    expect(getSynthByType.mock.results[0].value.mutate).toHaveBeenCalledWith(target, 0.1, 0.5);
    sound.setType('fm');
    expect(getSynthByType).toHaveBeenLastCalledWith('fm', target, expect.anything());
    sound.off();
});

const performanceParams = { ...params, n: 36, oct: 5, amp: 0.8, a: 0.1, r: 0.3 };

test('two held keys form a chord with independent release and normalized velocity applied once', () => {
    const { sound, getSynthByType } = setup();
    sound.mutate(performanceParams);
    expect(sound.noteOn('screen:60', 60, 0.5)).toBe(true);
    sound.noteOn('midi:64', 64, 1);
    const [first, second] = getSynthByType.mock.results.map(result => result.value);
    expect(first.on).toHaveBeenCalledWith({ ...performanceParams, n: 60, amp: 1, vol: 1 }, 0.05);
    expect(second.on).toHaveBeenCalledWith({ ...performanceParams, n: 64, amp: 1, vol: 1 }, 0.05);
    expect(first.mutate).toHaveBeenCalledWith({ amp: 0.4 }, 0.05, 0);
    expect(second.mutate).toHaveBeenCalledWith({ amp: 0.8 }, 0.05, 0);
    sound.noteOff('screen:60');
    expect(first.off).toHaveBeenCalledTimes(1);
    expect(second.off).not.toHaveBeenCalled();
    sound.allNotesOff();
    expect(second.kill).toHaveBeenCalledTimes(1);
});

test('same pitch on different sources remains independent after pitch and octave modulation', () => {
    const { sound, getSynthByType } = setup();
    sound.mutate(performanceParams);
    sound.noteOn('screen:60', 60, 0.5);
    sound.noteOn('midi:60', 60, 1);
    const [first, second] = getSynthByType.mock.results.map(result => result.value);
    const latest = { ...performanceParams, n: 48, oct: 6, amp: 0.6, a: 0.2 };
    sound.mutate(latest, 0.2);
    expect(first.setParams).toHaveBeenCalledWith({ oct: 6 });
    expect(second.setParams).toHaveBeenCalledWith({ oct: 6 });
    expect(first.mutate).toHaveBeenLastCalledWith({ ...latest, n: 72, amp: 0.3 }, 0.05, 0.2);
    expect(second.mutate).toHaveBeenLastCalledWith({ ...latest, n: 72 }, 0.05, 0.2);
    expect(sound.noteOff('screen:72')).toBe(false);
    expect(sound.noteOff('screen:60')).toBe(true);
    expect(first.off).toHaveBeenCalledTimes(1);
    expect(second.off).not.toHaveBeenCalled();
    sound.off();
});

test('release is controlled only by noteOff: the caller owns sustain', () => {
    const { sound, getSynthByType } = setup();
    sound.mutate(performanceParams);
    sound.noteOn('pedal-held', 60, 1);
    const voice = getSynthByType.mock.results[0].value;
    sound.mutate({ ...performanceParams, s: 1 });
    expect(voice.off).not.toHaveBeenCalled();
    sound.noteOff('pedal-held');
    sound.noteOff('pedal-held');
    expect(voice.off).toHaveBeenCalledTimes(1);
});

test('the ninth held key steals the oldest voice deterministically', () => {
    const { sound, getSynthByType } = setup();
    sound.mutate(performanceParams);
    for (let i = 0; i < 8; i++) sound.noteOn(`key:${i}`, 60 + i, 1);
    const voices = getSynthByType.mock.results.map(result => result.value);
    expect(voices.every(voice => voice.off.mock.calls.length === 0)).toBe(true);
    sound.noteOn('key:8', 68, 1);
    expect(voices[0].off).toHaveBeenCalledTimes(1);
    expect(voices.slice(1).every(voice => voice.off.mock.calls.length === 0)).toBe(true);
    expect(sound.noteOff('key:0')).toBe(false);
    sound.allNotesOff();
    expect(getSynthByType.mock.results.every(result => result.value.kill.mock.calls.length === 1)).toBe(true);
});

test('retriggering an id replaces it and resets its allocation order', () => {
    const { sound, getSynthByType } = setup();
    sound.noteOn('a', 60, 1);
    sound.noteOn('b', 60, 1);
    sound.noteOn('a', 62, 1);
    for (let i = 0; i < 7; i++) sound.noteOn(`extra:${i}`, 70 + i, 1);
    expect(getSynthByType.mock.results[0].value.off).toHaveBeenCalledTimes(1);
    expect(getSynthByType.mock.results[1].value.off).toHaveBeenCalledTimes(1);
    expect(getSynthByType.mock.results[2].value.off).not.toHaveBeenCalled();
    sound.off();
});

test('invalid inputs do not allocate or release voices and zero velocity releases a valid id', () => {
    const { sound, getSynthByType } = setup();
    sound.noteOn('valid', 60, 1);
    const invalid = [
        ['', 60, 1], [' ', 60, 1], [null, 60, 1], [12, 60, 1],
        ['valid', -1, 1], ['valid', 128, 1], ['valid', 60.5, 1],
        ['valid', NaN, 1], ['valid', Infinity, 1], ['valid', '60', 1],
        ['valid', 60, -1], ['valid', 60, 1.1], ['valid', 60, NaN],
        ['valid', 60, Infinity], ['valid', 60, '1'],
    ];
    invalid.forEach(args => expect(sound.noteOn(...args)).toBe(false));
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    const voice = getSynthByType.mock.results[0].value;
    expect(voice.off).not.toHaveBeenCalled();
    sound.noteOn('valid', 60, 0);
    expect(voice.off).toHaveBeenCalledTimes(1);
});

test('type changes rebuild held notes with complete mapping and original velocities', () => {
    const { sound, getSynthByType } = setup();
    sound.mutate(performanceParams);
    sound.noteOn('a', 60, 0.5);
    sound.noteOn('b', 64, 1);
    const old = getSynthByType.mock.results.map(result => result.value);
    const mapped = { ...performanceParams, n: 43, oct: 4, depth: 0.6, rate: 0.7 };
    sound.setType('subtractive', mapped);
    expect(old.every(voice => voice.off.mock.calls.length === 1)).toBe(true);
    expect(getSynthByType).toHaveBeenNthCalledWith(3, 'subtractive', { ...mapped, n: 67, amp: 1, vol: 1 }, expect.anything());
    expect(getSynthByType).toHaveBeenNthCalledWith(4, 'subtractive', { ...mapped, n: 71, amp: 1, vol: 1 }, expect.anything());
    expect(getSynthByType.mock.results[2].value.mutate).toHaveBeenCalledWith({ amp: 0.4 }, 0.05, 0);
    sound.noteOff('a');
    expect(getSynthByType.mock.results[2].value.off).toHaveBeenCalledTimes(1);
    sound.off();
});

test('granular loading queues by id, cancels released keys and uses the latest mapping', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular', performanceParams);
    const loading = sound.setBuffer('chord.wav');
    sound.noteOn('released', 60, 1);
    sound.noteOn('held', 64, 0.5);
    sound.noteOff('released');
    sound.mutate({ ...performanceParams, n: 48, begin: 0.2 });
    expect(getSynthByType).not.toHaveBeenCalled();
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    expect(getSynthByType.mock.calls[0][1]).toMatchObject({ n: 76, begin: 0.2 });
    sound.off();
});

test.each(['off', 'allNotesOff'])('%s clears drone and queued keys without late sample playback', async method => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    sound.on(performanceParams);
    sound.noteOn('a', 60, 1);
    const active = getSynthByType.mock.results.map(result => result.value);
    const finish = deferBuffer(ToneAudioBuffer);
    const loading = sound.setBuffer('pending-chord.wav');
    sound.setType('granular', performanceParams);
    sound.noteOn('b', 64, 1);
    sound[method]();
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenCalledTimes(2);
    expect(active.every(voice => voice.off.mock.calls.length === 1)).toBe(true);
    sound.setType('fm', performanceParams);
    expect(getSynthByType).toHaveBeenCalledTimes(2);
});

test('switching away from granular loading rebuilds held keys once without late duplicates', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular', performanceParams);
    const loading = sound.setBuffer('pending-chord.wav');
    sound.noteOn('a', 60, 1);
    sound.noteOn('b', 64, 1);
    sound.noteOff('a');
    sound.setType('fm', { ...performanceParams, n: 38 });
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    expect(getSynthByType.mock.calls[0][1].n).toBe(66);
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    sound.off();
});

test('replacing a granular sample releases old voices and rebuilds only keys still held', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    await sound.setBuffer('first-chord.wav');
    sound.setType('granular', performanceParams);
    sound.noteOn('a', 60, 1);
    sound.noteOn('b', 64, 1);
    const old = getSynthByType.mock.results.map(result => result.value);
    const finish = deferBuffer(ToneAudioBuffer);
    const loading = sound.setBuffer('next-chord.wav');
    sound.noteOff('a');
    sound.mutate({ ...performanceParams, n: 41 });
    finish();
    await loading;
    expect(old.every(voice => voice.off.mock.calls.length === 1)).toBe(true);
    expect(getSynthByType).toHaveBeenCalledTimes(3);
    expect(getSynthByType.mock.calls[2][1].n).toBe(69);
    sound.off();
});

test('idle measurement starts one mapped voice at the voiceParams pitch baseline', () => {
    const { sound, getSynthByType } = setup();
    expect(sound.startMeasurement(performanceParams)).toBe(true);
    const voice = getSynthByType.mock.results[0].value;
    expect(voice.on).toHaveBeenCalledWith({ ...performanceParams, amp: 1, vol: 1 }, 0.05);
    sound.mutate({ ...performanceParams, n: 48 });
    expect(voice.mutate).toHaveBeenLastCalledWith({ ...performanceParams, n: 48 }, 0.05, 0.05);
    expect(sound.startMeasurement(performanceParams)).toBe(false);
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    sound.stopMeasurement();
    sound.stopMeasurement();
    expect(voice.off).toHaveBeenCalledTimes(1);
});

test.each(['key', 'drone'])('measurement reuses an active %s and ending leaves it sounding', source => {
    const { sound, getSynthByType } = setup();
    if (source === 'key') sound.noteOn('held', 60, 0.5);
    else sound.on(performanceParams);
    const voice = getSynthByType.mock.results[0].value;
    expect(sound.startMeasurement(performanceParams)).toBe(false);
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    sound.stopMeasurement();
    expect(voice.off).not.toHaveBeenCalled();
    expect(voice.kill).not.toHaveBeenCalled();
    expect(voice.mutate).toHaveBeenCalled();
});

test('real notes take over a measurement voice while retaining eight independent keys', () => {
    const { sound, getSynthByType } = setup();
    sound.startMeasurement(performanceParams);
    const automatic = getSynthByType.mock.results[0].value;
    sound.noteOn('', 60, 1);
    sound.noteOn('zero', 60, 0);
    expect(automatic.off).not.toHaveBeenCalled();
    for (let i = 0; i < 8; i++) sound.noteOn(`key:${i}`, 60 + i, 1);
    expect(automatic.off).toHaveBeenCalledTimes(1);
    sound.stopMeasurement();
    expect(getSynthByType.mock.results.slice(1).every(result =>
        result.value.off.mock.calls.length === 0)).toBe(true);
    sound.noteOn('ninth', 68, 1);
    expect(getSynthByType.mock.results[1].value.off).toHaveBeenCalledTimes(1);
    sound.allNotesOff();
});

test.each(['before', 'during'])('measurement resumes when a key played %s it is released', async timing => {
    const { sound, getSynthByType } = setup();
    if (timing === 'before') sound.noteOn('key', 60, 1);
    sound.startMeasurement(performanceParams);
    if (timing === 'during') sound.noteOn('key', 60, 1);
    sound.mutate({ ...performanceParams, n: 45 });
    sound.noteOff('key');
    const previousCount = getSynthByType.mock.calls.length;
    await Promise.resolve();
    expect(getSynthByType).toHaveBeenCalledTimes(previousCount + 1);
    expect(getSynthByType.mock.calls[previousCount][1].n).toBe(45);
    const resumed = getSynthByType.mock.results[previousCount].value;
    sound.stopMeasurement();
    expect(resumed.off).toHaveBeenCalledTimes(1);
});

test('replacing a latched key in one event never creates a transient measurement voice', async () => {
    const { sound, getSynthByType } = setup();
    sound.noteOn('old', 60, 1);
    sound.startMeasurement(performanceParams);
    sound.noteOff('old');
    sound.noteOn('new', 62, 1);
    await Promise.resolve();
    expect(getSynthByType).toHaveBeenCalledTimes(2);
    sound.stopMeasurement();
    expect(getSynthByType.mock.results[1].value.off).not.toHaveBeenCalled();
    sound.allNotesOff();
});

test('measurement schedules a complete ramp and progress never replaces it', async () => {
    const { sound, getSynthByType } = setup();
    const end = { ...performanceParams, n: 48 };
    sound.startMeasurement(performanceParams);
    sound.updateMeasurement(performanceParams, end, 5);
    const automatic = getSynthByType.mock.results[0].value;
    expect(automatic.mutate).toHaveBeenLastCalledWith(end, 0.05, 4.95);
    const calls = automatic.mutate.mock.calls.length;
    const current = { ...performanceParams, n: 42 };
    sound.updateMeasurement(current);
    expect(automatic.mutate).toHaveBeenCalledTimes(calls);
    sound.noteOn('temporary', 60, 0.5);
    const key = getSynthByType.mock.results[1].value;
    expect(key.on).toHaveBeenCalledWith({ ...current, n: 66, amp: 1, vol: 1 }, 0.05);
    expect(key.mutate).toHaveBeenLastCalledWith({ ...end, n: 72, amp: 0.4 }, 0.05, 4.95);
    sound.noteOff('temporary');
    await Promise.resolve();
    const resumed = getSynthByType.mock.results[2].value;
    expect(resumed.mutate).toHaveBeenLastCalledWith(end, 0.05, 4.95);
    sound.updateMeasurement(end, performanceParams, 1, 0.3);
    expect(resumed.mutate).toHaveBeenLastCalledWith(performanceParams, 0.3, 1);
    sound.stopMeasurement();
});

test('panic prevents both progress and the reset phase from scheduling late audio', () => {
    const { sound, getSynthByType } = setup();
    const end = { ...performanceParams, n: 48 };
    sound.startMeasurement(performanceParams);
    sound.updateMeasurement(performanceParams, end, 5);
    const voice = getSynthByType.mock.results[0].value;
    const calls = voice.mutate.mock.calls.length;
    sound.allNotesOff();
    sound.updateMeasurement(end);
    sound.updateMeasurement(end, performanceParams, 1, 0.3);
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    expect(voice.mutate).toHaveBeenCalledTimes(calls);
    expect(voice.kill).toHaveBeenCalledTimes(1);
});

test('rebuilding a playing drone keeps the remaining measurement ramp', () => {
    const { sound, getSynthByType, immediate } = setup();
    sound.on(performanceParams);
    sound.startMeasurement(performanceParams);
    const end = { ...performanceParams, n: 48 };
    sound.updateMeasurement(performanceParams, end, 5);
    immediate.mockReturnValue(2);
    const current = { ...performanceParams, n: 40.8 };
    sound.updateMeasurement(current);
    sound.setType('subtractive', current);
    const rebuilt = getSynthByType.mock.results[1].value;
    expect(rebuilt.on).toHaveBeenCalledWith(current, 2.05);
    expect(rebuilt.mutate).toHaveBeenLastCalledWith(end, 2.05, 2.95);
    sound.stopMeasurement();
    expect(rebuilt.off).not.toHaveBeenCalled();
    sound.allNotesOff();
});

test('granular handoff retains the absolute pitch and detune deadline', async () => {
    const { sound, getSynthByType, immediate } = setup();
    await sound.setBuffer('measurement-pitch.wav');
    const start = { ...performanceParams, detune: 0 };
    const end = { ...start, n: 48, detune: 120 };
    sound.setType('granular', start);
    sound.startMeasurement(start);
    sound.updateMeasurement(start, end, 5);
    immediate.mockReturnValue(0.25);
    sound.updateMeasurement({ ...start, n: 42, detune: 60 });
    sound.noteOn('temporary', 60, 1);
    const key = getSynthByType.mock.results[1].value;
    expect(key.mutate).toHaveBeenLastCalledWith({ n: 72, detune: 120 }, 0.3, 2);
    immediate.mockReturnValue(1);
    sound.noteOff('temporary');
    await Promise.resolve();
    const resumed = getSynthByType.mock.results[2].value;
    expect(resumed.mutate).toHaveBeenLastCalledWith({ n: 48, detune: 120 }, 1.05, 0);
    sound.stopMeasurement();
});

test.each(['stopMeasurement', 'allNotesOff', 'off'])('%s cancels a queued measurement resumption', async ending => {
    const { sound, getSynthByType } = setup();
    sound.noteOn('key', 60, 1);
    sound.startMeasurement(performanceParams);
    sound.noteOff('key');
    sound[ending]();
    await Promise.resolve();
    expect(getSynthByType).toHaveBeenCalledTimes(1);
});

test('panic kills a measurement immediately and subsequent mutations cannot revive it', () => {
    const { sound, getSynthByType } = setup();
    sound.startMeasurement(performanceParams);
    const voice = getSynthByType.mock.results[0].value;
    sound.allNotesOff();
    expect(voice.kill).toHaveBeenCalledTimes(1);
    sound.mutate({ ...performanceParams, n: 48 });
    sound.stopMeasurement();
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    expect(voice.mutate).toHaveBeenCalledTimes(1);
});

test('mode changes kill real sound voices and tails without late measurement revival', () => {
    jest.isolateModules(() => {
        const { configureStore } = require('@reduxjs/toolkit');
        const { audioMiddleware } = require('./audioMiddleware');
        const synthesis = require('./synthesisSlice');
        const data = require('../data/dataSlice');
        const quantum = require('../quantum/quantumSlice');
        const sound = require('./sound').default;
        const { getSynthByType } = require('./utils');
        const { resetEffects } = require('./global');
        const input = require('../performance/actions');
        const store = configureStore({
            reducer: {
                synthesis: synthesis.default, data: data.default, quantum: quantum.default,
                patching: require('../patching/patchingSlice').default,
            },
            middleware: (defaults: any) => defaults().concat(audioMiddleware),
        });
        store.dispatch(quantum.startMeasurement({
            id: 'shot', bits: [1], seconds: 2, reset: true,
            from: quantum.getQuantumDisplayVectors(store.getState()),
            rotations: quantum.getQuantumDisplayRotations(store.getState()),
        }));
        store.dispatch(input.noteOn({ id: 'held', note: 60, velocity: 1 }));
        store.dispatch(synthesis.play());
        store.dispatch(input.noteOn({ id: 'released', note: 64, velocity: 1 }));
        store.dispatch(input.noteOff('released'));
        const voices = getSynthByType.mock.results.map((result: any) => result.value);
        expect(voices).toHaveLength(4);
        expect(voices.every((voice: any) => voice.kill.mock.calls.length === 0)).toBe(true);
        store.dispatch(data.setMode('advanced'));
        expect(voices.every((voice: any) => voice.kill.mock.calls.length === 1)).toBe(true);
        expect(sound.noteOff('held')).toBe(false);
        expect(resetEffects).toHaveBeenCalledTimes(1);
        store.dispatch(data.setMode('quantum'));
        store.dispatch(quantum.advanceMeasurement({ id: 'shot', progress: 1 }));
        store.dispatch(quantum.finishMeasurement('shot'));
        store.dispatch(quantum.advanceMeasurement({ id: 'shot:reset', progress: 1 }));
        store.dispatch(quantum.finishMeasurement('shot:reset'));
        expect(getSynthByType).toHaveBeenCalledTimes(4);
        expect(voices.every((voice: any) => voice.kill.mock.calls.length === 1)).toBe(true);
    });
});

test('a queued granular measurement starts once with the latest mapping after its sample loads', async () => {
    const { sound, getSynthByType, ToneAudioBuffer } = setup();
    const finish = deferBuffer(ToneAudioBuffer);
    sound.setType('granular', performanceParams);
    const loading = sound.setBuffer('measurement.wav');
    sound.startMeasurement(performanceParams);
    sound.mutate({ ...performanceParams, n: 48 });
    finish();
    await loading;
    expect(getSynthByType).toHaveBeenCalledTimes(1);
    expect(getSynthByType.mock.calls[0][1].n).toBe(48);
    sound.stopMeasurement();
    expect(getSynthByType.mock.results[0].value.off).toHaveBeenCalledTimes(1);
});

test.each(['stopMeasurement', 'allNotesOff', 'takeover'])(
    '%s prevents a pending granular measurement from playing late', async ending => {
        const { sound, getSynthByType, ToneAudioBuffer } = setup();
        const finish = deferBuffer(ToneAudioBuffer);
        sound.setType('granular', performanceParams);
        const loading = sound.setBuffer('measurement.wav');
        sound.startMeasurement(performanceParams);
        sound.mutate({ ...performanceParams, n: 48 });
        expect(getSynthByType).not.toHaveBeenCalled();
        if (ending === 'takeover') sound.noteOn('held', 60, 1);
        else sound[ending]();
        finish();
        await loading;
        if (ending === 'takeover') {
            expect(getSynthByType).toHaveBeenCalledTimes(1);
            expect(getSynthByType.mock.calls[0][1].n).toBe(72);
            sound.stopMeasurement();
            expect(getSynthByType.mock.results[0].value.off).not.toHaveBeenCalled();
        } else expect(getSynthByType).not.toHaveBeenCalled();
        sound.off();
    }
);
