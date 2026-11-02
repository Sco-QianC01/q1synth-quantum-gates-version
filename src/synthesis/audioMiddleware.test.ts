jest.mock('./sound', () => ({
    __esModule: true,
    default: {
        on: jest.fn(),
        off: jest.fn(),
        mutate: jest.fn(),
        collapse: jest.fn(),
        setType: jest.fn(),
        setBuffer: jest.fn(),
        setSampleErrorHandler: jest.fn(),
    },
}));

jest.mock('./global', () => ({
    gain: { gain: { rampTo: jest.fn() } },
}));

import { configureStore } from '@reduxjs/toolkit';
import { audioMiddleware } from './audioMiddleware';
import { applyLegacyGates } from './legacyGates';
import { formatSynthParams } from './mapping';
import sound from './sound';
import reducer, {
    addGate, collapseSynth, loadState, play, setParam, setQubit, setSample,
    setSynth, setMeasureTime, stop,
} from './synthesisSlice';

const makeStore = () => configureStore({
    reducer: { synthesis: reducer },
    middleware: getDefaultMiddleware => getDefaultMiddleware().concat(audioMiddleware),
});

beforeEach(() => {
    jest.clearAllMocks();
});

test('audio commands use the current state and gate sequence', () => {
    const store = makeStore();
    store.dispatch(setQubit({ x: 0.2, y: 0.3, z: 0.4 }));
    expect(sound.mutate).toHaveBeenCalledTimes(1);
    store.dispatch(addGate('H'));
    store.dispatch(play());
    const state = store.getState().synthesis;
    expect(sound.on).toHaveBeenCalledWith(
        formatSynthParams(state.params, applyLegacyGates(state.qubit, state.gates))
    );
    store.dispatch(collapseSynth({ x: 1, y: 0, z: 0 }));
    expect(sound.collapse).toHaveBeenCalledTimes(1);
    store.dispatch(stop());
    expect(sound.off).toHaveBeenCalledTimes(1);
});

test('audio reacts to valid synth, parameter, sample, and legacy preset actions', () => {
    const store = makeStore();
    store.dispatch(setSynth('granular'));
    expect(sound.setType).toHaveBeenCalledWith('granular');
    store.dispatch(setParam({ id: 'rate', valuesI: 0, value: 0.4 }));
    expect(sound.mutate).toHaveBeenCalled();
    store.dispatch(setSample(1));
    expect(sound.setBuffer).toHaveBeenCalledWith(store.getState().synthesis.samples[1]);

    store.dispatch(addGate('X'));
    const oldPreset: any = { ...store.getState().synthesis };
    delete oldPreset.gates;
    store.dispatch(loadState(oldPreset));
    expect(store.getState().synthesis.gates).toHaveLength(1);
    expect(sound.setType).toHaveBeenCalledTimes(2);
});

test('invalid external controls do not replace state or trigger audio', () => {
    const store = makeStore();
    const initial = store.getState().synthesis;
    store.dispatch(setQubit({ x: 0.2 } as any));
    store.dispatch(setSynth('invalid' as any));
    store.dispatch(setSample(-1));
    store.dispatch(setParam({ id: 'volume', valuesI: 0, value: Number.NaN }));
    expect(store.getState().synthesis).toBe(initial);
    expect(sound.mutate).not.toHaveBeenCalled();
    expect(sound.setType).not.toHaveBeenCalled();
    expect(sound.setBuffer).not.toHaveBeenCalled();
});

test('sample failures are reflected in state and can be cleared', () => {
    const store = makeStore();
    const register = sound.setSampleErrorHandler as jest.Mock;
    const handler = register.mock.calls[0][0];
    handler(true);
    expect(store.getState().synthesis.sampleError).toBe(true);
    handler(false);
    expect(store.getState().synthesis.sampleError).toBe(false);
});

test('invalid preset data and measurement duration do not enter the audio path', () => {
    const store = makeStore();
    const initial = store.getState().synthesis;
    const broken: any = {
        ...initial,
        synth: 'invalid',
        measureTime: Number.NaN,
        params: { ...initial.params, xParams: [{ id: 'n', values: [Number.NaN] }] },
    };
    store.dispatch(loadState(broken));
    store.dispatch(setMeasureTime(0));
    expect(store.getState().synthesis).toBe(initial);
    expect(sound.setType).not.toHaveBeenCalled();
    expect(sound.mutate).not.toHaveBeenCalled();
});

test('rejects malformed parameter groups even when the preset synth is valid', () => {
    const store = makeStore();
    const initial = store.getState().synthesis;
    const broken: any = {
        ...initial,
        params: { ...initial.params, xParams: [{ ...initial.params.xParams[0], values: [Number.NaN] }] },
    };
    store.dispatch(loadState(broken));
    expect(store.getState().synthesis).toBe(initial);
    expect(sound.mutate).not.toHaveBeenCalled();
});

test('restored gates have unique IDs and bounded values', () => {
    const store = makeStore();
    const initial = store.getState().synthesis;
    store.dispatch(loadState({
        ...initial,
        gates: [
            { id: 'one', gate: 'Rx', value: 4 },
            { id: 'one', gate: 'H', value: 0.5 },
            { id: '', gate: 'X', value: 0.5 },
        ],
    }));
    expect(store.getState().synthesis.gates).toEqual([{ id: 'one', gate: 'Rx', value: 1 }]);
});
