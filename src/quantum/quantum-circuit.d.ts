declare module 'quantum-circuit/dist/quantum-circuit.min.js' {
    export default class QuantumCircuit {
        constructor(qubits: number);
        state: { [index: number]: { re: number; im: number } };
        addGate(
            name: string,
            column: number,
            wires: number | number[],
            options?: { params: { [name: string]: number } },
        ): void;
        run(initialValues?: number[] | null, options?: { initialState: [number, number][] }): void;
        probabilities(): number[];
        angles(): {
            theta: number; phi: number; thetaDeg: number; phiDeg: number;
            x: number; y: number; z: number; radius: number;
        }[];
        measureAll(): number[];
    }
}
