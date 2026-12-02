import { runCircuit, runInteractiveCircuit, sampleCircuit, validateQuantumProgram, QuantumProgram } from './engine';

const qubits = (count: number) => Array.from({ length: count }, (_, index) => ({
    id: `q${index}`, theta: 0, phi: 0, lambda: 0,
}));

const program = (count: number, gates: QuantumProgram['gates']): QuantumProgram => ({
    qubits: qubits(count), gates,
});

test('CCX flips its target only when both separately named controls are set', () => {
    const ccx = { id: 'ccx', gate: 'CCX' as const, control: 'q2', control2: 'q0', target: 'q1' };
    const set0 = { id: 'x0', gate: 'X' as const, target: 'q0' };
    const set2 = { id: 'x2', gate: 'X' as const, target: 'q2' };
    expect(runCircuit(program(3, [set0, ccx])).probabilities[1]).toBeCloseTo(1, 10);
    expect(runCircuit(program(3, [set2, set0, ccx])).probabilities[7]).toBeCloseTo(1, 10);
    expect(validateQuantumProgram(program(3, [{ ...ccx, control2: 'q2' }]))).toBe(false);
    expect(validateQuantumProgram(program(3, [{ ...ccx, control2: 'q1' }]))).toBe(false);
    expect(validateQuantumProgram(program(3, [{ ...ccx, control2: undefined }]))).toBe(false);
});

test('live rotations reuse the prepared circuit and match a complete simulation', () => {
    const initial = program(6, [
        { id: 'h', gate: 'H', target: 'q0' },
        { id: 'cx', gate: 'CX', control: 'q0', target: 'q5' },
        { id: 's', gate: 'S', target: 'q5' },
    ]);
    const base = runInteractiveCircuit(initial);
    const rotate = (input: QuantumProgram): QuantumProgram => ({
        ...input,
        qubits: input.qubits.map((qubit, i) => i === 0 || i === 5
            ? { ...qubit, rotation: [0.5, -0.5, 0.5, 0.5] } : qubit),
    });
    const prepared = { ...initial, qubits: initial.qubits.map((qubit, i) => i === 0 ? { ...qubit, theta: 0.7 } : qubit) };
    const edited = { ...prepared, gates: [{ id: 'x', gate: 'X' as const, target: 'q2' }, ...prepared.gates] };
    for (const input of [initial, prepared, edited]) {
        const rotated = rotate(input);
        const live = runInteractiveCircuit(rotated);
        const full = runCircuit(rotated);
        live.amplitudes.forEach(({ real, imaginary }, i) => {
            expect(real).toBeCloseTo(full.amplitudes[i].real, 12);
            expect(imaginary).toBeCloseTo(full.amplitudes[i].imaginary, 12);
        });
        expect(live.marginalProbabilities).toEqual(full.marginalProbabilities);
        expect(live.blochVectors).toEqual(full.blochVectors);
    }
    expect(runInteractiveCircuit(initial)).toEqual(base);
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

test('a Bell pair has zero local Bloch radii, while an unentangled spectator stays pure', () => {
    const result = runCircuit(program(3, [
        { id: 'h', gate: 'H', target: 'q0' },
        { id: 'cx', gate: 'CX', control: 'q0', target: 'q1' },
    ]));
    result.blochVectors.slice(0, 2).forEach(vector => {
        expect(vector.x).toBeCloseTo(0, 10);
        expect(vector.y).toBeCloseTo(0, 10);
        expect(vector.z).toBeCloseTo(0, 10);
        expect(vector.radius).toBeCloseTo(0, 7);
    });
    expect(result.blochVectors[2]).toEqual({ x: 0, y: 0, z: 1, radius: 1 });
});

test('the +i state points along positive Y', () => {
    const result = runCircuit(program(1, [
        { id: 'h', gate: 'H', target: 'q0' },
        { id: 's', gate: 'S', target: 'q0' },
    ]));
    expect(result.blochVectors[0].x).toBeCloseTo(0, 10);
    expect(result.blochVectors[0].y).toBeCloseTo(1, 10);
    expect(result.blochVectors[0].z).toBeCloseTo(0, 10);
    expect(result.blochVectors[0].radius).toBeCloseTo(1, 7);
});

test('global phase changes amplitudes but not the reduced Bloch vector', () => {
    const plain = runCircuit(program(1, [{ id: 'h', gate: 'H', target: 'q0' }]));
    const phased = runCircuit(program(1, [
        { id: 'x', gate: 'X', target: 'q0' },
        { id: 'y', gate: 'Y', target: 'q0' },
        { id: 'h', gate: 'H', target: 'q0' },
    ]));
    expect(phased.amplitudes[0].imaginary).toBeCloseTo(-Math.SQRT1_2, 10);
    expect(plain.amplitudes[0].real).toBeCloseTo(Math.SQRT1_2, 10);
    expect(phased.blochVectors).toEqual(plain.blochVectors);
    expect(phased.probabilities).toEqual(plain.probabilities);
});

test('joint probabilities stay normalized and Bloch wires follow q0 LSB order', () => {
    const circuit = program(3, [
        { id: 'x', gate: 'X', target: 'q0' },
        { id: 'h', gate: 'H', target: 'q1' },
    ]);
    const result = runCircuit(circuit);
    result.probabilities.forEach((value, index) => {
        expect(value).toBeCloseTo(index === 1 || index === 3 ? 0.5 : 0, 10);
    });
    expect(result.probabilities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
    expect(result.marginalProbabilities).toEqual([1, 0.5, 0]);
    expect(result.blochVectors).toEqual([
        { x: 0, y: 0, z: -1, radius: 1 },
        { x: 1, y: 0, z: 0, radius: 1 },
        { x: 0, y: 0, z: 1, radius: 1 },
    ]);
});

test('shared program validation accepts the exact ID and gate limits', () => {
    const id = 'q'.repeat(100);
    const valid: QuantumProgram = {
        qubits: [{ id, theta: 0, phi: 0, lambda: 0 }],
        gates: Array.from({ length: 128 }, (_, i) => ({
            id: i === 0 ? 'g'.repeat(100) : `g${i}`, gate: 'X', target: id,
        })),
    };
    expect(validateQuantumProgram(valid)).toBe(true);
    expect(runCircuit(valid).probabilities[0]).toBeCloseTo(1, 10);
});

test('shared program validation rejects malformed imports before either execution path', () => {
    const valid = program(2, []);
    const q = valid.qubits[0];
    const gate = { id: 'g', gate: 'Rx', target: q.id, angle: 0 };
    const invalid: unknown[] = [
        null, undefined, [], {}, { qubits: [], gates: [] },
        { ...valid, qubits: new Array(2) }, { ...valid, gates: new Array(2) },
        { ...valid, qubits: [q, { ...q }] },
        ...['', ' ', 'q'.repeat(101), 1].map(id => ({ ...valid, qubits: [{ ...q, id }] })),
        ...[NaN, Infinity, -Infinity, '0', null, undefined].map(theta => ({
            ...valid, qubits: [{ ...q, theta }],
        })),
        ...['', ' ', 'g'.repeat(101), null].map(id => ({ ...valid, gates: [{ ...gate, id }] })),
        { ...valid, gates: [{ ...gate }, { ...gate }] },
        { ...valid, gates: [{ ...gate, gate: 'unknown' }] },
        { ...valid, gates: [{ ...gate, target: 'missing' }] },
        { ...valid, gates: [{ ...gate, control: 'q'.repeat(101) }] },
        { ...valid, gates: [{ ...gate, control: 'missing' }] },
        { ...valid, gates: [{ ...gate, gate: 'CX', control: q.id }] },
        { ...valid, gates: [{ ...gate, gate: 'CZ' }] },
        ...[NaN, Infinity, '1', null, undefined].map(angle => ({ ...valid, gates: [{ ...gate, angle }] })),
        { ...valid, gates: [{ ...gate, gate: 'H', angle: NaN }] },
        { ...valid, gates: Array.from({ length: 129 }, (_, i) => ({ ...gate, id: `g${i}` })) },
    ];
    invalid.forEach(value => {
        expect(validateQuantumProgram(value)).toBe(false);
        expect(() => runCircuit(value as QuantumProgram)).toThrow();
        expect(() => sampleCircuit(value as QuantumProgram)).toThrow();
    });
});
