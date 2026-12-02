import { createSelector, createSlice, nanoid, PayloadAction } from '@reduxjs/toolkit';
import type { AppThunk } from '../app/store';
import { ccxParts, operationWires, validateQuantumProgram } from './model';
import type { BlochVector, CcxControl, Rotation, QuantumOperation, QuantumProgram, QuantumQubit, QuantumResult } from './model';
import { runCircuit, runInteractiveCircuit, sampleCircuit } from './engine';
import { getOutputAngles, identityRotation, interpolateBloch, interpolateRotation, multiplyRotations, normalizeRotation, relativeRotation } from './rotation';

interface MeasurementTransition {
    id: string;
    phase: 'measuring' | 'resetting';
    from: BlochVector[];
    to: BlochVector[];
    rotations: Rotation[];
    fromProjected?: boolean;
    progress: number;
    seconds: number;
    delay: number;
    reset: boolean;
}

export interface QuantumState {
    program: QuantumProgram;
    measurement: (0 | 1)[] | null;
    outcome: (0 | 1)[] | null;
    measuredRotations: Record<string, Rotation>;
    transition: MeasurementTransition | null;
}

const initialState: QuantumState = {
    measurement: null,
    outcome: null,
    measuredRotations: {},
    transition: null,
    program: {
        qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }],
        gates: [],
    },
};

const validBits = (program: QuantumProgram, bits: unknown): bits is (0 | 1)[] =>
    Array.isArray(bits) && bits.length === program.qubits.length &&
    Array.from(bits).every(bit => bit === 0 || bit === 1);
const basisVectors = (bits: (0 | 1)[]): BlochVector[] =>
    bits.map(bit => ({ x: 0, y: 0, z: 1 - 2 * bit, radius: 1 }));
const projectedProgram = (program: QuantumProgram, bits: (0 | 1)[], rotations: Rotation[]): QuantumProgram => ({
    qubits: program.qubits.map((qubit, i) => ({
        id: qubit.id, theta: bits[i] * Math.PI, phi: 0, lambda: 0, rotation: rotations[i],
    })),
    gates: [],
});
function clearProjection(state: QuantumState) {
    state.measurement = null;
    state.outcome = null;
    state.measuredRotations = {};
    state.transition = null;
}
function captureProjection(state: QuantumState, bits: (0 | 1)[]) {
    state.measurement = [...bits];
    state.measuredRotations = {};
    state.program.qubits.forEach(qubit => {
        state.measuredRotations[qubit.id] = [...(qubit.rotation || identityRotation)];
    });
}

const quantumSlice = createSlice({
    name: 'quantum',
    initialState,
    reducers: {
        replaceProgram: (state, action: PayloadAction<unknown>) => {
            if (!validateQuantumProgram(action.payload)) return;
            // Copy only project fields, without retaining references to imported data.
            state.program = {
                qubits: action.payload.qubits.map(({ id, theta, phi, lambda, rotation }) => ({
                    id, theta, phi, lambda, ...(rotation ? { rotation: [...rotation] as Rotation } : {}),
                })),
                gates: action.payload.gates.map(({ id, gate, target, control, control2, angle }) => ({
                    id, gate, target,
                    ...(control !== undefined ? { control } : {}),
                    ...(control2 !== undefined ? { control2 } : {}),
                    ...(angle !== undefined ? { angle } : {}),
                })),
            };
            clearProjection(state);
        },
        setMeasurement: (state, action: PayloadAction<(0 | 1)[]>) => {
            const bits = action.payload;
            if (!validBits(state.program, bits)) return;
            captureProjection(state, bits);
            state.outcome = [...bits];
            state.transition = null;
        },
        clearMeasurement: state => {
            clearProjection(state);
        },
        startMeasurement: (state, { payload }: PayloadAction<{
            id: string; bits: (0 | 1)[]; from: BlochVector[]; rotations: Rotation[]; seconds: number; reset: boolean;
        }>) => {
            if (state.transition || !validBits(state.program, payload.bits) ||
                !Number.isFinite(payload.seconds) || payload.seconds < 0.01 || payload.seconds > 30 ||
                payload.from.length !== state.program.qubits.length ||
                payload.from.some(vector => ![vector.x, vector.y, vector.z, vector.radius].every(Number.isFinite) ||
                    vector.radius < 0 || vector.radius > 1.000001) ||
                payload.rotations.length !== state.program.qubits.length ||
                payload.rotations.some(rotation => !normalizeRotation(rotation))) return;
            const fromProjected = !!state.measurement;
            captureProjection(state, payload.bits);
            state.outcome = [...payload.bits];
            state.transition = {
                id: payload.id, phase: 'measuring', fromProjected, from: payload.from, to: basisVectors(payload.bits),
                rotations: payload.rotations, progress: 0, seconds: payload.seconds, delay: 0, reset: payload.reset,
            };
        },
        advanceMeasurement: (state, { payload }: PayloadAction<{ id: string; progress: number }>) => {
            if (state.transition?.id !== payload.id || !Number.isFinite(payload.progress)) return;
            state.transition.progress = Math.max(state.transition.progress, Math.min(1, payload.progress));
        },
        finishMeasurement: (state, { payload }: PayloadAction<string>) => {
            const transition = state.transition;
            if (!transition || transition.id !== payload) return;
            if (transition.phase === 'measuring' && transition.reset) {
                const zero = state.program.qubits.map(() => 0 as const);
                captureProjection(state, zero);
                state.transition = {
                    id: `${payload}:reset`, phase: 'resetting', fromProjected: true, from: transition.to, to: basisVectors(zero),
                    rotations: state.program.qubits.map(() => [...identityRotation]),
                    progress: 0, seconds: Math.min(1.2, Math.max(0.25, transition.seconds * 0.2)),
                    delay: 0.3, reset: false,
                };
            } else state.transition = null;
        },
        cancelMeasurement: (state, { payload }: PayloadAction<string>) => {
            if (state.transition?.id === payload) state.transition = null;
        },
        setQubitRotation: (state, { payload }: PayloadAction<{ id: string; rotation: Rotation }>) => {
            const qubit = state.program.qubits.find(item => item.id === payload.id);
            const rotation = normalizeRotation(payload.rotation);
            if (!qubit || !rotation || state.transition) return;
            qubit.rotation = rotation;
        },
        rotateQubit: (state, { payload }: PayloadAction<{ id: string; delta: Rotation }>) => {
            const qubit = state.program.qubits.find(item => item.id === payload.id);
            const delta = normalizeRotation(payload.delta);
            if (!qubit || !delta || state.transition) return;
            qubit.rotation = multiplyRotations(delta, qubit.rotation || identityRotation);
        },
        addQubit: {
            reducer: (state, action: PayloadAction<QuantumQubit>) => {
                if (!validateQuantumProgram({
                    ...state.program, qubits: [...state.program.qubits, action.payload],
                })) return;
                state.program.qubits.push(action.payload);
                clearProjection(state);
            },
            prepare: () => ({ payload: { id: nanoid(), theta: 0, phi: 0, lambda: 0 } }),
        },
        removeQubit: (state, action: PayloadAction<string>) => {
            if (state.program.qubits.length <= 1 ||
                !state.program.qubits.some(qubit => qubit.id === action.payload)) return;
            state.program.qubits = state.program.qubits.filter(qubit => qubit.id !== action.payload);
            state.program.gates = state.program.gates.filter(
                gate => !operationWires(gate).includes(action.payload),
            );
            clearProjection(state);
        },
        setQubitAngle: (state, action: PayloadAction<{
            id: string; axis: 'theta' | 'phi' | 'lambda'; value: number;
        }>) => {
            const { id, axis, value } = action.payload;
            const qubit = state.program.qubits.find(item => item.id === id);
            if (!qubit || !['theta', 'phi', 'lambda'].includes(axis) || !Number.isFinite(value)) return;
            qubit[axis] = Math.max(axis === 'theta' ? 0 : -Math.PI, Math.min(Math.PI, value));
            clearProjection(state);
        },
        addGate: {
            reducer: (state, action: PayloadAction<QuantumOperation>) => {
                const gate = action.payload;
                if (!validateQuantumProgram({
                    ...state.program, gates: [...state.program.gates, gate],
                })) return;
                state.program.gates.push(gate);
                clearProjection(state);
            },
            prepare: (gate: Omit<QuantumOperation, 'id'>) => ({ payload: { ...gate, id: nanoid() } }),
        },
        dropGate: {
            reducer: (state, { payload }: PayloadAction<{
                id: string; target: string; before?: string; controlPoint?: CcxControl; newGate?: QuantumOperation;
            }>) => {
                const { id, target, before, controlPoint, newGate } = payload;
                const gates = [...state.program.gates];
                const from = gates.findIndex(gate => gate.id === id);
                let to = before === undefined ? gates.length : gates.findIndex(gate => gate.id === before);
                if (to < 0 || (newGate ? from >= 0 : from < 0)) return;
                const original = newGate || gates[from];
                if (controlPoint && (newGate || original[controlPoint] === undefined ||
                    (controlPoint !== 'control' && controlPoint !== 'control2'))) return;
                const part = controlPoint ?? 'target';
                const next = { ...original, [part]: target };
                if (original.gate === 'CCX' || controlPoint) {
                    const other = ccxParts.find(key => key !== part && original[key] === target);
                    if (other) Object.assign(next, { [other]: original[part] });
                }
                if (!newGate) {
                    if (controlPoint) to = from;
                    else if (from < to) to--;
                    if (from === to && original[part] === target) return;
                    gates.splice(from, 1);
                }
                gates.splice(to, 0, next);
                if (!validateQuantumProgram({ ...state.program, gates })) return;
                state.program.gates = gates;
                clearProjection(state);
            },
            prepare: (placement: ({ id: string; target: string; controlPoint?: CcxControl } | Omit<QuantumOperation, 'id'>) & { before?: string }) => {
                const { before, ...gate } = placement;
                if ('id' in gate) return { payload: { ...gate, before } };
                const newGate = { ...gate, id: nanoid() };
                return { payload: { id: newGate.id, target: newGate.target, before, newGate } };
            },
        },
        updateGate: (state, { payload }: PayloadAction<QuantumOperation>) => {
            const index = state.program.gates.findIndex(gate => gate.id === payload?.id);
            if (index < 0) return;
            const previous = state.program.gates[index];
            const { id, gate, target, control, control2, angle } = payload;
            if (gate === previous.gate && target === previous.target &&
                control === previous.control && control2 === previous.control2 && angle === previous.angle) return;
            const operation = { id, gate, target,
                ...(control !== undefined ? { control } : {}), ...(control2 !== undefined ? { control2 } : {}),
                ...(angle !== undefined ? { angle } : {}) };
            const gates = [...state.program.gates];
            gates[index] = operation;
            if (!validateQuantumProgram({ ...state.program, gates })) return;
            state.program.gates[index] = operation;
            clearProjection(state);
        },
        removeGate: (state, action: PayloadAction<string>) => {
            if (!state.program.gates.some(gate => gate.id === action.payload)) return;
            state.program.gates = state.program.gates.filter(gate => gate.id !== action.payload);
            clearProjection(state);
        },
        moveGate: (state, action: PayloadAction<{ id: string; direction: -1 | 1 }>) => {
            const { id, direction } = action.payload;
            if (direction !== -1 && direction !== 1) return;
            const from = state.program.gates.findIndex(gate => gate.id === id);
            const to = from + direction;
            if (from < 0 || to < 0 || to >= state.program.gates.length) return;
            const [gate] = state.program.gates.splice(from, 1);
            state.program.gates.splice(to, 0, gate);
            clearProjection(state);
        },
    },
});

export const {
    addQubit, removeQubit, setQubitAngle, addGate, dropGate, updateGate, removeGate, moveGate,
    setMeasurement, clearMeasurement, replaceProgram, setQubitRotation, rotateQubit,
    startMeasurement, advanceMeasurement, finishMeasurement, cancelMeasurement,
} = quantumSlice.actions;
type QuantumSelectorState = { quantum?: QuantumState; synthesis?: unknown };
export const getQuantumProgram = (state: QuantumSelectorState) => (state.quantum ?? initialState).program;
export const getQuantumOutput = createSelector(
    [getQuantumProgram, (state: QuantumSelectorState) => state.quantum?.measurement ?? null,
        (state: QuantumSelectorState) => state.quantum?.measuredRotations ?? initialState.measuredRotations],
    (program, measurement, measuredRotations): QuantumResult => {
        if (!measurement) return runInteractiveCircuit(program);
        const rotations = program.qubits.map(qubit =>
            relativeRotation(qubit.rotation || identityRotation, measuredRotations[qubit.id] || identityRotation));
        if (rotations.some(rotation => Math.hypot(...rotation.slice(0, 3)) > 0.00000001)) {
            return runCircuit(projectedProgram(program, measurement, rotations));
        }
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

const getTransition = (state: QuantumSelectorState) => state.quantum?.transition ?? null;
export const getQuantumDisplayVectors = createSelector(
    [getQuantumOutput, getTransition],
    (output, transition): BlochVector[] => transition
        ? transition.from.map((vector, i) => interpolateBloch(vector, transition.to[i], transition.progress))
        : output.blochVectors,
);
export const getQuantumControlOutput = createSelector(
    [getQuantumDisplayVectors, (state: QuantumSelectorState) => !!state.quantum?.measurement],
    (blochVectors, projected) => ({ projected, blochVectors, marginalProbabilities: blochVectors.map(vector => (1 - vector.z) / 2) }),
);
export const getQuantumDisplayRotations = createSelector(
    [getQuantumProgram, (state: QuantumSelectorState) => state.quantum?.measurement ?? null,
        (state: QuantumSelectorState) => state.quantum?.measuredRotations ?? initialState.measuredRotations, getTransition],
    (program, measurement, measuredRotations, transition): Rotation[] => program.qubits.map((qubit, i) => {
        const rotation = qubit.rotation || identityRotation;
        const target = measurement ? relativeRotation(rotation, measuredRotations[qubit.id] || identityRotation) : rotation;
        return transition ? interpolateRotation(transition.rotations[i], target, transition.progress) : target;
    }),
);

export const setOutputAngle = (id: string, axis: 'theta' | 'phi', angle: number): AppThunk => (dispatch, getState) => {
    const state = getState();
    if (!Number.isFinite(angle) || state.quantum.transition) return;
    const index = state.quantum.program.qubits.findIndex(qubit => qubit.id === id);
    if (index < 0) return;
    const current = getOutputAngles(getQuantumDisplayVectors(state)[index], getQuantumDisplayRotations(state)[index]);
    const difference = angle - current[axis];
    const delta = axis === 'phi' ? Math.atan2(Math.sin(difference), Math.cos(difference)) : difference;
    if (Math.abs(delta) < 1e-8) return;
    const sine = Math.sin(delta / 2);
    const cosine = Math.cos(delta / 2);
    dispatch(rotateQubit({ id, delta: axis === 'phi' ? [0, 0, sine, cosine]
        : [-sine * Math.sin(current.phi), sine * Math.cos(current.phi), 0, cosine] }));
};

export const beginQuantumMeasurement = (seconds: number, reset: boolean): AppThunk => (dispatch, getState) => {
    const state = getState();
    if (state.quantum.transition) return;
    const rotations = getQuantumDisplayRotations(state);
    const program = state.quantum.measurement
        ? projectedProgram(state.quantum.program, state.quantum.measurement, rotations)
        : state.quantum.program;
    const bits = sampleCircuit(program);
    dispatch(startMeasurement({
        id: nanoid(), bits, from: getQuantumDisplayVectors(state), rotations,
        seconds, reset,
    }));
};

export const measureQuantum = (): AppThunk => (dispatch, getState) => {
    dispatch(setMeasurement(sampleCircuit(getQuantumProgram(getState()))));
};
export default quantumSlice.reducer;
