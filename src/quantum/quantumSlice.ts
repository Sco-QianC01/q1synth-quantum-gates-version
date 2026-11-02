import { createSelector, createSlice, nanoid, PayloadAction } from '@reduxjs/toolkit';
import type { AppThunk } from '../app/store';
import { validateQuantumProgram } from './model';
import type { QuantumOperation, QuantumProgram, QuantumQubit, QuantumResult } from './model';
import { runCircuit, sampleCircuit } from './engine';

export interface QuantumState {
    program: QuantumProgram;
    measurement: (0 | 1)[] | null;
}

const initialState: QuantumState = {
    measurement: null,
    program: {
        qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }],
        gates: [],
    },
};

const quantumSlice = createSlice({
    name: 'quantum',
    initialState,
    reducers: {
        replaceProgram: (state, action: PayloadAction<unknown>) => {
            if (!validateQuantumProgram(action.payload)) return;
            // Copy only project fields, without retaining references to imported data.
            state.program = {
                qubits: action.payload.qubits.map(({ id, theta, phi, lambda }) => ({ id, theta, phi, lambda })),
                gates: action.payload.gates.map(({ id, gate, target, control, angle }) => ({
                    id, gate, target,
                    ...(control !== undefined ? { control } : {}),
                    ...(angle !== undefined ? { angle } : {}),
                })),
            };
            state.measurement = null;
        },
        setMeasurement: (state, action: PayloadAction<(0 | 1)[]>) => {
            const bits = action.payload;
            if (!Array.isArray(bits) || bits.length !== state.program.qubits.length ||
                !Array.from(bits).every(bit => bit === 0 || bit === 1)) return;
            state.measurement = [...bits];
        },
        clearMeasurement: state => {
            state.measurement = null;
        },
        addQubit: {
            reducer: (state, action: PayloadAction<QuantumQubit>) => {
                if (!validateQuantumProgram({
                    ...state.program, qubits: [...state.program.qubits, action.payload],
                })) return;
                state.program.qubits.push(action.payload);
                state.measurement = null;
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
            state.measurement = null;
        },
        setQubitAngle: (state, action: PayloadAction<{
            id: string; axis: 'theta' | 'phi' | 'lambda'; value: number;
        }>) => {
            const { id, axis, value } = action.payload;
            const qubit = state.program.qubits.find(item => item.id === id);
            if (!qubit || !['theta', 'phi', 'lambda'].includes(axis) || !Number.isFinite(value)) return;
            qubit[axis] = Math.max(axis === 'theta' ? 0 : -Math.PI, Math.min(Math.PI, value));
            state.measurement = null;
        },
        addGate: {
            reducer: (state, action: PayloadAction<QuantumOperation>) => {
                const gate = action.payload;
                if (!validateQuantumProgram({
                    ...state.program, gates: [...state.program.gates, gate],
                })) return;
                state.program.gates.push(gate);
                state.measurement = null;
            },
            prepare: (gate: Omit<QuantumOperation, 'id'>) => ({ payload: { ...gate, id: nanoid() } }),
        },
        removeGate: (state, action: PayloadAction<string>) => {
            if (!state.program.gates.some(gate => gate.id === action.payload)) return;
            state.program.gates = state.program.gates.filter(gate => gate.id !== action.payload);
            state.measurement = null;
        },
        moveGate: (state, action: PayloadAction<{ id: string; direction: -1 | 1 }>) => {
            const { id, direction } = action.payload;
            if (direction !== -1 && direction !== 1) return;
            const from = state.program.gates.findIndex(gate => gate.id === id);
            const to = from + direction;
            if (from < 0 || to < 0 || to >= state.program.gates.length) return;
            const [gate] = state.program.gates.splice(from, 1);
            state.program.gates.splice(to, 0, gate);
            state.measurement = null;
        },
    },
});

export const {
    addQubit, removeQubit, setQubitAngle, addGate, removeGate, moveGate,
    setMeasurement, clearMeasurement, replaceProgram,
} = quantumSlice.actions;
type QuantumSelectorState = { quantum?: QuantumState; synthesis?: unknown };
export const getQuantumProgram = (state: QuantumSelectorState) => (state.quantum ?? initialState).program;
export const getQuantumOutput = createSelector(
    [getQuantumProgram, (state: QuantumSelectorState) => state.quantum?.measurement ?? null],
    (program, measurement): QuantumResult => {
        if (!measurement) return runCircuit(program);
        // q0 is the least significant bit, matching quantum-circuit's default order.
        const index = measurement.reduce<number>((value, bit, wire) => value + bit * 2 ** wire, 0);
        const probabilities = Array.from({ length: 2 ** program.qubits.length }, (_, i) => i === index ? 1 : 0);
        return {
            amplitudes: probabilities.map(real => ({ real, imaginary: 0 })),
            probabilities,
            marginalProbabilities: [...measurement],
            blochVectors: measurement.map(bit => ({ x: 0, y: 0, z: 1 - 2 * bit, radius: 1 })),
        };
    },
);

export const measureQuantum = (): AppThunk => (dispatch, getState) => {
    dispatch(setMeasurement(sampleCircuit(getQuantumProgram(getState()))));
};
export default quantumSlice.reducer;
