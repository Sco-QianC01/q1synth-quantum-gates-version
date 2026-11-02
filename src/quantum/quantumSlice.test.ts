import reducer, { addQubit, removeQubit, setQubitAngle, addGate, moveGate, removeGate } from './quantumSlice';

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
