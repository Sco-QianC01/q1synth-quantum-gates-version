import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { BlochVector, QuantumProgram, QuantumResult } from '../quantum/model';
import type { SynthesisState } from '../synthesis/synthesisSlice';
import { scaleParamValue } from '../synthesis/mapping';
import { removeQubit, replaceProgram } from '../quantum/quantumSlice';
import { validateQuantumProgram } from '../quantum/model';
import { getOutputAngles, identityRotation, projectedBallMotion } from '../quantum/rotation';

export const components = ['x', 'y', 'z', 'p1', 'radius', 'gesture', 'gestureX', 'gestureUp', 'gestureDown', 'theta', 'phi', 'lambda'] as const;
export type Component = typeof components[number];
export interface Route { param: string; qubit: string; component: Component; locked?: boolean }
export type Routes = Route[];
const initialState: Routes = [
    { param: 'n', qubit: 'q0', component: 'z' },
    { param: 'modi', qubit: 'q0', component: 'x' },
    { param: 'pan', qubit: 'q0', component: 'y' },
];
const slice = createSlice({
    name: 'patching', initialState,
    reducers: {
        setRoute(state, { payload }: PayloadAction<Route>) {
            if (!payload.param || !payload.qubit || !components.includes(payload.component)) return;
            if (state.some(route => route.param === payload.param && route.locked)) return;
            return [...state.filter(route => route.param !== payload.param), payload];
        },
        toggleRouteLock(state, { payload }: PayloadAction<string>) {
            const route = state.find(item => item.param === payload);
            if (route) route.locked = !route.locked;
        },
        disconnectRoute(state, { payload }: PayloadAction<string>) {
            return state.filter(route => route.param !== payload || route.locked);
        },
        moveRoute(state, { payload: { from, to } }: PayloadAction<{ from: string; to: string }>) {
            const route = state.find(item => item.param === from);
            if (!route || route.locked || !to || from === to || state.some(item => item.param === to && item.locked)) return;
            return [...state.filter(item => item.param !== from && item.param !== to), { ...route, param: to }];
        },
        replaceRoutes(_state, { payload }: PayloadAction<Routes>) { return payload; },
    },
    extraReducers: builder => {
        builder.addCase(removeQubit, (state, action) =>
            state.filter(route => route.qubit !== action.payload));
        builder.addCase(replaceProgram, (state, action) => {
            if (!validateQuantumProgram(action.payload)) return;
            const ids = new Set(action.payload.qubits.map(qubit => qubit.id));
            return state.filter(route => ids.has(route.qubit));
        });
    },
});
export const { setRoute, disconnectRoute, moveRoute, toggleRouteLock, replaceRoutes } = slice.actions;
export default slice.reducer;

type QuantumControls = Pick<QuantumResult, 'blochVectors' | 'marginalProbabilities'> & { projected?: boolean };
export function sourceValue(route: Route, program: QuantumProgram, result: QuantumControls) {
    const index = program.qubits.findIndex(qubit => qubit.id === route.qubit);
    if (index < 0) return 0;
    if (route.component === 'gesture') {
        // Read the applied rotation directly so even a maximally mixed qubit can modulate a voice.
        const [x, y, z, w] = program.qubits[index].rotation || identityRotation;
        return 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w)) / Math.PI;
    }
    if (route.component === 'gestureX' || route.component === 'gestureUp' || route.component === 'gestureDown') {
        const { horizontal, vertical } = projectedBallMotion(program.qubits[index].rotation || identityRotation);
        if (route.component === 'gestureX') return (horizontal + 1) / 2;
        return Math.max(0, route.component === 'gestureUp' ? vertical : -vertical);
    }
    if (route.component === 'lambda') return result.projected ? 0 : Math.min(1, Math.abs(program.qubits[index].lambda) / Math.PI);
    if (route.component === 'theta' || route.component === 'phi') {
        const vector = result.blochVectors[index];
        if (result.projected && Math.abs(vector.z) > 1 - 1e-9) return route.component === 'phi' ? 0 : Number(vector.z < 0);
        const angles = getOutputAngles(vector, program.qubits[index].rotation || identityRotation);
        return Math.abs(angles[route.component]) / Math.PI;
    }
    if (route.component === 'p1') return result.marginalProbabilities[index];
    const value = result.blochVectors[index][route.component];
    return route.component === 'radius' ? value : (value + 1) / 2;
}

export function formatQuantumParams(
    synthesis: SynthesisState, routes: Routes, program: QuantumProgram, result: QuantumControls,
    transition?: { from: BlochVector[]; to: BlochVector[]; progress: number; fromProjected?: boolean } | null,
): Record<string, number> {
    if (transition) {
        const [start, end] = [transition.from, transition.to].map((blochVectors, end) =>
            formatQuantumParams(synthesis, routes, program, {
                projected: Boolean(end) || transition.fromProjected, blochVectors, marginalProbabilities: blochVectors.map(vector => (1 - vector.z) / 2),
            }));
        const progress = Math.max(0, Math.min(1, transition.progress));
        if (progress === 0) return start;
        if (progress === 1) return end;
        const values: Record<string, number> = {};
        Object.keys(start).forEach(key => { values[key] = start[key] + (end[key] - start[key]) * progress; });
        // Match the existing synth automation, including its shorter detune ramps.
        const octave = (value: number) => (Math.floor(value) - 5) * 12;
        const from = start.n + octave(start.oct);
        const to = end.n + octave(end.oct);
        const pitchProgress = synthesis.synth === 'granular' ? Math.min(1, progress * 10) : progress;
        if ('samplerLoop' in values) values.samplerLoop = Math.round(values.samplerLoop);
        if ('waveTable' in values) values.waveTable = Math.round(values.waveTable);
        const pitch = from + (to - from) * pitchProgress;
        values.n = pitch - octave(values.oct);
        if ('detune' in values) values.detune = start.detune + (end.detune - start.detune) * Math.min(1, progress * 10);
        ['cutoff', 'hicut', 'locut', ...(synthesis.synth === 'subtractive' ? ['rate'] : [])].forEach(key => {
            if (start[key] > 0 && end[key] > 0) values[key] = start[key] * (end[key] / start[key]) ** progress;
        });
        return values;
    }
    const values: Record<string, number> = {};
    ['xParams', 'yParams', 'zParams'].forEach(group => {
        synthesis.params[group].forEach(param => {
            const route = routes.find(item => item.param === param.id &&
                program.qubits.some(qubit => qubit.id === item.qubit));
            const position = route ? sourceValue(route, program, result) : 0;
            const normalized = param.values[0] + (param.values[1] - param.values[0]) * position;
            values[param.id] = scaleParamValue(param, normalized);
        });
    });
    ['envParams', 'modEnvParams'].forEach(group =>
        synthesis.params[group].forEach(param => { values[param.id] = scaleParamValue(param, param.values[0]); }));
    if ('bend' in values) values.n += values.bend;
    if (synthesis.synth === 'sampler' || synthesis.synth === 'granular') {
        values.begin = Math.min(values.begin, 0.99);
        values.end = Math.max(values.begin + 0.01, values.end);
    }
    return values;
}
