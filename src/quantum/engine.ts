// shortcut: CRA 4 misloads mathjs ESM dependencies; revisit after upgrading the build tool.
import QuantumCircuit from 'quantum-circuit/dist/quantum-circuit.min.js';
import type { QuantumGate, QuantumProgram, QuantumResult } from './model';
export type { QuantumGate, QuantumQubit, QuantumOperation, QuantumProgram, QuantumResult } from './model';

const gateNames: Record<QuantumGate, string> = {
    X: 'x', Y: 'y', Z: 'z', H: 'h', S: 's', T: 't',
    Rx: 'rx', Ry: 'ry', Rz: 'rz', CX: 'cx', CZ: 'cz', SWAP: 'swap',
};

function createCircuit(program: QuantumProgram): QuantumCircuit {
    if (!program || !Array.isArray(program.qubits) || program.qubits.length < 1 ||
        program.qubits.length > 6 || !Array.isArray(program.gates)) {
        throw new Error('A circuit requires between one and six qubits.');
    }
    const ids = new Set<string>();
    program.qubits.forEach(qubit => {
        if (!qubit || typeof qubit.id !== 'string' || !qubit.id || ids.has(qubit.id) ||
            ![qubit.theta, qubit.phi, qubit.lambda].every(Number.isFinite)) {
            throw new Error('Invalid qubit configuration.');
        }
        ids.add(qubit.id);
    });

    const circuit = new QuantumCircuit(program.qubits.length);
    program.qubits.forEach((qubit, wire) => {
        circuit.addGate('u3', 0, wire, {
            params: { theta: qubit.theta, phi: qubit.phi, lambda: qubit.lambda },
        });
    });
    const gateIds = new Set<string>();
    program.gates.forEach((operation, column) => {
        if (!operation || typeof operation.id !== 'string' || !operation.id || gateIds.has(operation.id) ||
            !Object.prototype.hasOwnProperty.call(gateNames, operation.gate)) {
            throw new Error('Invalid gate configuration.');
        }
        gateIds.add(operation.id);
        const target = program.qubits.findIndex(qubit => qubit.id === operation.target);
        const controlled = operation.gate === 'CX' || operation.gate === 'CZ' || operation.gate === 'SWAP';
        const rotating = operation.gate === 'Rx' || operation.gate === 'Ry' || operation.gate === 'Rz';
        const control = program.qubits.findIndex(qubit => qubit.id === operation.control);
        if (target < 0 || (controlled && (control < 0 || control === target)) ||
            (rotating && !Number.isFinite(operation.angle))) {
            throw new Error('Invalid gate target, control, or angle.');
        }
        circuit.addGate(
            gateNames[operation.gate],
            column + 1,
            controlled ? [control, target] : target,
            rotating ? {
                params: { [operation.gate === 'Rz' ? 'phi' : 'theta']: operation.angle as number },
            } : undefined,
        );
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
    };
}

export function sampleCircuit(program: QuantumProgram): (0 | 1)[] {
    const bits = createCircuit(program).measureAll();
    if (bits.length !== program.qubits.length || bits.some(bit => bit !== 0 && bit !== 1)) {
        throw new Error('Invalid measurement result.');
    }
    return bits as (0 | 1)[];
}
