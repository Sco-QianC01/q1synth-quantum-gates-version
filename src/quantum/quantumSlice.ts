import { createSlice, nanoid, PayloadAction } from '@reduxjs/toolkit';
import type { RootState } from '../app/store';
import { quantumGateNames } from './model';
import type { QuantumOperation, QuantumProgram, QuantumQubit } from './model';

export interface QuantumState {
    program: QuantumProgram;
}

const initialState: QuantumState = {
    program: {
        qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }],
        gates: [],
    },
};

const quantumSlice = createSlice({
    name: 'quantum',
    initialState,
    reducers: {
        addQubit: {
            reducer: (state, action: PayloadAction<QuantumQubit>) => {
                if (state.program.qubits.length < 6) state.program.qubits.push(action.payload);
            },
            prepare: () => ({ payload: { id: nanoid(), theta: 0, phi: 0, lambda: 0 } }),
        },
        removeQubit: (state, action: PayloadAction<string>) => {
            if (state.program.qubits.length <= 1 ||
                !state.program.qubits.some(qubit => qubit.id === action.payload)) return;
            state.program.qubits = state.program.qubits.filter(qubit => qubit.id !== action.payload);
            state.program.gates = state.program.gates.filter(
                gate => gate.target !== action.payload && gate.control !== action.payload,
            );
        },
        setQubitAngle: (state, action: PayloadAction<{
            id: string; axis: 'theta' | 'phi' | 'lambda'; value: number;
        }>) => {
            const { id, axis, value } = action.payload;
            const qubit = state.program.qubits.find(item => item.id === id);
            if (!qubit || !['theta', 'phi', 'lambda'].includes(axis) || !Number.isFinite(value)) return;
            qubit[axis] = Math.max(axis === 'theta' ? 0 : -Math.PI, Math.min(Math.PI, value));
        },
        addGate: {
            reducer: (state, action: PayloadAction<QuantumOperation>) => {
                const gate = action.payload;
                const qubits = state.program.qubits;
                const controlled = ['CX', 'CZ', 'SWAP'].includes(gate.gate);
                const rotating = ['Rx', 'Ry', 'Rz'].includes(gate.gate);
                if (!quantumGateNames.includes(gate.gate) || !qubits.some(qubit => qubit.id === gate.target) ||
                    (controlled && (!qubits.some(qubit => qubit.id === gate.control) || gate.target === gate.control)) ||
                    (rotating && !Number.isFinite(gate.angle))) return;
                state.program.gates.push(gate);
            },
            prepare: (gate: Omit<QuantumOperation, 'id'>) => ({ payload: { ...gate, id: nanoid() } }),
        },
        removeGate: (state, action: PayloadAction<string>) => {
            state.program.gates = state.program.gates.filter(gate => gate.id !== action.payload);
        },
        moveGate: (state, action: PayloadAction<{ id: string; direction: -1 | 1 }>) => {
            const { id, direction } = action.payload;
            if (direction !== -1 && direction !== 1) return;
            const from = state.program.gates.findIndex(gate => gate.id === id);
            const to = from + direction;
            if (from < 0 || to < 0 || to >= state.program.gates.length) return;
            const [gate] = state.program.gates.splice(from, 1);
            state.program.gates.splice(to, 0, gate);
        },
    },
});

export const { addQubit, removeQubit, setQubitAngle, addGate, removeGate, moveGate } = quantumSlice.actions;
export const getQuantumProgram = (state: RootState) => state.quantum.program;
export default quantumSlice.reducer;
