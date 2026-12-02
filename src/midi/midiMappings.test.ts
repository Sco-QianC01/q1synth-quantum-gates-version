import { configureStore } from '@reduxjs/toolkit';
import type { QuantumProgram } from '../quantum/model';
import quantumReducer, {
    getQuantumOutput, getQuantumDisplayVectors, getQuantumDisplayRotations, replaceProgram,
    setMeasurement, startMeasurement, finishMeasurement, setQubitRotation,
} from '../quantum/quantumSlice';
import synthesisReducer from '../synthesis/synthesisSlice';
import { applyMidiControl, isMidiMapping, mappingDestination, validateMidiMappings } from './midiMappings';
import type { MidiMapping } from './midiMappings';

const program: QuantumProgram = {
    qubits: [{ id: 'q:0', theta: Math.PI / 2, phi: 0.4, lambda: 0 }],
    gates: [],
};
const theta: MidiMapping = { target: 'theta', qubit: 'q:0', channel: 1, controller: 0 };
const phi: MidiMapping = { ...theta, target: 'phi', controller: 119 };
const volume: MidiMapping = { target: 'volume', controller: 7, channel: 16 };
const makeStore = () => {
    const store = configureStore({ reducer: { quantum: quantumReducer, synthesis: synthesisReducer } });
    store.dispatch(replaceProgram(program));
    return store;
};
const control = (store: ReturnType<typeof makeStore>, mapping: MidiMapping, value: number) =>
    store.dispatch(applyMidiControl(mapping, value) as any);
const vector = (store: ReturnType<typeof makeStore>) => getQuantumDisplayVectors(store.getState())[0];

test('validates controller and channel boundaries and unrestricted colon-containing IDs', () => {
    expect(validateMidiMappings([theta, phi, volume], program)).toBe(true);
    expect(isMidiMapping({ ...theta, controller: 119, channel: 16 })).toBe(true);
    expect(mappingDestination(theta)).not.toBe(mappingDestination(phi));
    expect(mappingDestination({ ...theta, qubit: 'q:0:phi' })).not.toBe(mappingDestination(phi));
    const otherChannel = { ...theta, channel: 16 };
    expect(mappingDestination(otherChannel)).toBe(mappingDestination(theta));
    expect(validateMidiMappings([{ ...theta, qubit: 'other:wire' }])).toBe(true);
    expect(validateMidiMappings([{ ...theta, qubit: 'other:wire' }], program)).toBe(false);
});

test.each([
    null, [], {}, { ...theta, target: 'unknown' }, { ...theta, qubit: '' }, { ...theta, qubit: '  ' },
    { ...theta, qubit: 3 }, { ...theta, controller: -1 }, { ...theta, controller: 120 },
    { ...theta, controller: 64 }, { ...theta, controller: 0.5 }, { ...theta, controller: NaN },
    { ...theta, channel: 0 }, { ...theta, channel: 17 }, { ...theta, channel: 1.5 },
    { ...theta, channel: Infinity }, { ...volume, qubit: 'q:0' }, { ...volume, qubit: undefined },
].map(value => ({ value })))('rejects invalid individual mapping %#', ({ value }) => {
    expect(isMidiMapping(value)).toBe(false);
});

test('continuous targets may share a source, while measurement requires its own', () => {
    expect(validateMidiMappings({ 0: theta, length: 1 })).toBe(false);
    expect(validateMidiMappings(Array(1))).toBe(false);
    expect(validateMidiMappings([theta, , phi])).toBe(false);
    expect(validateMidiMappings([theta, { ...phi, controller: theta.controller }])).toBe(true);
    const trigger: MidiMapping = { target: 'measure', controller: theta.controller, channel: theta.channel };
    expect(validateMidiMappings([theta, trigger])).toBe(false);
    expect(validateMidiMappings([trigger, theta])).toBe(false);
    expect(validateMidiMappings([theta, { ...theta, controller: 2 }])).toBe(false);
    expect(validateMidiMappings([theta, { ...phi, controller: theta.controller, channel: 2 }])).toBe(true);
    const mappings: MidiMapping[] = Array.from({ length: 12 }, (_, i) => ({
        target: i % 2 ? 'phi' : 'theta', qubit: `q${Math.floor(i / 2)}`, controller: i, channel: 1,
    }));
    mappings.push(volume, { target: 'measure', controller: 12, channel: 1 });
    expect(validateMidiMappings(mappings)).toBe(true);
    expect(validateMidiMappings([...mappings, { ...theta, qubit: 'seventh', controller: 13 }])).toBe(false);
});

test.each([0, 63, 127])('theta sets an absolute polar angle at CC %s and retains azimuth', value => {
    const store = makeStore();
    control(store, theta, value);
    const result = vector(store);
    const angle = value / 127 * Math.PI;
    expect(result.z).toBeCloseTo(Math.cos(angle), 7);
    expect(result.x).toBeCloseTo(Math.sin(angle) * Math.cos(0.4), 7);
    expect(result.y).toBeCloseTo(Math.sin(angle) * Math.sin(0.4), 7);
    expect(result.radius).toBeCloseTo(1, 7);
    control(store, theta, value);
    expect(vector(store).z).toBeCloseTo(result.z, 7);
});

test.each([0, 32, 64, 96, 127])('phi uses the asymmetric center at CC %s while preserving theta', value => {
    const store = makeStore();
    control(store, theta, 42);
    const before = vector(store);
    control(store, phi, value);
    const result = vector(store);
    const angle = (value < 64 ? (value - 64) / 64 : (value - 64) / 63) * Math.PI;
    expect(result.z).toBeCloseTo(before.z, 7);
    expect(result.x).toBeCloseTo(Math.hypot(before.x, before.y) * Math.cos(angle), 7);
    expect(result.y).toBeCloseTo(Math.hypot(before.x, before.y) * Math.sin(angle), 7);
    expect(result.radius).toBeCloseTo(before.radius, 7);
});

test.each([0, 127])('the azimuth set at pole %s is used when the polar control leaves it', pole => {
    const store = makeStore();
    control(store, theta, pole);
    control(store, phi, 32);
    expect(vector(store).z).toBeCloseTo(pole === 0 ? 1 : -1, 8);
    control(store, theta, 64);
    expect(vector(store).x).toBeCloseTo(0, 8);
    expect(vector(store).y).toBeCloseTo(-Math.sin(64 / 127 * Math.PI), 8);
});

test('rotation can change the joint probabilities while a maximally mixed qubit stays at the center', () => {
    const store = makeStore();
    store.dispatch(replaceProgram({
        qubits: [program.qubits[0], { id: 'q1', theta: 0, phi: 0, lambda: 0 }],
        gates: [{ id: 'cx', gate: 'CX', control: 'q:0', target: 'q1' }],
    }));
    expect(vector(store).radius).toBeLessThan(1e-8);
    expect(getQuantumOutput(store.getState()).probabilities[1]).toBeCloseTo(0, 8);
    control(store, theta, 80);
    control(store, phi, 64);
    const { x, y, z, radius } = vector(store);
    expect(Math.hypot(x, y, z)).toBeCloseTo(0, 8);
    expect(radius).toBeCloseTo(0, 8);
    expect(getQuantumOutput(store.getState()).probabilities[1]).toBeGreaterThan(0.1);
});

test('partially mixed entanglement retains its radius under absolute angle control', () => {
    const store = makeStore();
    store.dispatch(replaceProgram({
        qubits: [{ ...program.qubits[0], theta: Math.PI / 3 }, { id: 'q1', theta: 0, phi: 0, lambda: 0 }],
        gates: [{ id: 'cx', gate: 'CX', control: 'q:0', target: 'q1' }],
    }));
    const radius = vector(store).radius;
    expect(radius).toBeCloseTo(0.5, 7);
    control(store, theta, 80);
    control(store, phi, 32);
    const result = vector(store);
    expect(result.radius).toBeCloseTo(radius, 7);
    expect(result.z).toBeCloseTo(radius * Math.cos(80 / 127 * Math.PI), 7);
    expect(result.y).toBeCloseTo(-radius * Math.sin(80 / 127 * Math.PI), 7);
});

test('post-projection controls rotate the measured vector relative to the captured rotation', () => {
    const store = makeStore();
    store.dispatch(setQubitRotation({ id: 'q:0', rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }));
    store.dispatch(setMeasurement([1]));
    control(store, theta, 42);
    control(store, phi, 64);
    expect(store.getState().quantum.measurement).toEqual([1]);
    expect(vector(store).z).toBeCloseTo(Math.cos(42 / 127 * Math.PI), 7);
    expect(vector(store).x).toBeCloseTo(Math.sin(42 / 127 * Math.PI), 7);
    expect(vector(store).y).toBeCloseTo(0, 7);
});

test('measurement and reset transitions reject rotations, but permit volume', () => {
    const store = makeStore();
    store.dispatch(startMeasurement({
        id: 'shot', bits: [1], from: getQuantumDisplayVectors(store.getState()),
        rotations: getQuantumDisplayRotations(store.getState()), seconds: 1, reset: true,
    }));
    const before = store.getState().quantum;
    control(store, theta, 20);
    control(store, phi, 0);
    expect(store.getState().quantum).toBe(before);
    control(store, volume, 127);
    expect(store.getState().synthesis.params.globalParams.find(param => param.id === 'volume')?.values).toEqual([1]);
    store.dispatch(finishMeasurement('shot'));
    const resetting = store.getState().quantum;
    control(store, theta, 127);
    expect(store.getState().quantum).toBe(resetting);
});

test('missing targets, measure, invalid bindings and invalid CC values dispatch no changes', () => {
    const store = makeStore();
    const before = store.getState();
    [-1, 128, 0.5, NaN, Infinity].forEach(value => control(store, theta, value));
    control(store, { ...theta, qubit: 'missing' }, 127);
    control(store, { ...theta, controller: 64 }, 127);
    control(store, { target: 'measure', controller: 1, channel: 1 }, 127);
    expect(store.getState()).toBe(before);
});

test.each([0, 64, 127])('volume uses normalized CC values at %s', value => {
    const store = makeStore();
    control(store, volume, value);
    const params = Object.values(store.getState().synthesis.params).flat();
    expect(params.find(param => param.id === 'volume')?.values).toEqual([value / 127]);
});
