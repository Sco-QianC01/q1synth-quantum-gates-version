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
        noteOn: jest.fn(), noteOff: jest.fn(), allNotesOff: jest.fn(),
        startMeasurement: jest.fn(), stopMeasurement: jest.fn(), updateMeasurement: jest.fn(),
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
import quantumReducer, {
    replaceProgram, setMeasurement, clearMeasurement, startMeasurement, advanceMeasurement,
    finishMeasurement, cancelMeasurement, getQuantumDisplayVectors, getQuantumDisplayRotations, getQuantumControlOutput,
} from '../quantum/quantumSlice';
import patchingReducer, { formatQuantumParams, setRoute } from '../patching/patchingSlice';
import dataReducer, { setMode } from '../data/dataSlice';
import { noteOn, noteOff, allNotesOff } from '../performance/actions';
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
    expect(sound.setType).toHaveBeenCalledWith('granular', expect.objectContaining({ rate: 0.25 }));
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

test('quantum measurements, routing and performance share the current joint output', () => {
    const store = configureStore({
        reducer: { synthesis: reducer, data: dataReducer, quantum: quantumReducer, patching: patchingReducer },
        middleware: defaults => defaults().concat(audioMiddleware),
    });
    store.dispatch(replaceProgram({
        qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }, { id: 'q1', theta: 0, phi: 0, lambda: 0 }],
        gates: [{ id: 'h', gate: 'H', target: 'q0' }, { id: 'cx', gate: 'CX', target: 'q1', control: 'q0' }],
    }));
    store.dispatch(setRoute({ param: 'pan', qubit: 'q0', component: 'x' }));
    store.dispatch(setParam({ id: 'pan', valuesI: 0, value: 0 }));
    store.dispatch(setParam({ id: 'pan', valuesI: 1, value: 1 }));
    expect(sound.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ pan: 0 }));
    store.dispatch(setMeasurement([1, 1]));
    expect(sound.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ n: 36 }), 5);
    store.dispatch(noteOn({ id: 'key:C', note: 60, velocity: 0.7 }));
    expect(sound.noteOn).toHaveBeenCalledWith('key:C', 60, 0.7);
    store.dispatch(noteOff('key:C'));
    expect(sound.noteOff).toHaveBeenCalledWith('key:C');
    store.dispatch(clearMeasurement());
    expect(sound.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ n: 43 }), 0.03);
    store.dispatch(allNotesOff());
    expect(sound.allNotesOff).toHaveBeenCalledTimes(1);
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
test('selecting the current engine preserves edited parameters and sounding voices', () => {
    const store = makeStore();
    store.dispatch(setParam({ id: 'reverb', valuesI: 0, value: 0.4 }));
    const previous = store.getState().synthesis;
    jest.clearAllMocks();
    store.dispatch(setSynth('fm'));
    expect(store.getState().synthesis).toBe(previous);
    expect(sound.setType).not.toHaveBeenCalled();
    expect(sound.mutate).not.toHaveBeenCalled();
});

test('switching engines keeps muted gain and edited effects in the audio command', () => {
    const store = makeStore();
    store.dispatch(setParam({ id: 'amp', valuesI: 0, value: 0 }));
    store.dispatch(setParam({ id: 'amp', valuesI: 1, value: 0 }));
    store.dispatch(setParam({ id: 'pan', valuesI: 0, value: 0.1 }));
    store.dispatch(setParam({ id: 'pan', valuesI: 1, value: 0.1 }));
    store.dispatch(noteOn({ id: 'held-key', note: 60, velocity: 0.7 }));
    jest.clearAllMocks();
    for (const synth of ['granular', 'subtractive', 'fm'] as const) {
        store.dispatch(setSynth(synth));
        expect(sound.setType).toHaveBeenLastCalledWith(synth, expect.objectContaining({ amp: 0, pan: -0.8 }));
    }
    expect(sound.allNotesOff).not.toHaveBeenCalled();
    expect(sound.noteOff).not.toHaveBeenCalled();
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

const makeQuantumStore = () => configureStore({
    reducer: { synthesis: reducer, data: dataReducer, quantum: quantumReducer, patching: patchingReducer },
    middleware: defaults => defaults().concat(audioMiddleware),
});

function measurement(store: ReturnType<typeof makeQuantumStore>, reset = false) {
    const root = store.getState();
    return startMeasurement({
        id: 'shot', bits: [1], from: getQuantumDisplayVectors(root),
        rotations: getQuantumDisplayRotations(root), seconds: 2, reset,
    });
}

test('an accepted idle transition starts audio once and stays continuous through reset', () => {
    const store = makeQuantumStore();
    store.dispatch(measurement(store, true));
    expect(sound.startMeasurement).toHaveBeenCalledTimes(1);
    const root = store.getState();
    expect(sound.startMeasurement).toHaveBeenCalledWith(formatQuantumParams(
        root.synthesis, root.patching, root.quantum.program, getQuantumControlOutput(root),
    ));
    store.dispatch(advanceMeasurement({ id: 'shot', progress: 0.5 }));
    store.dispatch(finishMeasurement('shot'));
    expect(store.getState().quantum.transition?.phase).toBe('resetting');
    expect(sound.startMeasurement).toHaveBeenCalledTimes(1);
    expect(sound.stopMeasurement).not.toHaveBeenCalled();
    store.dispatch(finishMeasurement('shot:reset'));
    expect(sound.stopMeasurement).toHaveBeenCalledTimes(1);
    expect(sound.off).not.toHaveBeenCalled();
    expect(sound.allNotesOff).not.toHaveBeenCalled();
});

test('animation frames cache the current values without restarting the scheduled audio sweep', () => {
    const store = makeQuantumStore();
    store.dispatch(measurement(store, true));
    expect(sound.updateMeasurement).toHaveBeenLastCalledWith(
        expect.objectContaining({ n: 48 }), expect.objectContaining({ n: 36 }), 2, 0,
    );
    jest.clearAllMocks();
    for (const progress of [0.1, 0.2, 0.5, 0.9]) {
        store.dispatch(advanceMeasurement({ id: 'shot', progress }));
    }
    expect(sound.mutate).not.toHaveBeenCalled();
    expect((sound.updateMeasurement as jest.Mock).mock.calls.every(call => call.length === 1)).toBe(true);
    store.dispatch(finishMeasurement('shot'));
    expect(sound.updateMeasurement).toHaveBeenLastCalledWith(
        expect.objectContaining({ n: 36 }), expect.objectContaining({ n: 48 }), 0.4, 0.3,
    );
});

test('a parameter edit retargets only the remaining measurement time', () => {
    const store = makeQuantumStore();
    store.dispatch(measurement(store));
    store.dispatch(advanceMeasurement({ id: 'shot', progress: 0.75 }));
    jest.clearAllMocks();
    store.dispatch(setParam({ id: 'pan', valuesI: 0, value: 0.2 }));
    expect(sound.updateMeasurement).toHaveBeenLastCalledWith(
        expect.anything(), expect.objectContaining({ n: 36 }), 0.5, 0,
    );
    jest.clearAllMocks();
    store.dispatch(noteOn({ id: 'key', note: 60, velocity: 1 }));
    expect(sound.mutate).not.toHaveBeenCalled();
    expect(sound.updateMeasurement).toHaveBeenCalledTimes(1);
    expect((sound.updateMeasurement as jest.Mock).mock.calls[0]).toHaveLength(1);
});

test('master volume updates the gain without replacing an active measurement glide', () => {
    const { gain } = require('./global');
    const store = makeQuantumStore();
    store.dispatch(measurement(store));
    jest.clearAllMocks();
    store.dispatch(setParam({ id: 'volume', valuesI: 0, value: 0.25 }));
    expect(gain.gain.rampTo).toHaveBeenCalledWith(1, 0.1);
    expect(sound.mutate).not.toHaveBeenCalled();
    expect(sound.updateMeasurement).not.toHaveBeenCalled();
    expect(sound.startMeasurement).not.toHaveBeenCalled();
});

test.each(['finish', 'cancel', 'restore', 'program', 'preset'])(
    '%s releases only the measurement voice', ending => {
        const store = makeQuantumStore();
        store.dispatch(noteOn({ id: 'held', note: 60, velocity: 1 }));
        store.dispatch(measurement(store));
        if (ending === 'finish') store.dispatch(finishMeasurement('shot'));
        if (ending === 'cancel') store.dispatch(cancelMeasurement('shot'));
        if (ending === 'restore') store.dispatch(clearMeasurement());
        if (ending === 'program') store.dispatch(replaceProgram(store.getState().quantum.program));
        if (ending === 'preset') store.dispatch(loadState(store.getState().synthesis));
        expect(sound.stopMeasurement).toHaveBeenCalledTimes(1);
        expect(sound.off).not.toHaveBeenCalled();
        expect(sound.noteOff).not.toHaveBeenCalled();
        expect(sound.allNotesOff).not.toHaveBeenCalled();
    }
);

test('changing mode clears all audio instead of only releasing the measurement voice', () => {
    const store = makeQuantumStore();
    store.dispatch(noteOn({ id: 'held', note: 60, velocity: 1 }));
    store.dispatch(measurement(store));
    store.dispatch(setMode('advanced'));
    expect(sound.allNotesOff).toHaveBeenCalledTimes(1);
    expect(sound.stopMeasurement).not.toHaveBeenCalled();
});

test('invalid and stale measurement actions never start or stop audio', () => {
    const store = makeQuantumStore();
    const invalid = measurement(store);
    store.dispatch(startMeasurement({ ...invalid.payload, seconds: NaN }));
    store.dispatch(advanceMeasurement({ id: 'old', progress: 1 }));
    store.dispatch(finishMeasurement('old'));
    expect(sound.startMeasurement).not.toHaveBeenCalled();
    expect(sound.mutate).not.toHaveBeenCalled();
    store.dispatch(measurement(store));
    jest.clearAllMocks();
    store.dispatch(measurement(store));
    store.dispatch(advanceMeasurement({ id: 'old', progress: 1 }));
    store.dispatch(advanceMeasurement({ id: 'shot', progress: NaN }));
    store.dispatch(cancelMeasurement('old'));
    store.dispatch(finishMeasurement('old'));
    expect(sound.startMeasurement).not.toHaveBeenCalled();
    expect(sound.stopMeasurement).not.toHaveBeenCalled();
    expect(sound.mutate).not.toHaveBeenCalled();
});

test('panic cannot revive audio on progress or reset, but a new measurement can start', () => {
    const store = makeQuantumStore();
    store.dispatch(measurement(store, true));
    store.dispatch(allNotesOff());
    expect(sound.allNotesOff).toHaveBeenCalledTimes(1);
    store.dispatch(advanceMeasurement({ id: 'shot', progress: 1 }));
    store.dispatch(finishMeasurement('shot'));
    store.dispatch(advanceMeasurement({ id: 'shot:reset', progress: 1 }));
    store.dispatch(finishMeasurement('shot:reset'));
    expect(sound.startMeasurement).toHaveBeenCalledTimes(1);
    store.dispatch(measurement(store));
    expect(sound.startMeasurement).toHaveBeenCalledTimes(2);
});
