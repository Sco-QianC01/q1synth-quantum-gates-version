// shortcut: CRA 4 misloads mathjs ESM dependencies; revisit after upgrading the build tool.
import QuantumCircuit from 'quantum-circuit/dist/quantum-circuit.min.js';
import type { QuantumGate, QuantumProgram, QuantumResult } from './model';
import { validateQuantumProgram } from './model';
import { rotationToU3 } from './rotation';
export { validateQuantumProgram } from './model';
export type { QuantumGate, QuantumQubit, QuantumOperation, QuantumProgram, QuantumResult } from './model';

const gateNames: Record<QuantumGate, string> = {
    X: 'x', Y: 'y', Z: 'z', H: 'h', S: 's', T: 't',
    Rx: 'rx', Ry: 'ry', Rz: 'rz', CX: 'cx', CZ: 'cz', SWAP: 'swap',
};

function createCircuit(program: QuantumProgram): QuantumCircuit {
    if (!validateQuantumProgram(program)) {
        throw new Error('Invalid quantum program: expected 1..6 qubits, at most 128 gates, and valid IDs and angles.');
    }

    const circuit = new QuantumCircuit(program.qubits.length);
    program.qubits.forEach((qubit, wire) => {
        circuit.addGate('u3', 0, wire, {
            params: { theta: qubit.theta, phi: qubit.phi, lambda: qubit.lambda },
        });
    });
    program.gates.forEach((operation, column) => {
        const target = program.qubits.findIndex(qubit => qubit.id === operation.target);
        const controlled = operation.gate === 'CX' || operation.gate === 'CZ' || operation.gate === 'SWAP';
        const rotating = operation.gate === 'Rx' || operation.gate === 'Ry' || operation.gate === 'Rz';
        const control = program.qubits.findIndex(qubit => qubit.id === operation.control);
        circuit.addGate(
            gateNames[operation.gate],
            column + 1,
            controlled ? [control, target] : target,
            rotating ? {
                params: { [operation.gate === 'Rz' ? 'phi' : 'theta']: operation.angle as number },
            } : undefined,
        );
    });
    program.qubits.forEach((qubit, wire) => {
        if (qubit.rotation) circuit.addGate('u3', program.gates.length + 1, wire, {
            params: rotationToU3(qubit.rotation),
        });
    });
    circuit.run();
    return circuit;
}

export function runCircuit(program: QuantumProgram): QuantumResult {
    const circuit = createCircuit(program);
    const amplitudes = Array.from({ length: 2 ** program.qubits.length }, (_, index) => {
        const amplitude = circuit.state[index];
        return { real: amplitude ? amplitude.re : 0, imaginary: amplitude ? amplitude.im : 0 };
    });
    return {
        amplitudes,
        probabilities: amplitudes.map(({ real, imaginary }) => real ** 2 + imaginary ** 2),
        marginalProbabilities: circuit.probabilities(),
        blochVectors: circuit.angles().map(({ x, y, z, radius }) => ({ x, y, z, radius })),
    };
}

export function sampleCircuit(program: QuantumProgram): (0 | 1)[] {
    const bits = createCircuit(program).measureAll();
    if (bits.length !== program.qubits.length || bits.some(bit => bit !== 0 && bit !== 1)) {
        throw new Error('Invalid measurement result.');
    }
    return bits as (0 | 1)[];
}
