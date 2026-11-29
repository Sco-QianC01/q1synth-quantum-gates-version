import reducer, {
    addQubit, removeQubit, setQubitAngle, addGate, dropGate, updateGate, moveGate, removeGate,
    setMeasurement, clearMeasurement, getQuantumProgram, getQuantumOutput, measureQuantum, replaceProgram,
} from './quantumSlice';
import type { QuantumState } from './quantumSlice';
import type { RootState } from '../app/store';
import { runCircuit } from './engine';

const initial = () => reducer(undefined, { type: '@@init' });

test('keeps between one and six independently identified qubits', () => {
    let state = initial();
    for (let i = 0; i < 8; i++) state = reducer(state, addQubit());
    expect(state.program.qubits).toHaveLength(6);
    expect(new Set(state.program.qubits.map(qubit => qubit.id)).size).toBe(6);
    for (const qubit of state.program.qubits) state = reducer(state, removeQubit(qubit.id));
    expect(state.program.qubits).toHaveLength(1);
});

test('bounds and validates each qubit angle', () => {
    let state = initial();
    const id = state.program.qubits[0].id;
    state = reducer(state, setQubitAngle({ id, axis: 'theta', value: 4 * Math.PI }));
    expect(state.program.qubits[0].theta).toBe(Math.PI);
    state = reducer(state, setQubitAngle({ id, axis: 'phi', value: -4 * Math.PI }));
    expect(state.program.qubits[0].phi).toBe(-Math.PI);
    const previous = state;
    state = reducer(state, setQubitAngle({ id, axis: 'lambda', value: Number.NaN }));
    expect(state).toBe(previous);
});

test('validates targets, orders gates, and removes gates referencing a removed qubit', () => {
    let state = reducer(initial(), addQubit());
    const [first, second] = state.program.qubits;
    state = reducer(state, addGate({ gate: 'CX', target: first.id, control: first.id }));
    state = reducer(state, addGate({ gate: 'Rx', target: first.id, angle: Number.NaN }));
    expect(state.program.gates).toHaveLength(0);
    state = reducer(state, addGate({ gate: 'H', target: first.id }));
    state = reducer(state, addGate({ gate: 'CX', target: second.id, control: first.id }));
    const [h, cx] = state.program.gates;
    state = reducer(state, moveGate({ id: cx.id, direction: -1 }));
    expect(state.program.gates.map(gate => gate.id)).toEqual([cx.id, h.id]);
    state = reducer(state, removeQubit(second.id));
    expect(state.program.gates.map(gate => gate.id)).toEqual([h.id]);
    state = reducer(state, removeGate(h.id));
    expect(state.program.gates).toHaveLength(0);
});

const root = (quantum: QuantumState) => ({ quantum } as RootState);

function bellState() {
    let state = reducer(initial(), addQubit());
    const [first, second] = state.program.qubits;
    state = reducer(state, addGate({ gate: 'H', target: first.id }));
    return reducer(state, addGate({ gate: 'CX', control: first.id, target: second.id }));
}

test('inserts and moves gates around stable anchors while preserving their settings', () => {
    const state = bellState();
    const [q0, q1] = state.program.qubits;
    const [h, cx] = state.program.gates;
    const insert = dropGate({ gate: 'Ry', target: q1.id, angle: Math.PI, before: cx.id });
    const inserted = reducer(state, insert);
    const rotation = inserted.program.gates[1];
    expect(inserted.program.gates).toEqual([h, { id: rotation.id, gate: 'Ry', target: q1.id, angle: Math.PI }, cx]);
    const moved = reducer(inserted, dropGate({ id: h.id, target: q1.id }));
    expect(moved.program.gates).toEqual([rotation, cx, { ...h, target: q1.id }]);
    const reordered = reducer(moved, dropGate({ id: cx.id, target: q1.id, before: rotation.id }));
    expect(reordered.program.gates).toEqual([cx, rotation, { ...h, target: q1.id }]);
    const measured = reducer(reordered, setMeasurement([0, 0]));
    expect(reducer(measured, dropGate({ id: cx.id, target: q0.id }))).toBe(measured);
    expect(reducer(measured, dropGate({ id: cx.id, target: q1.id, before: rotation.id }))).toBe(measured);
    expect(reducer(measured, dropGate({ id: cx.id, target: q1.id, before: cx.id }))).toBe(measured);
    expect(reducer(measured, dropGate({ gate: 'X', target: q1.id, before: 'missing' }))).toBe(measured);
    expect(reducer(measured, dropGate({ id: rotation.id, target: q0.id, before: rotation.id })).measurement).toBeNull();
    const full = { ...state, program: { ...state.program,
        gates: Array.from({ length: 128 }, (_, i) => ({ ...h, id: String(i) })) } };
    expect(reducer(full, dropGate({ gate: 'H', target: q0.id }))).toBe(full);
});

test('output is memoized and measurement projects Z basis without modifying preparation', () => {
    const prepared = bellState();
    const output = getQuantumOutput(root(prepared));
    expect(output).toEqual(runCircuit(prepared.program));
    expect(getQuantumOutput(root(prepared))).toBe(output);
    const measured = reducer(prepared, setMeasurement([1, 0]));
    expect(getQuantumProgram(root(measured))).toBe(prepared.program);
    const projected = getQuantumOutput(root(measured));
    expect(projected).toEqual({
        amplitudes: [
            { real: 0, imaginary: 0 }, { real: 1, imaginary: 0 },
            { real: 0, imaginary: 0 }, { real: 0, imaginary: 0 },
        ],
        probabilities: [0, 1, 0, 0],
        marginalProbabilities: [1, 0],
        blochVectors: [
            { x: 0, y: 0, z: -1, radius: 1 },
            { x: 0, y: 0, z: 1, radius: 1 },
        ],
    });
    expect(getQuantumOutput(root(measured))).toBe(projected);
    const cleared = reducer(measured, clearMeasurement());
    expect(cleared.measurement).toBeNull();
    expect(cleared.program).toBe(prepared.program);
    expect(getQuantumOutput(root(cleared))).toEqual(output);
});

test('invalid measurements including sparse arrays preserve the previous result', () => {
    const state = reducer(bellState(), setMeasurement([1, 1]));
    const invalid: unknown[] = [null, undefined, [], [1], [0, 0, 0], [0, 2], [NaN, 0], ['1', 0], [true, 0], new Array(2)];
    invalid.forEach(bits => {
        expect(reducer(state, setMeasurement(bits as (0 | 1)[]))).toBe(state);
    });
    const bits: (0 | 1)[] = [0, 1];
    const next = reducer(state, setMeasurement(bits));
    bits[0] = 1;
    expect(next.measurement).toEqual([0, 1]);
});

test('all accepted program edits clear measurement, rejected edits preserve it', () => {
    const state = reducer(bellState(), setMeasurement([1, 1]));
    const [first, second] = state.program.qubits;
    const [h, cx] = state.program.gates;
    const edits = [
        addQubit(), removeQubit(second.id),
        setQubitAngle({ id: first.id, axis: 'phi', value: 0.2 }),
        addGate({ gate: 'X', target: first.id }),
        updateGate({ ...h, gate: 'X' }),
        removeGate(h.id), moveGate({ id: cx.id, direction: -1 }),
    ];
    edits.forEach(action => expect(reducer(state, action).measurement).toBeNull());
    const rejected = [
        removeQubit('missing'), removeGate('missing'),
        setQubitAngle({ id: first.id, axis: 'theta', value: NaN }),
        setQubitAngle({ id: 'missing', axis: 'theta', value: 0 }),
        addGate({ gate: 'CX', control: first.id, target: first.id }),
        updateGate({ ...cx, control: cx.target }),
        updateGate({ ...h, gate: 'Rx', angle: NaN }),
        updateGate({ ...h, id: 'missing' }),
        updateGate(h),
        moveGate({ id: h.id, direction: -1 }),
    ];
    rejected.forEach(action => expect(reducer(state, action)).toBe(state));
    let full = state;
    for (let i = 0; i < 4; i++) full = reducer(full, addQubit());
    full = reducer(full, setMeasurement([0, 0, 0, 0, 0, 0]));
    expect(reducer(full, addQubit())).toBe(full);
    const single = reducer(initial(), setMeasurement([0]));
    expect(reducer(single, removeQubit(single.program.qubits[0].id))).toBe(single);
});

test('each shot samples the configured full joint state even after a previous projection', () => {
    let state = bellState();
    const preparation = state.program;
    const random = jest.spyOn(Math, 'random');
    const dispatch = jest.fn(action => {
        state = reducer(state, action);
        return action;
    });
    try {
        random.mockReturnValue(0.1);
        measureQuantum()(dispatch, () => root(state), undefined);
        const first = state.measurement;
        random.mockReturnValue(0.9);
        measureQuantum()(dispatch, () => root(state), undefined);
        expect(first === null).toBe(false);
        expect(first![0]).toBe(first![1]);
        expect(state.measurement![0]).toBe(state.measurement![1]);
        expect(state.measurement).not.toEqual(first);
        expect(state.program).toBe(preparation);
        expect(dispatch).toHaveBeenCalledTimes(2);
    } finally {
        random.mockRestore();
    }
});

test('replaceProgram copies a validated import, drops unrelated fields, and clears measurement', () => {
    const measured = reducer(bellState(), setMeasurement([1, 1]));
    const imported = {
        qubits: [{ id: 'imported', theta: Math.PI, phi: 0, lambda: 0, extra: 'ignored' }],
        gates: [{ id: 'g', gate: 'Z' as const, target: 'imported', extra: 'ignored' }],
        extra: 'ignored',
    };
    const state = reducer(measured, replaceProgram(imported));
    expect(state.measurement).toBeNull();
    expect(state.program).toEqual({
        qubits: [{ id: 'imported', theta: Math.PI, phi: 0, lambda: 0 }],
        gates: [{ id: 'g', gate: 'Z', target: 'imported' }],
    });
    imported.qubits[0].theta = 0;
    imported.gates[0].target = 'changed';
    expect(getQuantumOutput(root(state)).probabilities[1]).toBeCloseTo(1, 10);
    expect(state.program.gates[0].target).toBe('imported');
});

test('invalid imports preserve both program and measurement and editing cannot exceed 128 gates', () => {
    const measured = reducer(bellState(), setMeasurement([0, 0]));
    const invalid = [
        null, {}, { ...measured.program, gates: new Array(129) },
        { ...measured.program, qubits: [{ id: 'q'.repeat(101), theta: 0, phi: 0, lambda: 0 }] },
        { ...measured.program, qubits: [{ id: 'q0', theta: NaN, phi: 0, lambda: 0 }] },
    ];
    invalid.forEach(value => expect(reducer(measured, replaceProgram(value))).toBe(measured));
    const program = initial().program;
    const full = reducer(initial(), replaceProgram({
        ...program,
        gates: Array.from({ length: 128 }, (_, i) => ({ id: `g${i}`, gate: 'H', target: 'q0' })),
    }));
    expect(full.program.gates).toHaveLength(128);
    const state = reducer(full, setMeasurement([1]));
    expect(reducer(state, addGate({ gate: 'X', target: 'q0' }))).toBe(state);
    expect(reducer(state, replaceProgram({
        ...full.program, gates: [...full.program.gates, { id: 'extra', gate: 'X', target: 'q0' }],
    }))).toBe(state);
});

test('selectors accept narrow or optional-quantum middleware state with a stable fallback', () => {
    const fallback = getQuantumOutput({});
    expect(fallback.probabilities).toEqual([1, 0]);
    expect(getQuantumOutput({ synthesis: {} })).toBe(fallback);
    expect(getQuantumOutput({ quantum: undefined })).toBe(fallback);
    expect(getQuantumProgram({})).toBe(getQuantumProgram({ synthesis: {} }));
    const prepared = bellState();
    expect(getQuantumOutput({ quantum: prepared })).toEqual(runCircuit(prepared.program));
});
