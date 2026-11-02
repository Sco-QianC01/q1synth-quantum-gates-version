import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { QuantumProgram, QuantumResult } from '../quantum/model';
import type { SynthesisState } from '../synthesis/synthesisSlice';
import { scaleParamValue } from '../synthesis/mapping';
import { removeQubit, replaceProgram } from '../quantum/quantumSlice';
import { validateQuantumProgram } from '../quantum/model';

export const components = ['x', 'y', 'z', 'p1', 'radius'] as const;
export type Component = typeof components[number];
export interface Route { param: string; qubit: string; component: Component }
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
            return [...state.filter(route => route.param !== payload.param), payload];
        },
        disconnectRoute(state, { payload }: PayloadAction<string>) {
            return state.filter(route => route.param !== payload);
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
export const { setRoute, disconnectRoute, replaceRoutes } = slice.actions;
export default slice.reducer;

type QuantumControls = Pick<QuantumResult, 'blochVectors' | 'marginalProbabilities'>;
export function sourceValue(route: Route, program: QuantumProgram, result: QuantumControls) {
    const index = program.qubits.findIndex(qubit => qubit.id === route.qubit);
    if (index < 0) return 0;
    if (route.component === 'p1') return result.marginalProbabilities[index];
    const value = result.blochVectors[index][route.component];
    return route.component === 'radius' ? value : (value + 1) / 2;
}

export function formatQuantumParams(
    synthesis: SynthesisState, routes: Routes, program: QuantumProgram, result: QuantumControls,
): Record<string, number> {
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
    if (synthesis.synth === 'granular') {
        values.begin = Math.min(values.begin, 0.99);
        values.end = Math.max(values.begin + 0.01, values.end);
    }
    return values;
}
