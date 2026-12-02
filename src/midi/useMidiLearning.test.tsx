import React from 'react';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import midi, { setActiveInput, setMidiStatus, setMidiMapping } from './midiSlice';
import quantum, { addQubit, getQuantumOutput, removeQubit } from '../quantum/quantumSlice';
import synthesis from '../synthesis/synthesisSlice';
import { useMidiLearning } from './useMidiLearning';
import type { MidiTarget } from './midiMappings';

jest.mock('webmidi', () => ({ WebMidi: {} }));

let api: ReturnType<typeof useMidiLearning>;
const onMeasure = jest.fn();
const onAudioStart = jest.fn();
function Harness() {
    api = useMidiLearning({ onMeasure, onAudioStart });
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
