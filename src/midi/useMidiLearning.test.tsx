import React from 'react';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import midi, { setActiveInput, setMidiStatus, setMidiMapping } from './midiSlice';
import quantum, { addQubit, getQuantumOutput, removeQubit } from '../quantum/quantumSlice';
import synthesis from '../synthesis/synthesisSlice';
import { useMidiLearning } from './useMidiLearning';
import { factoryProject, actiasPerformancePresets } from '../project/presets';
import { decodeProject } from '../project/project';
import { replaceMidiMappings } from './midiSlice';
import type { MidiTarget } from './midiMappings';

jest.mock('webmidi', () => ({ WebMidi: {} }));

let api: ReturnType<typeof useMidiLearning>;
const onDrone = jest.fn();
const onMeasure = jest.fn();
const onAudioStart = jest.fn();
function Harness() {
    api = useMidiLearning({ onMeasure, onDrone, onAudioStart });
    return null;
}
function setup() {
    const store = configureStore({ reducer: { midi, quantum, synthesis } });
    store.dispatch(setMidiStatus(true));
    store.dispatch(setActiveInput('one'));
    const view = render(<Provider store={store}><Harness /></Provider>);
    return { store, view };
}
function control(controller: number, value: number, channel = 1) {
    api.onControlChange({ controller, value, channel });
}
function learn(target: MidiTarget) { act(() => api.learn(target)); }
beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

function angleFrames() {
    let now = 0;
    let id = 0;
    const callbacks = new Map<number, FrameRequestCallback>();
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
        callbacks.set(++id, callback);
        return id;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(frame => { callbacks.delete(frame); });
    return (elapsed = 16) => act(() => {
        now += elapsed;
        const pending = Array.from(callbacks.values());
        callbacks.clear();
        pending.forEach(callback => callback(now));
    });
}

test('a 1,000-message angle burst uses the latest value in one frame and eases nearby reversals', () => {
    const frame = angleFrames();
    const { store } = setup();
    act(() => { store.dispatch(setMidiMapping({ target: 'theta', qubit: 'q0', controller: 21, channel: 1 })); });
    const z = () => getQuantumOutput(store.getState()).blochVectors[0].z;
    const at = (value: number) => Math.cos(value * Math.PI / 127);
    const updates = jest.fn();
    store.subscribe(updates);
    act(() => {
        control(21, 60);
        expect(z()).toBeCloseTo(at(60), 8);
        for (let i = 0; i < 1000; i++) control(21, i % 2 ? 62 : 61);
    });
    expect(updates).toHaveBeenCalledTimes(1);
    expect(api.values.get('1:21')).toBe(62);
    frame();
    expect(updates).toHaveBeenCalledTimes(2);
    expect(z()).toBeCloseTo(at(61.3), 8);
    act(() => control(21, 59));
    frame();
    expect(z()).toBeCloseTo(at(59.805), 8);
    frame();
    expect(z()).toBeCloseTo(at(59), 8);
    frame();
    expect(updates).toHaveBeenCalledTimes(4);
});

test('angles catch up after a dropped frame and never replay a retired device or cancelled queue', () => {
    const frame = angleFrames();
    const { store } = setup();
    act(() => { store.dispatch(setMidiMapping({ target: 'theta', qubit: 'q0', controller: 21, channel: 1 })); });
    const z = () => getQuantumOutput(store.getState()).blochVectors[0].z;
    act(() => { control(21, 60); control(21, 61); });
    frame(64);
    expect(z()).toBeCloseTo(Math.cos(61 * Math.PI / 127), 8);
    act(() => {
        control(21, 62); control(21, 127);
        store.dispatch(setActiveInput('two'));
    });
    frame();
    expect(z()).toBeCloseTo(Math.cos(62 * Math.PI / 127), 8);
    act(() => { control(21, 63); control(21, 127); api.cancel(); });
    frame();
    expect(z()).toBeCloseTo(Math.cos(63 * Math.PI / 127), 8);
});

test('learning consumes exactly one event, then uses fresh mappings even within one input burst', () => {
    const { store } = setup();
    learn({ target: 'theta', qubit: 'q0' });
    act(() => {
        control(21, 0, 2);
        expect(getQuantumOutput(store.getState()).blochVectors[0].z).toBe(1);
        control(21, 127, 2);
    });
    expect(api.target).toBeNull();
    expect(store.getState().midi.mappings).toEqual([
        { target: 'theta', qubit: 'q0', controller: 21, channel: 2 },
    ]);
    expect(getQuantumOutput(store.getState()).blochVectors[0].z).toBeCloseTo(-1, 8);
    act(() => control(21, 0, 1));
    expect(getQuantumOutput(store.getState()).blochVectors[0].z).toBeCloseTo(-1, 8);
    expect(onAudioStart).toHaveBeenCalledTimes(1);
});

test('measurement only triggers on a rising edge, including after cancelling learning or panic', () => {
    setup();
    learn({ target: 'measure' });
    act(() => {
        control(80, 127);
        control(80, 127);
        control(80, 100);
        control(80, 0);
        control(80, 127);
        control(80, 127);
    });
    expect(onMeasure).toHaveBeenCalledTimes(1);
    act(() => api.cancel());
    act(() => { control(80, 127); control(80, 100); });
    expect(onMeasure).toHaveBeenCalledTimes(1);
    act(() => { control(80, 0); control(80, 127); });
    expect(onMeasure).toHaveBeenCalledTimes(2);
});

test('CC64 stays reserved and a controller can drive two continuous destinations', () => {
    const { store } = setup();
    act(() => { store.dispatch(setMidiMapping({ target: 'volume', controller: 21, channel: 1 })); });
    learn({ target: 'theta', qubit: 'q0' });
    act(() => control(64, 127));
    expect(api.error).toBe('CC64 已用于延音');
    expect(api.target).toEqual({ target: 'theta', qubit: 'q0' });
    act(() => control(21, 127));
    expect(store.getState().midi.mappings).toEqual([
        { target: 'volume', controller: 21, channel: 1 },
        { target: 'theta', qubit: 'q0', controller: 21, channel: 1 },
    ]);
    expect(api.error).toBe('');
    act(() => control(21, 32));
    expect(store.getState().synthesis.params.globalParams[0].values).toEqual([32 / 127]);
    expect(getQuantumOutput(store.getState()).blochVectors[0].z).toBeCloseTo(Math.cos(32 * Math.PI / 127), 8);
});

test('device changes cancel pending learning while preserving saved mappings', () => {
    const { store } = setup();
    act(() => { store.dispatch(setMidiMapping({ target: 'volume', controller: 7, channel: 1 })); });
    learn({ target: 'theta', qubit: 'q0' });
    act(() => { store.dispatch(setActiveInput('two')); });
    expect(api.target).toBeNull();
    act(() => control(7, 0));
    expect(store.getState().synthesis.params.globalParams[0].values).toEqual([0]);
    expect(store.getState().midi.mappings).toHaveLength(1);
});

test('actual qubit deletion removes orphan mappings but a rejected last-qubit deletion keeps them', () => {
    const { store } = setup();
    act(() => { store.dispatch(setMidiMapping({ target: 'theta', qubit: 'q0', controller: 21, channel: 1 })); });
    act(() => { store.dispatch(removeQubit('q0')); });
    expect(store.getState().midi.mappings).toHaveLength(1);
    act(() => { store.dispatch(addQubit()); });
    learn({ target: 'phi', qubit: 'q0' });
    act(() => { store.dispatch(removeQubit('q0')); });
    expect(api.target).toBeNull();
    expect(store.getState().midi.mappings).toEqual([]);
});

test('disabled inputs cannot enter learning and retired callbacks cannot change state', () => {
    const { store, view } = setup();
    act(() => { store.dispatch(setMidiStatus(false)); });
    learn({ target: 'measure' });
    expect(api.target).toBeNull();
    expect(onAudioStart).not.toHaveBeenCalled();
    act(() => { store.dispatch(setMidiMapping({ target: 'measure', controller: 80, channel: 1 })); });
    const callback = api.onControlChange;
    view.unmount();
    act(() => callback({ controller: 80, value: 127, channel: 1 }));
    expect(onMeasure).not.toHaveBeenCalled();
});


test('reference CCs play both envelopes, volume, angles and edge-triggered actions after restore', () => {
    const frame = angleFrames();
    const { store } = setup();
    const project = factoryProject(actiasPerformancePresets[0], 0.4);
    act(() => { store.dispatch(replaceMidiMappings(decodeProject(JSON.stringify(project)).midiMappings)); });
    act(() => {
        for (let cc = 0; cc <= 8; cc++) control(cc, 20 + cc);
        control(10, 127, 2);
        for (const value of [63, 64, 127, 0, 127]) {
            control(9, value);
            control(10, value);
        }
        control(11, 76);
        control(12, 64);
        control(13, 127);
    });
    const params = Object.values(store.getState().synthesis.params).flat();
    ['volume', 'a', 'd', 's', 'r', 'moda', 'modd', 'mods', 'modr'].forEach((id, i) =>
        expect(params.find(param => param.id === id)?.values[0]).toBeCloseTo((20 + i) / 127));
    expect(store.getState().quantum.program.qubits[0].lambda).toBe(Math.PI);
    expect(getQuantumOutput(store.getState()).blochVectors[0].z).toBeCloseTo(Math.cos(76 * Math.PI / 127));
    expect(onDrone).toHaveBeenCalledTimes(2);
    expect(onMeasure).toHaveBeenCalledTimes(2);
    act(() => control(13, 64));
    frame();
    expect(store.getState().quantum.program.qubits[0].lambda).toBeCloseTo(64 / 127 * Math.PI);
    expect(getQuantumOutput(store.getState()).blochVectors[0].y).toBeGreaterThan(0.9);
});

test.each(actiasPerformancePresets)('preserves assigned targets and occupied reference CCs in $name', preset => {
    const custom = [{ target: 'volume' as const, controller: 10, channel: 1 }];
    const project = factoryProject(preset, 0.4, 1, custom);
    expect(project.midiMappings.filter(mapping => mapping.target === 'volume')).toEqual(custom);
    expect(project.midiMappings.some(mapping => mapping.target === 'drone')).toBe(false);
    expect(project.routes.every(route => ['theta', 'phi', 'lambda'].includes(route.component))).toBe(true);
});
