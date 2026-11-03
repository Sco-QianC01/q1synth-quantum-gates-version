import type { AppThunk } from '../app/store';
import type { QuantumProgram } from '../quantum/model';
import { getQuantumDisplayVectors, rotateQubit } from '../quantum/quantumSlice';
import { rotationBetween } from '../quantum/rotation';
import { setParam } from '../synthesis/synthesisSlice';

export type MidiTarget = { target: 'theta' | 'phi'; qubit: string } |
    { target: 'volume' | 'measure'; qubit?: never };
export type MidiMapping = MidiTarget & { controller: number; channel: number };

export function mappingDestination(target: MidiTarget): string {
    return JSON.stringify([target.target, target.qubit]);
}

export function isMidiMapping(value: unknown): value is MidiMapping {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const mapping = value as MidiMapping;
    if (!Number.isInteger(mapping.controller) || mapping.controller < 0 ||
        mapping.controller > 119 || mapping.controller === 64 ||
        !Number.isInteger(mapping.channel) || mapping.channel < 1 || mapping.channel > 16) return false;
    if (mapping.target === 'theta' || mapping.target === 'phi') {
        return typeof mapping.qubit === 'string' && mapping.qubit.trim().length > 0;
    }
    return (mapping.target === 'volume' || mapping.target === 'measure') && !('qubit' in mapping);
}

export function validateMidiMappings(value: unknown, program?: QuantumProgram): value is MidiMapping[] {
    if (!Array.isArray(value) || value.length > 14) return false;
    const destinations = new Set<string>();
    const sources = new Set<string>();
    for (let i = 0; i < value.length; i++) {
        if (!Object.prototype.hasOwnProperty.call(value, i)) return false;
        const mapping = value[i];
        if (!isMidiMapping(mapping) || (mapping.qubit !== undefined && program &&
            !program.qubits.some(qubit => qubit.id === mapping.qubit))) return false;
        const destination = mappingDestination(mapping);
        const source = `${mapping.channel}:${mapping.controller}`;
        if (destinations.has(destination) || sources.has(source)) return false;
        destinations.add(destination);
        sources.add(source);
    }
    return true;
}

export const applyMidiControl = (mapping: MidiMapping, value: number): AppThunk => (dispatch, getState) => {
    if (!isMidiMapping(mapping) || !Number.isInteger(value) || value < 0 || value > 127) return;
    if (mapping.target === 'volume') {
        dispatch(setParam({ id: 'volume', valuesI: 0, value: value / 127 }));
        return;
    }
    if (mapping.target === 'measure') return;
    const qubit = mapping.qubit;
    if (qubit === undefined) return;
    const state = getState();
    if (state.quantum.transition) return;
    const index = state.quantum.program.qubits.findIndex(item => item.id === qubit);
    if (index < 0) return;
    const from = getQuantumDisplayVectors(state)[index];
    if (!from || from.radius < 1e-8) return;
    const theta = mapping.target === 'theta' ? value / 127 * Math.PI :
        Math.acos(Math.max(-1, Math.min(1, from.z / from.radius)));
    const phi = mapping.target === 'phi' ? (value < 64 ? (value - 64) / 64 : (value - 64) / 63) * Math.PI :
        Math.atan2(from.y, from.x);
    const to = {
        x: from.radius * Math.sin(theta) * Math.cos(phi),
        y: from.radius * Math.sin(theta) * Math.sin(phi),
        z: from.radius * Math.cos(theta),
        radius: from.radius,
    };
    dispatch(rotateQubit({ id: qubit, delta: rotationBetween(from, to) }));
};
