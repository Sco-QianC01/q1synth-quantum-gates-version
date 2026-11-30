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

function createCircuit(program: QuantumProgram, includeRotations = true): QuantumCircuit {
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
    if (includeRotations) addRotations(circuit, program, program.gates.length + 1);
    circuit.run();
    return circuit;
}

function addRotations(circuit: QuantumCircuit, program: QuantumProgram, column: number) {
    program.qubits.forEach((qubit, wire) => {
        if (qubit.rotation) circuit.addGate('u3', column, wire, { params: rotationToU3(qubit.rotation) });
    });
}

function readCircuit(circuit: QuantumCircuit, qubits: number): QuantumResult {
    const amplitudes = Array.from({ length: 2 ** qubits }, (_, index) => {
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

export function runCircuit(program: QuantumProgram): QuantumResult {
    return readCircuit(createCircuit(program), program.qubits.length);
}

// Redux preserves the gate list across drags. Reuse its output before the final local U3 gates.
let interactiveBase: {
    program: QuantumProgram;
    result: QuantumResult;
    initialState: [number, number][];
} | undefined;

export function runInteractiveCircuit(program: QuantumProgram): QuantumResult {
    const previous = interactiveBase?.program;
    if (!interactiveBase || !previous || previous.gates !== program.gates ||
        previous.qubits.length !== program.qubits.length || program.qubits.some(({ id, theta, phi, lambda }, i) => {
            const qubit = previous.qubits[i];
            return qubit.id !== id || qubit.theta !== theta || qubit.phi !== phi || qubit.lambda !== lambda;
        })) {
        const result = readCircuit(createCircuit(program, false), program.qubits.length);
        interactiveBase = {
            program, result,
            initialState: result.amplitudes.map(({ real, imaginary }) => [real, imaginary]),
        };
    }
    if (!program.qubits.some(qubit => qubit.rotation)) return interactiveBase.result;
    const circuit = new QuantumCircuit(program.qubits.length);
    addRotations(circuit, program, 0);
    circuit.run(null, { initialState: interactiveBase.initialState });
    return readCircuit(circuit, program.qubits.length);
}

export function sampleCircuit(program: QuantumProgram): (0 | 1)[] {
    const bits = createCircuit(program).measureAll();
    if (bits.length !== program.qubits.length || bits.some(bit => bit !== 0 && bit !== 1)) {
        throw new Error('Invalid measurement result.');
    }
    return bits as (0 | 1)[];
}
