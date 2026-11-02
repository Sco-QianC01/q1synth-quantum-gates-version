import { runCircuit } from './engine';
import { identityRotation, interpolateBloch, multiplyRotations, normalizeRotation, relativeRotation, rotationBetween } from './rotation';
import type { QuantumOperation, Rotation } from './model';

const north = { x: 0, y: 0, z: 1, radius: 1 };
const south = { x: 0, y: 0, z: -1, radius: 1 };
const axis = (index: number, angle: number): Rotation => {
    const q: Rotation = [0, 0, 0, Math.cos(angle / 2)];
    q[index] = Math.sin(angle / 2);
    return q;
};
function output(rotation: Rotation, gates: QuantumOperation[] = []) {
    return runCircuit({ qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0, rotation }], gates });
}
test('rotations cross both poles, complete 360 degrees and preserve normalization', () => {
    for (let i = 0; i <= 32; i++) {
        const angle = i * Math.PI / 16;
        const result = output(axis(1, angle));
        expect(result.blochVectors[0].x).toBeCloseTo(Math.sin(angle), 7);
        expect(result.blochVectors[0].z).toBeCloseTo(Math.cos(angle), 7);
        expect(result.probabilities.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    }
    expect(output(axis(0, Math.PI / 2)).blochVectors[0].y).toBeCloseTo(-1, 7);
});
test('post-circuit rotations follow the output, including a preceding H gate', () => {
    const result = output(axis(1, Math.PI / 2), [{ id: 'h', gate: 'H', target: 'q0' }]);
    expect(result.blochVectors[0].z).toBeCloseTo(-1, 7);
});
test('local rotation preserves a Bell pair local radius and total joint probability', () => {
    const result = runCircuit({
        qubits: [
            { id: 'q0', theta: 0, phi: 0, lambda: 0, rotation: axis(1, Math.PI / 2) },
            { id: 'q1', theta: 0, phi: 0, lambda: 0 },
        ],
        gates: [{ id: 'h', gate: 'H', target: 'q0' }, { id: 'cx', gate: 'CX', target: 'q1', control: 'q0' }],
    });
    result.blochVectors.forEach(vector => expect(vector.radius).toBeCloseTo(0, 7));
    result.probabilities.forEach(probability => expect(probability).toBeCloseTo(0.25, 7));
});
test('quaternion composition and relative rotation keep a measured reference stable', () => {
    const origin = axis(0, 1.2);
    const next = multiplyRotations(axis(2, 0.8), origin);
    const relative = relativeRotation(next, origin);
    relative.forEach((value, i) => expect(value).toBeCloseTo(axis(2, 0.8)[i], 10));
    expect(relativeRotation(origin, origin)).toEqual(identityRotation);
    [[], [0, 0, 0, 0], [NaN, 0, 0, 1], new Array(4)].forEach(value =>
        expect(normalizeRotation(value)).toBeUndefined());
});
test('measurement presentation travels around antipodal points without crossing the center', () => {
    const middle = interpolateBloch(north, south, 0.5);
    expect(Math.hypot(middle.x, middle.y, middle.z)).toBeCloseTo(1, 10);
    expect(middle.z).toBeCloseTo(0, 10);
    expect(interpolateBloch(north, south, 0)).toEqual(north);
    expect(interpolateBloch(north, south, 1)).toEqual(south);
    const mixed = interpolateBloch({ x: 0, y: 0, z: 0, radius: 0 }, north, 0.5);
    expect(mixed).toEqual({ x: 0, y: 0, z: 0.5, radius: 0.5 });
});
test('state-angle controls rotate directly to their target, including antipodal points', () => {
    const targets = [south, { x: 1, y: 0, z: 0, radius: 1 }, { x: 0, y: -1, z: 0, radius: 1 }];
    targets.forEach(target => {
        const result = output(rotationBetween(north, target)).blochVectors[0];
        ['x', 'y', 'z'].forEach(key => expect(result[key as 'x' | 'y' | 'z']).toBeCloseTo(target[key as 'x' | 'y' | 'z'], 8));
    });
});
