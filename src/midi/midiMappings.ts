import type { AppThunk } from '../app/store';
import type { QuantumProgram } from '../quantum/model';
import { setOutputAngle, setQubitAngle } from '../quantum/quantumSlice';
import { setParam } from '../synthesis/synthesisSlice';

export const envelopeTargets = ['a', 'd', 's', 'r', 'moda', 'modd', 'mods', 'modr'] as const;
type GlobalTarget = typeof envelopeTargets[number] | 'volume' | 'measure' | 'drone';
export type MidiTarget = { target: 'theta' | 'phi' | 'lambda'; qubit: string } |
    { target: GlobalTarget; qubit?: never };
export type MidiMapping = MidiTarget & { controller: number; channel: number; unipolar?: true };

export function mappingDestination(target: MidiTarget): string {
    return JSON.stringify([target.target, target.qubit]);
}

export const midiSource = ({ channel, controller }: Pick<MidiMapping, 'channel' | 'controller'>) => `${channel}:${controller}`;

export const isMidiTrigger = (target: MidiTarget['target']) => target === 'measure' || target === 'drone';

export type MidiAngleMapping = Extract<MidiMapping, { qubit: string }>;
export function isMidiAngle(mapping: MidiMapping): mapping is MidiAngleMapping {
    return mapping.target === 'theta' || mapping.target === 'phi' || mapping.target === 'lambda';
}

export function referenceMidiMappings(qubit: string): MidiMapping[] {
    const globals: GlobalTarget[] = ['volume', ...envelopeTargets, 'measure', 'drone'];
    const axes = ['theta', 'phi', 'lambda'] as const;
    return [
        ...globals.map((target, controller) => ({ target, controller, channel: 1 })),
        ...axes.map((target, i) => ({ target, qubit, controller: 11 + i, channel: 1,
            ...(target === 'phi' ? { unipolar: true as const } : {}) })),
    ];
}

export function addMissingMappings(existing: MidiMapping[], defaults: MidiMapping[]): MidiMapping[] {
    return [...existing, ...defaults.filter(candidate => !existing.some(mapping =>
        mappingDestination(mapping) === mappingDestination(candidate) || midiSource(mapping) === midiSource(candidate)))];
}

export function isMidiMapping(value: unknown): value is MidiMapping {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const mapping = value as MidiMapping;
    if ('unipolar' in mapping && (mapping.target !== 'phi' || mapping.unipolar !== true)) return false;
    if (!Number.isInteger(mapping.controller) || mapping.controller < 0 ||
        mapping.controller > 119 || mapping.controller === 64 ||
        !Number.isInteger(mapping.channel) || mapping.channel < 1 || mapping.channel > 16) return false;
    if (mapping.target === 'theta' || mapping.target === 'phi' || mapping.target === 'lambda') {
        return typeof mapping.qubit === 'string' && mapping.qubit.trim().length > 0;
    }
    return (mapping.target === 'volume' || isMidiTrigger(mapping.target) ||
        envelopeTargets.some(target => target === mapping.target)) && !('qubit' in mapping);
}

export function validateMidiMappings(value: unknown, program?: QuantumProgram): value is MidiMapping[] {
    if (!Array.isArray(value) || value.length > 29) return false;
    const qubits = new Set<string>();
    const destinations = new Set<string>();
    const sources = new Map<string, boolean>();
    for (let i = 0; i < value.length; i++) {
        if (!Object.prototype.hasOwnProperty.call(value, i)) return false;
        const mapping = value[i];
        if (!isMidiMapping(mapping) || (mapping.qubit !== undefined && program &&
            !program.qubits.some(qubit => qubit.id === mapping.qubit))) return false;
        const destination = mappingDestination(mapping);
        const source = midiSource(mapping);
        if (mapping.qubit !== undefined) qubits.add(mapping.qubit);
        if (qubits.size > 6) return false;
        const trigger = isMidiTrigger(mapping.target);
        if (destinations.has(destination) || (sources.has(source) && (trigger || sources.get(source)))) return false;
        destinations.add(destination);
        sources.set(source, trigger);
    }
    return true;
}

export const applyMidiControl = (mapping: MidiMapping, value: number): AppThunk => dispatch => {
    if (!isMidiMapping(mapping) || !Number.isInteger(value) || value < 0 || value > 127) return;
    if (isMidiTrigger(mapping.target)) return;
    if (!isMidiAngle(mapping)) {
        dispatch(setParam({ id: mapping.target, valuesI: 0, value: value / 127 }));
        return;
    }
    dispatch(applyMidiAngle(mapping, value));
};

export const applyMidiAngle = (mapping: MidiAngleMapping, value: number): AppThunk => (dispatch, getState) => {
    if (!isMidiMapping(mapping) || !Number.isFinite(value) || value < 0 || value > 127 || getState().quantum.transition) return;
    const angle = mapping.target !== 'phi' || mapping.unipolar ? value / 127 :
        (value - 64) / (value < 64 ? 64 : 63);
    if (mapping.target === 'lambda') {
        dispatch(setQubitAngle({ id: mapping.qubit, axis: 'lambda', value: angle * Math.PI }));
        return;
    }
    dispatch(setOutputAngle(mapping.qubit, mapping.target, angle * Math.PI));
};
