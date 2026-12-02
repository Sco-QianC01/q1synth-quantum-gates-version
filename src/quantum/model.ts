export const quantumGateNames = ['X', 'Y', 'Z', 'H', 'S', 'T', 'Rx', 'Ry', 'Rz', 'CX', 'CZ', 'CCX', 'SWAP'] as const;
export type QuantumGate = typeof quantumGateNames[number];
export const gateControlCount = (gate: QuantumGate) => gate === 'CCX' ? 2 : ['CX', 'CZ', 'SWAP'].includes(gate) ? 1 : 0;
export type Rotation = [number, number, number, number];
export interface BlochVector { x: number; y: number; z: number; radius: number }

export interface QuantumQubit {
    id: string;
    theta: number;
    phi: number;
    lambda: number;
    rotation?: Rotation;
}

export interface QuantumOperation {
    id: string;
    gate: QuantumGate;
    target: string;
    control?: string;
    control2?: string;
    angle?: number;
}

export const operationWires = ({ control, control2, target }: QuantumOperation) =>
    [control, control2, target].filter((wire): wire is string => wire !== undefined);

export const ccxParts = ['control', 'control2', 'target'] as const;
export type CcxControl = Exclude<typeof ccxParts[number], 'target'>;

export interface QuantumProgram {
    qubits: QuantumQubit[];
    gates: QuantumOperation[];
}

export function validateQuantumProgram(value: unknown): value is QuantumProgram {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const program = value as QuantumProgram;
    if (!Array.isArray(program.qubits) || program.qubits.length < 1 || program.qubits.length > 6 ||
        !Array.isArray(program.gates) || program.gates.length > 128) return false;
    const validId = (id: unknown): id is string =>
        typeof id === 'string' && id.length <= 100 && id.trim().length > 0;
    const qubitIds = new Set<string>();
    for (const qubit of program.qubits) {
        if (!qubit || typeof qubit !== 'object' || Array.isArray(qubit) ||
            !validId(qubit.id) || qubitIds.has(qubit.id) ||
            ![qubit.theta, qubit.phi, qubit.lambda].every(Number.isFinite) ||
            (qubit.rotation !== undefined && (!Array.isArray(qubit.rotation) ||
                qubit.rotation.length !== 4 || !Array.from(qubit.rotation).every(Number.isFinite) ||
                Math.abs(Math.hypot(...qubit.rotation) - 1) > 0.000001))) return false;
        qubitIds.add(qubit.id);
    }
    const gateIds = new Set<string>();
    for (const gate of program.gates) {
        if (!gate || typeof gate !== 'object' || Array.isArray(gate) ||
            !validId(gate.id) || gateIds.has(gate.id) ||
            !quantumGateNames.includes(gate.gate) || !validId(gate.target) ||
            !qubitIds.has(gate.target)) return false;
        const controls = gateControlCount(gate.gate);
        const wires = operationWires(gate);
        const rotating = ['Rx', 'Ry', 'Rz'].includes(gate.gate);
        if (wires.length !== controls + 1 || (controls < 2 && gate.control2 !== undefined) ||
            new Set(wires).size !== wires.length || wires.some(wire => !qubitIds.has(wire)) ||
            (!rotating && gate.angle !== undefined) ||
            ((rotating || gate.angle !== undefined) && !Number.isFinite(gate.angle))) return false;
        gateIds.add(gate.id);
    }
    return true;
}

export interface QuantumResult {
    amplitudes: { real: number; imaginary: number }[];
    probabilities: number[];
    marginalProbabilities: number[];
    blochVectors: BlochVector[];
}
