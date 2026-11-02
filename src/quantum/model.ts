export const quantumGateNames = ['X', 'Y', 'Z', 'H', 'S', 'T', 'Rx', 'Ry', 'Rz', 'CX', 'CZ', 'SWAP'] as const;
export type QuantumGate = typeof quantumGateNames[number];

export interface QuantumQubit {
    id: string;
    theta: number;
    phi: number;
    lambda: number;
}

export interface QuantumOperation {
    id: string;
    gate: QuantumGate;
    target: string;
    control?: string;
    angle?: number;
}

export interface QuantumProgram {
    qubits: QuantumQubit[];
    gates: QuantumOperation[];
}

export interface QuantumResult {
    amplitudes: { real: number; imaginary: number }[];
    probabilities: number[];
    marginalProbabilities: number[];
}
