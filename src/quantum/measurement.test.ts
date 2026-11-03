import reducer, {
    setMeasurement, setQubitAngle, setQubitRotation, rotateQubit,
    startMeasurement, advanceMeasurement, finishMeasurement, cancelMeasurement,
    clearMeasurement, beginQuantumMeasurement, getQuantumOutput, getQuantumDisplayVectors, getQuantumDisplayRotations,
    getQuantumControlOutput, replaceProgram,
} from './quantumSlice';
import type { QuantumState } from './quantumSlice';
import { identityRotation } from './rotation';
import type { RootState } from '../app/store';

const root = (quantum: QuantumState) => ({ quantum });
function start(reset = false) {
    const initial = reducer(undefined, { type: 'init' });
    const prepared = reducer(initial, setQubitAngle({ id: 'q0', axis: 'theta', value: Math.PI / 2 }));
    return reducer(prepared, startMeasurement({
        id: 'shot', bits: [1], from: getQuantumDisplayVectors(root(prepared)),
        rotations: getQuantumDisplayRotations(root(prepared)), seconds: 2, reset,
    }));
}

test('display and audio advance together without changing the sampled quantum result', () => {
    const started = start();
    const result = getQuantumOutput(root(started));
    expect(result.blochVectors[0].z).toBe(-1);
    expect(getQuantumDisplayVectors(root(started))[0].x).toBeCloseTo(1, 8);
    expect(getQuantumControlOutput(root(started)).marginalProbabilities[0]).toBeCloseTo(0.5, 8);
    const half = reducer(started, advanceMeasurement({ id: 'shot', progress: 0.5 }));
    expect(getQuantumOutput(root(half))).toBe(result);
    const vector = getQuantumDisplayVectors(root(half))[0];
    expect(vector.x).toBeCloseTo(Math.SQRT1_2, 8);
    expect(vector.z).toBeCloseTo(-Math.SQRT1_2, 8);
    expect(vector.radius).toBeCloseTo(1, 8);
    expect(getQuantumControlOutput(root(half)).marginalProbabilities[0]).toBeCloseTo((1 + Math.SQRT1_2) / 2, 8);
    const final = reducer(half, finishMeasurement('shot'));
    expect(final.transition).toBeNull();
    expect(getQuantumDisplayVectors(root(final))[0].z).toBe(-1);
});

test('optional reset returns to zero after the measured basis and preserves the actual outcome', () => {
    const started = start(true);
    const resetting = reducer(started, finishMeasurement('shot'));
    expect(resetting.outcome).toEqual([1]);
    expect(resetting.measurement).toEqual([0]);
    expect(resetting.transition?.phase).toBe('resetting');
    expect(getQuantumDisplayVectors(root(resetting))[0].z).toBe(-1);
    const halfway = reducer(resetting, advanceMeasurement({ id: 'shot:reset', progress: 0.5 }));
    expect(getQuantumDisplayVectors(root(halfway))[0].radius).toBeCloseTo(1, 8);
    const end = reducer(halfway, finishMeasurement('shot:reset'));
    expect(end.transition).toBeNull();
    expect(getQuantumDisplayVectors(root(end))[0]).toEqual({ x: 0, y: 0, z: 1, radius: 1 });
    expect(end.outcome).toEqual([1]);
});

test('ignores stale frames, duplicate measurements, rotations during measurement and invalid progress', () => {
    const state = start();
    expect(reducer(state, advanceMeasurement({ id: 'old', progress: 1 }))).toBe(state);
    expect(reducer(state, advanceMeasurement({ id: 'shot', progress: NaN }))).toBe(state);
    expect(reducer(state, finishMeasurement('old'))).toBe(state);
    expect(reducer(state, cancelMeasurement('old'))).toBe(state);
    expect(reducer(state, setQubitRotation({ id: 'q0', rotation: [1, 0, 0, 0] }))).toBe(state);
    expect(reducer(state, rotateQubit({ id: 'q0', delta: [1, 0, 0, 0] }))).toBe(state);
    const half = reducer(state, advanceMeasurement({ id: 'shot', progress: 0.5 }));
    expect(reducer(half, advanceMeasurement({ id: 'shot', progress: 0.2 }))).toBe(half);
    const cancelled = reducer(half, cancelMeasurement('shot'));
    expect(cancelled.transition).toBeNull();
    expect(cancelled.measurement).toEqual([1]);
    const restored = reducer(half, clearMeasurement());
    expect(restored.transition).toBeNull();
    expect(restored.measurement).toBeNull();
    expect(getQuantumDisplayVectors(root(restored))[0].x).toBeCloseTo(1, 8);
});

test('rotating after a projection starts from the measured point without jumping to preparation', () => {
    const initial = reducer(undefined, { type: 'init' });
    const turned = reducer(initial, setQubitRotation({ id: 'q0', rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }));
    const measured = reducer(turned, setMeasurement([1]));
    expect(getQuantumOutput(root(measured)).blochVectors[0].z).toBe(-1);
    const again = reducer(measured, rotateQubit({ id: 'q0', delta: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }));
    expect(again.measurement).toEqual([1]);
    expect(getQuantumOutput(root(again)).blochVectors[0].x).toBeCloseTo(-1, 8);
});

test('project replacement copies rotations and cancels every pending transition', () => {
    const state = start();
    const program = { qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0, rotation: [...identityRotation] }], gates: [] };
    const replaced = reducer(state, replaceProgram(program));
    program.qubits[0].rotation[3] = -1;
    expect(replaced.program.qubits[0].rotation).toEqual(identityRotation);
    expect(replaced.transition).toBeNull();
    expect(replaced.outcome).toBeNull();
});

test.each([false, true])('a new shot samples the current reset state and subsequent rotations: %s', rotate => {
    let state = reducer(undefined, { type: 'init' });
    state = reducer(state, setQubitAngle({ id: 'q0', axis: 'theta', value: Math.PI }));
    const preparation = state.program;
    const dispatch = jest.fn(action => { state = reducer(state, action); return action; });
    const getState = () => ({ quantum: state } as RootState);
    beginQuantumMeasurement(1, true)(dispatch, getState, undefined);
    expect(state.outcome).toEqual([1]);
    const shot = state.transition!.id;
    state = reducer(state, finishMeasurement(shot));
    state = reducer(state, finishMeasurement(`${shot}:reset`));
    expect(getQuantumOutput(root(state)).marginalProbabilities).toEqual([0]);
    if (rotate) state = reducer(state, rotateQubit({ id: 'q0', delta: [0, 1, 0, 0] }));
    const expected = rotate ? 1 : 0;
    expect(getQuantumOutput(root(state)).marginalProbabilities[0]).toBeCloseTo(expected, 8);
    beginQuantumMeasurement(1, false)(dispatch, getState, undefined);
    expect(state.outcome).toEqual([expected]);
    if (!rotate) expect(state.program).toBe(preparation);
});
