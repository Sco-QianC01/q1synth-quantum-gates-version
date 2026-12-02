import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../app/hooks';
import type { MidiControlMessage } from '../performance/usePerformanceInput';
import { applyMidiControl, mappingDestination, midiSource, MidiTarget } from './midiMappings';
import { replaceMidiMappings, setMidiMapping } from './midiSlice';

export function useMidiLearning(options: { onMeasure: () => void; onDrone?: () => void; onAudioStart: () => void }) {
    const dispatch = useAppDispatch();
    const midi = useAppSelector(state => state.midi);
    const qubits = useAppSelector(state => state.quantum.program.qubits);
    const pending = useRef<MidiTarget | null>(null);
    const values = useRef(new Map<string, number>());
    const mounted = useRef(false);
    const [target, setTarget] = useState<MidiTarget | null>(null);
    const [message, setMessage] = useState<MidiControlMessage | null>(null);
    const [error, setError] = useState('');
    const callbacks = useRef(options);
    callbacks.current = options;

    const cancel = useCallback(() => {
        pending.current = null;
        if (mounted.current) {
            setTarget(null);
            setMessage(null);
            setError('');
        }
    }, []);
    useLayoutEffect(() => {
        mounted.current = true;
        const controlValues = values.current;
        return () => { mounted.current = false; pending.current = null; controlValues.clear(); };
    }, []);
    useLayoutEffect(() => {
        values.current.clear();
        cancel();
    }, [cancel, midi.activeInputID, midi.connectionRevision]);
    useEffect(() => {
        const exists = (item: MidiTarget) => !item.qubit || qubits.some(qubit => qubit.id === item.qubit);
        if (pending.current && !exists(pending.current)) cancel();
        const mappings = midi.mappings || [];
        const retained = mappings.filter(exists);
        if (retained.length !== mappings.length) dispatch(replaceMidiMappings(retained));
    }, [qubits, midi.mappings, dispatch, cancel]);

    const learn = (next: MidiTarget) => {
        if (!midi.isEnabled || !midi.activeInputID) return;
        if (pending.current && mappingDestination(pending.current) === mappingDestination(next)) {
            cancel();
            return;
        }
        pending.current = next;
        setTarget(next);
        setError('');
        callbacks.current.onAudioStart();
    };
    const onControlChange = (event: MidiControlMessage) => {
        if (!mounted.current) return;
        const source = midiSource(event);
        const previous = values.current.get(source) || 0;
        values.current.set(source, event.value);
        setMessage(event);
        if (pending.current) {
            if (event.controller === 64 || event.controller >= 120) {
                setError(event.controller === 64 ? 'CC64 已用于延音' : '此 CC 为通道控制消息');
                return;
            }
            const learned = { ...pending.current, channel: event.channel, controller: event.controller };
            pending.current = null;
            setTarget(null);
            setError('');
            dispatch(setMidiMapping(learned));
            return;
        }
        dispatch((owner, getState) => {
            getState().midi.mappings?.forEach(mapping => {
                if (midiSource(mapping) !== source) return;
                if (mapping.target === 'measure' || mapping.target === 'drone') {
                    if (previous < 64 && event.value >= 64) {
                        if (mapping.target === 'measure') callbacks.current.onMeasure();
                        else callbacks.current.onDrone?.();
                    }
                } else owner(applyMidiControl(mapping, event.value));
            });
        });
    };
    return { target, message, error, learn, cancel, onControlChange, values: values.current };
}
