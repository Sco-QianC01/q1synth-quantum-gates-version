import { formatQuantumParams, sourceValue } from './patchingSlice';
import reducer from '../synthesis/synthesisSlice';
import { runCircuit, QuantumProgram } from '../quantum/engine';

const program: QuantumProgram = {
    qubits: [{ id: 'a', theta: 0, phi: 0, lambda: 0 }, { id: 'b', theta: 0, phi: 0, lambda: 0 }],
    gates: [{ id: 'h', gate: 'H', target: 'a' }, { id: 'cx', gate: 'CX', control: 'a', target: 'b' }],
};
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
