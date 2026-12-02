import patching, { disconnectRoute, formatQuantumParams, moveRoute, setRoute, sourceValue, toggleRouteLock } from './patchingSlice';
import reducer, { setParam, setSynth } from '../synthesis/synthesisSlice';
import { runCircuit, QuantumProgram } from '../quantum/engine';

const program: QuantumProgram = {
    qubits: [{ id: 'a', theta: 0, phi: 0, lambda: 0 }, { id: 'b', theta: 0, phi: 0, lambda: 0 }],
    gates: [{ id: 'h', gate: 'H', target: 'a' }, { id: 'cx', gate: 'CX', control: 'a', target: 'b' }],
};

test('locked cables keep their source and cannot be replaced or moved until unlocked', () => {
    const route = { param: 'amp', qubit: 'a', component: 'x' as const };
    const other = { param: 'pan', qubit: 'b', component: 'y' as const };
    const locked = patching([route, other], toggleRouteLock(route.param));
    expect(patching(locked, disconnectRoute(route.param))).toEqual(locked);
    expect(patching(locked, setRoute({ ...route, qubit: 'b' }))).toBe(locked);
    expect(patching(locked, moveRoute({ from: other.param, to: route.param }))).toBe(locked);
    expect(patching(locked, moveRoute({ from: route.param, to: 'n' }))).toBe(locked);
    expect(patching(patching(locked, toggleRouteLock(route.param)), disconnectRoute(route.param))).toEqual([other]);
});
test('mixed local states map to midpoint axes and retain radius zero', () => {
    const result = runCircuit(program);
    expect(sourceValue({ param: 'n', qubit: 'a', component: 'x' }, program, result)).toBeCloseTo(0.5);
    expect(sourceValue({ param: 'n', qubit: 'a', component: 'radius' }, program, result)).toBeCloseTo(0);
    const values = formatQuantumParams(reducer(undefined, { type: 'init' }),
        [{ param: 'n', qubit: 'a', component: 'p1' }], program, result);
    expect(values.n).toBe(43);
    expect(values.a).toBe(0.2);
    expect(values.r).toBe(4);
});

test('a Bell-state rotation can modulate a voice without changing local measurement probabilities', () => {
    const rotated: QuantumProgram = {
        ...program,
        qubits: [{ ...program.qubits[0], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }, program.qubits[1]],
    };
    const output = runCircuit(rotated);
    const route = { param: 'amp', qubit: 'a', component: 'gesture' as const };
    expect(output.blochVectors[0].radius).toBeCloseTo(0);
    expect(output.marginalProbabilities[0]).toBeCloseTo(0.5);
    expect(sourceValue(route, program, runCircuit(program))).toBe(0);
    expect(sourceValue(route, rotated, output)).toBeCloseTo(0.5);
    expect(sourceValue({ ...route, qubit: 'b' }, rotated, output)).toBe(0);

    const synthesis = reducer(undefined, { type: 'init' });
    const to = output.blochVectors.map(() => ({ x: 0, y: 0, z: 1, radius: 1 }));
    expect(formatQuantumParams(synthesis, [route], rotated, output).amp).toBe(0.88);
    expect(formatQuantumParams(synthesis, [route], rotated, output,
        { from: output.blochVectors, to, progress: 0.5 }).amp).toBe(0.88);
});

test.each(['fm', 'subtractive'] as const)('%s measurement follows the classic exponential frequency glide', synth => {
    const synthesis = reducer(reducer(undefined, { type: 'init' }), setSynth(synth));
    const routes = [{ param: 'n', qubit: 'a', component: 'z' as const }];
    const from = [{ x: 0, y: 0, z: 1, radius: 1 }, { x: 0, y: 0, z: 1, radius: 1 }];
    const to = [{ x: 0, y: 0, z: -1, radius: 1 }, from[1]];
    const output = runCircuit(program);
    const values = formatQuantumParams(synthesis, routes, program, output, { from, to, progress: 0.37 });
    const frequency = (note: number) => 440 * 2 ** ((note - 69) / 12);
    expect(frequency(values.n)).toBeCloseTo(frequency(48) * (frequency(36) / frequency(48)) ** 0.37, 7);
    expect(Math.abs(values.n - Math.round(values.n))).toBeGreaterThan(0.01);
    expect(formatQuantumParams(synthesis, routes, program, output, { from, to, progress: 0 }).n).toBe(48);
    expect(formatQuantumParams(synthesis, routes, program, output, { from, to, progress: 1 }).n).toBe(36);
});

test('granular measurement retains the classic shorter cents ramp', () => {
    const synthesis = reducer(reducer(undefined, { type: 'init' }), setSynth('granular'));
    const routes = [{ param: 'n', qubit: 'a', component: 'z' as const }];
    const from = [{ x: 0, y: 0, z: 1, radius: 1 }, { x: 0, y: 0, z: 1, radius: 1 }];
    const to = [{ x: 0, y: 0, z: -1, radius: 1 }, from[1]];
    const values = formatQuantumParams(synthesis, routes, program, runCircuit(program), { from, to, progress: 0.05 });
    expect(values.n).toBe(42);
    expect(formatQuantumParams(synthesis, routes, program, runCircuit(program), { from, to, progress: 0.1 }).n).toBe(36);
});

test('measurement octave changes retain the continuous physical pitch', () => {
    let synthesis = reducer(undefined, { type: 'init' });
    synthesis = reducer(synthesis, setParam({ id: 'oct', valuesI: 0, value: 0 }));
    synthesis = reducer(synthesis, setParam({ id: 'oct', valuesI: 1, value: 1 }));
    const routes = [
        { param: 'n', qubit: 'a', component: 'z' as const },
        { param: 'oct', qubit: 'a', component: 'z' as const },
    ];
    const from = [{ x: 0, y: 0, z: 1, radius: 1 }, { x: 0, y: 0, z: 1, radius: 1 }];
    const to = [{ x: 0, y: 0, z: -1, radius: 1 }, from[1]];
    const output = runCircuit(program);
    const values = formatQuantumParams(synthesis, routes, program, output, { from, to, progress: 0.5 });
    const frequency = (note: number, octave: number) => 440 * 2 ** ((note + (Math.floor(octave) - 5) * 12 - 69) / 12);
    expect(frequency(values.n, values.oct)).toBeCloseTo(Math.sqrt(frequency(48, 7) * frequency(36, 3)), 7);
});
