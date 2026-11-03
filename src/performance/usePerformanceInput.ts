import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ControlChangeMessageEvent, NoteMessageEvent, WebMidi } from 'webmidi';

export interface MidiControlMessage { channel: number; controller: number; value: number }
export interface PerformanceInputOptions {
    inputId: string;
    connectionRevision: number;
    baseNote?: number;
    onNoteOn: (id: string, note: number, velocity: number) => void;
    onNoteOff: (id: string) => void;
    onAllNotesOff: () => void;
    onControlChange?: (message: MidiControlMessage) => void;
    enabled?: boolean;
    latch?: boolean;
}

const codes = [
    'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB',
    'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'KeyQ', 'Digit2', 'KeyW', 'Digit3',
    'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU',
];
const validNote = (note: number) => Number.isInteger(note) && note >= 0 && note <= 127;
const validChannel = (channel: number) => Number.isInteger(channel) && channel >= 1 && channel <= 16;

function editable(target: EventTarget | null) {
    if (!(target instanceof Element)) return false;
    const element = target.closest('input, textarea, select, [contenteditable]');
    return !!element && (element.matches('input, textarea, select') ||
        element.getAttribute('contenteditable') !== 'false');
}

/** Velocity is 0..1. Callers own unique IDs; reserve "keyboard:" and "midi:" for this hook.
 * latch defaults to false; only the latest played note is held after release.
 * heldNotes contains unique sounding pitches, including pedal-sustained and latched notes.
 */
export function usePerformanceInput(options: PerformanceInputOptions) {
    const { inputId, connectionRevision, enabled = true } = options;
    const current = useRef(options);
    current.current = options;
    const mounted = useRef(false);
    const notes = useRef(new Map<string, number>());
    const keys = useRef(new Set<string>());
    const pedals = useRef(new Set<number>());
    const sustained = useRef(new Map<string, number>());
    const physical = useRef(new Set<string>());
    const latched = useRef<string>();
    const [heldNotes, setHeldNotes] = useState<number[]>([]);

    const refresh = useCallback(() => {
        if (mounted.current) {
            setHeldNotes(Array.from(new Set(notes.current.values())).sort((a, b) => a - b));
        }
    }, []);

    const stop = useCallback((id: string) => {
        sustained.current.delete(id);
        if (latched.current === id) latched.current = undefined;
        if (!notes.current.delete(id)) return;
        refresh();
        current.current.onNoteOff(id);
    }, [refresh]);

    const release = useCallback((id: string) => {
        physical.current.delete(id);
        if ((current.current.latch && latched.current === id) || sustained.current.has(id)) return;
        stop(id);
    }, [stop]);

    const press = useCallback((id: string, note: number, velocity = 1) => {
        if (!mounted.current || current.current.enabled === false ||
            typeof id !== 'string' || !id.trim() || !validNote(note) ||
            !Number.isFinite(velocity) || velocity < 0 || velocity > 1) return;
        if (velocity === 0) {
            release(id);
            return;
        }
        const previous = latched.current;
        if (previous !== undefined && previous !== id) {
            latched.current = undefined;
            if (!physical.current.has(previous) && !sustained.current.has(previous)) stop(previous);
        }
        stop(id);
        physical.current.add(id);
        if (current.current.latch) latched.current = id;
        notes.current.set(id, note);
        refresh();
        current.current.onNoteOn(id, note, velocity);
    }, [refresh, release, stop]);

    useLayoutEffect(() => {
        if (options.latch || latched.current === undefined) return;
        const id = latched.current;
        latched.current = undefined;
        if (!physical.current.has(id) && !sustained.current.has(id)) stop(id);
    }, [options.latch, stop]);

    const releaseAll = useCallback(() => {
        const ids = Array.from(notes.current.keys());
        notes.current.clear();
        keys.current.clear();
        pedals.current.clear();
        sustained.current.clear();
        physical.current.clear();
        latched.current = undefined;
        refresh();
        ids.forEach(id => current.current.onNoteOff(id));
        current.current.onAllNotesOff();
    }, [refresh]);

    useLayoutEffect(() => {
        mounted.current = true;
        refresh();
        const keyDown = (event: KeyboardEvent) => {
            const index = codes.indexOf(event.code);
            if (!enabled || index < 0 || event.repeat || event.ctrlKey || event.altKey ||
                event.metaKey || event.isComposing || editable(event.target) ||
                keys.current.has(event.code)) return;
            const { baseNote: base = 48 } = current.current;
            if (!validNote(base) || !validNote(base + index)) return;
            event.preventDefault();
            keys.current.add(event.code);
            press(`keyboard:${event.code}`, base + index);
        };
        const keyUp = (event: KeyboardEvent) => {
            // Release owned keys even if focus or modifier state changed after keydown.
            if (!keys.current.delete(event.code)) return;
            event.preventDefault();
            release(`keyboard:${event.code}`);
        };
        const visibility = () => {
            if (document.hidden) releaseAll();
        };
        window.addEventListener('keydown', keyDown);
        window.addEventListener('keyup', keyUp);
        window.addEventListener('blur', releaseAll);
        document.addEventListener('visibilitychange', visibility);

        const input = enabled && inputId && WebMidi.enabled ? WebMidi.getInputById(inputId) : undefined;
        let listening = true;
        const midiId = (channel: number, note: number) => `midi:${inputId}:${channel}:${note}`;
        const noteOff = (event: NoteMessageEvent) => {
            const channel = event.message?.channel ?? event.channel;
            if (!listening || !validChannel(channel) || !validNote(event.note?.number)) return;
            const id = midiId(channel, event.note.number);
            if (pedals.current.has(channel) && notes.current.has(id)) {
                sustained.current.set(id, channel);
            }
            release(id);
        };
        const noteOn = (event: NoteMessageEvent) => {
            const channel = event.message?.channel ?? event.channel;
            if (!listening || !validChannel(channel) || !validNote(event.note?.number)) return;
            const velocity = event.rawValue === undefined ? event.value : event.rawValue / 127;
            if (typeof velocity !== 'number' || !Number.isFinite(velocity) ||
                velocity < 0 || velocity > 1) return;
            if (velocity === 0) noteOff(event);
            else press(midiId(channel, event.note.number), event.note.number, velocity);
        };
        const control = (event: ControlChangeMessageEvent) => {
            const channel = event.message?.channel ?? event.channel;
            if (!listening || !validChannel(channel)) return;
            const controller = event.controller?.number;
            if (!Number.isInteger(controller) || controller < 0 || controller > 127) return;
            if (controller === 120 || controller === 123) {
                releaseAll();
                return;
            }
            const normalized = event.value;
            const value = event.rawValue === undefined
                ? typeof normalized === 'number' && Number.isFinite(normalized) && normalized >= 0 && normalized <= 1
                    ? Math.round(normalized * 127) : NaN
                : event.rawValue;
            if (!Number.isInteger(value) || value < 0 || value > 127) return;
            current.current.onControlChange?.({ channel, controller, value });
            if (controller === 64) {
                if (value >= 64) pedals.current.add(channel);
                else {
                    pedals.current.delete(channel);
                    sustained.current.forEach((heldChannel, id) => {
                        if (heldChannel === channel) {
                            sustained.current.delete(id);
                            if (!physical.current.has(id)) release(id);
                        }
                    });
                }
            }
        };
        const emergency = () => {
            if (listening) releaseAll();
        };
        const disconnected = () => {
            listening = false;
            releaseAll();
        };
        if (input) {
            input.addListener('noteon', noteOn);
            input.addListener('noteoff', noteOff);
            input.addListener('controlchange', control);
            // WebMidi emits channel-mode events separately from controlchange.
            input.addListener('allnotesoff', emergency);
            input.addListener('allsoundoff', emergency);
            input.addListener('disconnected', disconnected);
        }
        return () => {
            listening = false;
            mounted.current = false;
            window.removeEventListener('keydown', keyDown);
            window.removeEventListener('keyup', keyUp);
            window.removeEventListener('blur', releaseAll);
            document.removeEventListener('visibilitychange', visibility);
            if (input) {
                input.removeListener('noteon', noteOn);
                input.removeListener('noteoff', noteOff);
                input.removeListener('controlchange', control);
                input.removeListener('allnotesoff', emergency);
                input.removeListener('allsoundoff', emergency);
                input.removeListener('disconnected', disconnected);
            }
            releaseAll();
        };
    }, [inputId, connectionRevision, enabled, press, release, releaseAll, refresh]);

    return { heldNotes, press, release, releaseAll };
}
