jest.mock('tone', () => ({
    immediate: () => 0,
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
    delay: { feedback: { rampTo: jest.fn() } },
    reverb: { wet: { rampTo: jest.fn() } },
}));
jest.mock('./utils', () => ({
    getSynthByType: jest.fn(() => ({
        connect: jest.fn(),
        on: jest.fn(),
        off: jest.fn(),
        mutate: jest.fn(),
        setParams: jest.fn(),
    })),
    formatMutationParams: (params: unknown) => params,
}));

export {};

const params = { n: 48, reverb: 0, delay: 0, pan: 0 };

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
