import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { batch } from 'react-redux';
import { useAppDispatch, useAppSelector } from '../app/hooks';
import type { MidiControlMessage } from '../performance/usePerformanceInput';
import { applyMidiAngle, applyMidiControl, isMidiAngle, mappingDestination, midiSource, MidiAngleMapping, MidiTarget } from './midiMappings';
import { replaceMidiMappings, setMidiMapping } from './midiSlice';

interface AngleControl {
    mappings: MidiAngleMapping[];
    target: number;
    sampled: number;
    output: number;
    receivedAt: number;
}

export function useMidiLearning(options: { onMeasure: () => void; onDrone?: () => void; onAudioStart: () => void }) {
    const dispatch = useAppDispatch();
    const midi = useAppSelector(state => state.midi);
    const qubits = useAppSelector(state => state.quantum.program.qubits);
    const transitioning = useAppSelector(state => !!state.quantum.transition);
    const pending = useRef<MidiTarget | null>(null);
    const values = useRef(new Map<string, number>());
    const angles = useRef(new Map<string, AngleControl>());
    const frame = useRef<number | null>(null);
    const deadline = useRef<number | null>(null);
    const monitor = useRef<MidiControlMessage | null>(null);
    const mounted = useRef(false);
    const [target, setTarget] = useState<MidiTarget | null>(null);
    const [message, setMessage] = useState<MidiControlMessage | null>(null);
    const [error, setError] = useState('');
    const callbacks = useRef(options);
    callbacks.current = options;

    const clearFrame = useCallback(() => {
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        if (deadline.current !== null) window.clearTimeout(deadline.current);
        frame.current = null;
        deadline.current = null;
    }, []);
    const clearAngles = useCallback(() => {
        clearFrame();
        angles.current.clear();
        monitor.current = null;
    }, [clearFrame]);
    const cancel = useCallback(() => {
        clearAngles();
        pending.current = null;
        if (mounted.current) {
            setTarget(null);
            setMessage(null);
            setError('');
        }
    }, [clearAngles]);
    useLayoutEffect(() => {
        mounted.current = true;
        const controlValues = values.current;
        return () => { mounted.current = false; pending.current = null; controlValues.clear(); clearAngles(); };
    }, [clearAngles]);
    useLayoutEffect(() => {
        values.current.clear();
        cancel();
    }, [cancel, midi.isEnabled, midi.activeInputID, midi.connectionRevision]);
    useLayoutEffect(clearAngles, [clearAngles, transitioning]);
    useLayoutEffect(() => {
        angles.current.forEach(({ mappings }, source) => {
            if (!mappings.some(mapping => midi.mappings?.includes(mapping))) angles.current.delete(source);
        });
    }, [midi.mappings]);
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
        clearAngles();
        pending.current = next;
        setTarget(next);
        setError('');
        callbacks.current.onAudioStart();
    };
    function scheduleAngles() {
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => flushAngles(false));
        // Audio still needs the latest CC when painting is suspended.
        deadline.current = window.setTimeout(() => flushAngles(true), 32);
    }
    function flushAngles(paintMissed: boolean) {
        clearFrame();
        if (!mounted.current) return;
        let settling = false;
        batch(() => {
            if (monitor.current) setMessage(monitor.current);
            monitor.current = null;
            dispatch((owner, getState) => {
                const state = getState();
                if (state.quantum.transition) {
                    angles.current.clear();
                    return;
                }
                const now = performance.now();
                angles.current.forEach(control => {
                    const { target, sampled, output, receivedAt, mappings } = control;
                    if (target === output) return;
                    const delta = target - output;
                    // Ease nearby ticks for one frame, then land exactly if the input stops.
                    const ease = !paintMissed && target !== sampled && target > 0 && target < 127 &&
                        Math.abs(delta) <= 4 && now - receivedAt < 32;
                    control.output = ease ? output + 0.65 * delta : target;
                    control.sampled = target;
                    settling = settling || ease;
                    for (const mapping of mappings) {
                        if (state.midi.mappings?.includes(mapping)) owner(applyMidiAngle(mapping, control.output));
                    }
                });
            });
        });
        if (settling) scheduleAngles();
    }
    const onControlChange = (event: MidiControlMessage) => {
        if (!mounted.current) return;
        const source = midiSource(event);
        const previous = values.current.get(source) || 0;
        values.current.set(source, event.value);
        if (pending.current) {
            setMessage(event);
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
            const state = getState();
            const mappings = state.midi.mappings?.filter(mapping => midiSource(mapping) === source) || [];
            const angleMappings = mappings.filter(isMidiAngle);
            const active = angleMappings.length > 0 && !state.quantum.transition;
            const control = angles.current.get(source);
            const now = performance.now();
            if (active && control && now - control.receivedAt < 48 &&
                angleMappings.length === control.mappings.length && angleMappings.every(mapping => control.mappings.includes(mapping))) {
                control.target = event.value;
                control.receivedAt = now;
                monitor.current = event;
                scheduleAngles();
            } else {
                monitor.current = null;
                setMessage(event);
                if (active) {
                    angles.current.set(source, { mappings: angleMappings, target: event.value, sampled: event.value,
                        output: event.value, receivedAt: now });
                    for (const mapping of angleMappings) owner(applyMidiAngle(mapping, event.value));
                }
            }
            mappings.forEach(mapping => {
                if (isMidiAngle(mapping)) return;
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
