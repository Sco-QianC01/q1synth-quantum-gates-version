import { runCircuit, sampleCircuit, QuantumProgram } from './engine';

const qubits = (count: number) => Array.from({ length: count }, (_, index) => ({
    id: `q${index}`, theta: 0, phi: 0, lambda: 0,
}));

const program = (count: number, gates: QuantumProgram['gates']): QuantumProgram => ({
    qubits: qubits(count), gates,
});

test.each([1, 2, 6])('two H gates restore the initial state with %i qubits', count => {
    const result = runCircuit(program(count, [
        { id: 'h1', gate: 'H', target: 'q0' },
        { id: 'h2', gate: 'H', target: 'q0' },
    ]));
    expect(result.probabilities[0]).toBeCloseTo(1, 10);
    expect(result.probabilities.slice(1).reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 10);
});

test.each([2, 6])('a controlled gate creates a Bell pair with %i qubits', count => {
    const circuit = program(count, [
        { id: 'h', gate: 'H', target: 'q0' },
        { id: 'cx', gate: 'CX', control: 'q0', target: 'q1' },
    ]);
    const result = runCircuit(circuit);
    expect(result.probabilities[0]).toBeCloseTo(0.5, 10);
    expect(result.probabilities[3]).toBeCloseTo(0.5, 10);
    expect(result.probabilities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
    for (let i = 0; i < 20; i++) {
        const bits = sampleCircuit(circuit);
        expect(bits[0]).toBe(bits[1]);
        expect(bits.slice(2).every(bit => bit === 0)).toBe(true);
    }
});

test('wire zero is the least significant bit in the joint probabilities', () => {
    const result = runCircuit(program(6, [{ id: 'x', gate: 'X', target: 'q5' }]));
    expect(result.probabilities[32]).toBeCloseTo(1, 10);
    expect(sampleCircuit(program(6, [{ id: 'x', gate: 'X', target: 'q5' }]))).toEqual([0, 0, 0, 0, 0, 1]);
});

test('initialization and rotation angles are in radians', () => {
    const initial = program(1, []);
    initial.qubits[0].theta = Math.PI;
    expect(runCircuit(initial).probabilities[1]).toBeCloseTo(1, 10);
    expect(runCircuit(program(1, [{ id: 'rx', gate: 'Rx', target: 'q0', angle: Math.PI }])).probabilities[1]).toBeCloseTo(1, 10);
});

test('Rz applies its phase before a subsequent H gate', () => {
    const result = runCircuit(program(1, [
        { id: 'h1', gate: 'H', target: 'q0' },
        { id: 'rz', gate: 'Rz', target: 'q0', angle: Math.PI },
        { id: 'h2', gate: 'H', target: 'q0' },
    ]));
    expect(result.probabilities[1]).toBeCloseTo(1, 10);
});

test('a controlled gate respects control and target order', () => {
    const result = runCircuit(program(2, [
        { id: 'x', gate: 'X', target: 'q1' },
        { id: 'cx', gate: 'CX', control: 'q1', target: 'q0' },
    ]));
    expect(result.probabilities[3]).toBeCloseTo(1, 10);
});

test('Y, Z, S, T and Ry gates preserve their expected phases', () => {
    const y = runCircuit(program(1, [{ id: 'y', gate: 'Y', target: 'q0' }]));
    expect(y.amplitudes[1].real).toBeCloseTo(0, 10);
    expect(y.amplitudes[1].imaginary).toBeCloseTo(1, 10);
    const z = runCircuit(program(1, [
        { id: 'x', gate: 'X', target: 'q0' }, { id: 'z', gate: 'Z', target: 'q0' },
    ]));
    expect(z.amplitudes[1].real).toBeCloseTo(-1, 10);
    const s = runCircuit(program(1, [
        { id: 'x', gate: 'X', target: 'q0' }, { id: 's', gate: 'S', target: 'q0' },
    ]));
    expect(s.amplitudes[1].imaginary).toBeCloseTo(1, 10);
    const t = runCircuit(program(1, [
        { id: 'x', gate: 'X', target: 'q0' }, { id: 't', gate: 'T', target: 'q0' },
    ]));
    expect(t.amplitudes[1].real).toBeCloseTo(Math.SQRT1_2, 10);
    expect(t.amplitudes[1].imaginary).toBeCloseTo(Math.SQRT1_2, 10);
    const ry = runCircuit(program(1, [{ id: 'ry', gate: 'Ry', target: 'q0', angle: Math.PI }]));
    expect(ry.amplitudes[1].real).toBeCloseTo(1, 10);
});

test('CZ changes the joint phase and SWAP exchanges the two bits', () => {
    const cz = runCircuit(program(2, [
        { id: 'h0', gate: 'H', target: 'q0' }, { id: 'h1', gate: 'H', target: 'q1' },
        { id: 'cz', gate: 'CZ', control: 'q0', target: 'q1' },
    ]));
    expect(cz.amplitudes[3].real).toBeCloseTo(-0.5, 10);
    const swap = runCircuit(program(2, [
        { id: 'x', gate: 'X', target: 'q0' },
        { id: 'swap', gate: 'SWAP', control: 'q0', target: 'q1' },
    ]));
    expect(swap.probabilities[2]).toBeCloseTo(1, 10);
});

test('rejects invalid programs before execution', () => {
    expect(() => runCircuit(program(0, []))).toThrow();
    expect(() => runCircuit(program(7, []))).toThrow();
    expect(() => runCircuit(program(2, [{ id: 'cx', gate: 'CX', control: 'q0', target: 'q0' }]))).toThrow();
    expect(() => runCircuit(program(1, [{ id: 'rx', gate: 'Rx', target: 'missing', angle: Math.PI }]))).toThrow();
    expect(() => runCircuit(program(1, [{ id: 'rx', gate: 'Rx', target: 'q0', angle: Number.NaN }]))).toThrow();
    const duplicate = program(2, []);
    duplicate.qubits[1].id = 'q0';
    expect(() => runCircuit(duplicate)).toThrow();
});
