import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { WebMidi } from 'webmidi';
import { PerformanceInputOptions, usePerformanceInput } from './usePerformanceInput';

jest.mock('webmidi', () => ({
    WebMidi: { enabled: true, getInputById: jest.fn(), enable: jest.fn(), disable: jest.fn() },
}));

class Input {
    listeners = new Map<string, Set<Function>>();
    addListener = jest.fn((name: string, fn: Function) => {
        if (!this.listeners.has(name)) this.listeners.set(name, new Set());
        this.listeners.get(name)!.add(fn);
    });
    removeListener = jest.fn((name: string, fn: Function) => this.listeners.get(name)?.delete(fn));
    emit(name: string, event: object = {}) {
        act(() => this.listeners.get(name)?.forEach(fn => fn(event)));
    }
}

let input: Input;
let options: PerformanceInputOptions;
let api: ReturnType<typeof usePerformanceInput>;
function Harness(props: PerformanceInputOptions) {
    api = usePerformanceInput(props);
    return null;
}
function mount() { return render(<Harness {...options} />); }
function note(channel = 1, number = 60, value = 0.8) {
    return { message: { channel }, note: { number }, value };
}
function cc(channel: number, rawValue: number, number = 64) {
    input.emit('controlchange', { message: { channel }, controller: { number }, rawValue });
}
beforeEach(() => {
    jest.clearAllMocks();
    input = new Input();
    options = { inputId: 'one', connectionRevision: 0, onNoteOn: jest.fn(),
        onNoteOff: jest.fn(), onAllNotesOff: jest.fn() };
    (WebMidi.getInputById as jest.Mock).mockReturnValue(input);
    Object.defineProperty(WebMidi, 'enabled', { configurable: true, value: true });
});

test('maps the 24 supplied keys and releases their original identity after transposition', () => {
    const view = mount();
    const codes = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB',
        'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'KeyQ', 'Digit2', 'KeyW', 'Digit3',
        'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU'];
    codes.forEach(code => fireEvent.keyDown(window, { code }));
    expect(api.heldNotes).toEqual(Array.from({ length: 24 }, (_, i) => 48 + i));
    view.rerender(<Harness {...options} baseNote={60} />);
    expect(options.onNoteOff).not.toHaveBeenCalled();
    codes.forEach(code => fireEvent.keyUp(window, { code }));
    expect(api.heldNotes).toEqual([]);
    expect(options.onNoteOff).toHaveBeenCalledTimes(24);
    fireEvent.keyDown(window, { code: 'KeyZ' });
    expect(options.onNoteOn).toHaveBeenLastCalledWith('keyboard:KeyZ', 60, 1);
});

test('ignores editable targets, repeats and modifiers but always releases owned keys', () => {
    const view = mount();
    ['input', 'textarea', 'select', 'div'].forEach(tag => {
        const element = document.createElement(tag);
        if (tag === 'div') element.setAttribute('contenteditable', 'true');
        document.body.appendChild(element);
        fireEvent.keyDown(element, { code: 'KeyZ' });
        element.remove();
    });
    ['repeat', 'ctrlKey', 'altKey', 'metaKey', 'isComposing'].forEach(flag =>
        fireEvent.keyDown(window, { code: 'KeyZ', [flag]: true }));
    expect(options.onNoteOn).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { code: 'KeyZ' });
    fireEvent.keyDown(window, { code: 'KeyZ' });
    const field = document.createElement('input');
    document.body.appendChild(field);
    fireEvent.keyUp(field, { code: 'KeyZ', ctrlKey: true });
    field.remove();
    expect(options.onNoteOn).toHaveBeenCalledTimes(1);
    expect(api.heldNotes).toEqual([]);
    view.unmount();
});

test('keeps independent sources and channels at one pitch; retriggers only the same ID', () => {
    mount();
    act(() => { api.press('screen:1', 60); api.press('screen:2', 60, 0.5); });
    input.emit('noteon', note(1));
    input.emit('noteon', note(2));
    expect(api.heldNotes).toEqual([60]);
    act(() => api.press('screen:1', 60));
    expect(options.onNoteOff).toHaveBeenCalledWith('screen:1');
    act(() => { api.release('screen:1'); api.release('screen:2'); });
    input.emit('noteoff', note(1));
    expect(api.heldNotes).toEqual([60]);
    input.emit('noteon', note(2, 60, 0));
    expect(api.heldNotes).toEqual([]);
});

test('defers pedal releases per channel and cancels stale sustained retriggers', () => {
    mount();
    cc(1, 127); cc(2, 127);
    input.emit('noteon', note(1));
    input.emit('noteon', note(2, 62));
    input.emit('noteoff', note(1));
    input.emit('noteon', note(2, 62, 0));
    expect(api.heldNotes).toEqual([60, 62]);
    cc(1, 63);
    expect(api.heldNotes).toEqual([62]);
    input.emit('noteon', note(2, 62));
    cc(2, 0);
    expect(api.heldNotes).toEqual([62]);
    input.emit('noteoff', note(2, 62));
    expect(api.heldNotes).toEqual([]);
});

test.each(['allnotesoff', 'allsoundoff', 120, 123])('emergency %s bypasses pedals', event => {
    mount();
    cc(1, 127);
    input.emit('noteon', note());
    input.emit('noteoff', note());
    act(() => api.press('screen:1', 64));
    if (typeof event === 'number') cc(1, 0, event);
    else input.emit(event);
    expect(api.heldNotes).toEqual([]);
    expect(options.onAllNotesOff).toHaveBeenCalledTimes(1);
});

test('clears on blur, hidden, disable, unmount and ignores stale API presses', () => {
    const view = mount();
    fireEvent.keyDown(window, { code: 'KeyZ' });
    fireEvent.blur(window);
    expect(api.heldNotes).toEqual([]);
    act(() => api.press('screen:1', 60));
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockRestore();
    expect(api.heldNotes).toEqual([]);
    act(() => api.press('screen:1', 60));
    view.rerender(<Harness {...options} enabled={false} />);
    expect(api.heldNotes).toEqual([]);
    act(() => api.press('screen:1', 60));
    fireEvent.keyDown(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([]);
    view.rerender(<Harness {...options} />);
    act(() => api.press('screen:1', 60));
    view.unmount();
    (options.onNoteOn as jest.Mock).mockClear();
    act(() => api.press('screen:2', 61));
    fireEvent.keyDown(window, { code: 'KeyZ' });
    expect(options.onNoteOn).not.toHaveBeenCalled();
    expect(options.onAllNotesOff).toHaveBeenCalledTimes(5);
});

test('rebinds device/revision precisely, preserves other listeners and uses fresh callbacks', () => {
    const other = jest.fn();
    input.addListener('noteon', other);
    const first = input;
    const view = mount();
    input.emit('noteon', note());
    const onNoteOff = jest.fn();
    view.rerender(<Harness {...options} onNoteOff={onNoteOff} />);
    input.emit('noteoff', note());
    expect(onNoteOff).toHaveBeenCalledWith('midi:one:1:60');
    expect(first.addListener).toHaveBeenCalledTimes(7);
    input.emit('noteon', note());
    input = new Input();
    (WebMidi.getInputById as jest.Mock).mockReturnValue(input);
    view.rerender(<Harness {...options} connectionRevision={1} />);
    expect(api.heldNotes).toEqual([]);
    expect(first.listeners.get('noteon')!.size).toBe(1);
    first.emit('noteon', note(1, 70));
    expect(api.heldNotes).toEqual([]);
    input.emit('noteon', note());
    view.rerender(<Harness {...options} inputId="two" connectionRevision={1} />);
    expect(api.heldNotes).toEqual([]);
    input.emit('noteon', note());
    expect(options.onNoteOn).toHaveBeenLastCalledWith('midi:two:1:60', 60, 0.8);
    view.unmount();
    expect(first.listeners.get('noteon')!.has(other)).toBe(true);
    expect(Array.from(input.listeners.values()).every(set => set.size === 0)).toBe(true);
    expect(WebMidi.enable).not.toHaveBeenCalled();
    expect(WebMidi.disable).not.toHaveBeenCalled();
});

test('forwards validated control bytes to the latest callback without rebinding the device', () => {
    const first = jest.fn();
    options.onControlChange = first;
    const view = mount();
    cc(2, 127, 21);
    expect(first).toHaveBeenLastCalledWith({ channel: 2, controller: 21, value: 127 });
    const next = jest.fn();
    view.rerender(<Harness {...options} onControlChange={next} />);
    input.emit('controlchange', { channel: 3, controller: { number: 22 }, value: 0.5 });
    expect(next).toHaveBeenLastCalledWith({ channel: 3, controller: 22, value: 64 });
    expect(input.addListener).toHaveBeenCalledTimes(6);
    for (const value of [-1, 128, 0.5, NaN]) cc(1, value, 21);
    for (const number of [-1, 128, 1.5, NaN]) cc(1, 64, number);
    cc(0, 64, 21);
    expect(next).toHaveBeenCalledTimes(1);
    input.emit('disconnected');
    cc(1, 64, 21);
    expect(next).toHaveBeenCalledTimes(1);
});

test('control callbacks coexist with CC64 while channel panic bypasses learning', () => {
    const control = jest.fn();
    options.onControlChange = control;
    mount();
    input.emit('noteon', note());
    cc(1, 127);
    input.emit('noteoff', note());
    expect(api.heldNotes).toEqual([60]);
    expect(control).toHaveBeenCalledWith({ channel: 1, controller: 64, value: 127 });
    cc(1, 0, 123);
    expect(api.heldNotes).toEqual([]);
    expect(control).toHaveBeenCalledTimes(1);
});

test('validates notes, IDs, velocities, channels and pedal values', () => {
    const view = mount();
    act(() => {
        [-1, 128, NaN, Infinity, 1.5].forEach(value => api.press('screen:1', value));
        [-1, 2, NaN, Infinity].forEach(value => api.press('screen:1', 60, value));
        api.press('', 60); api.press(' ', 60);
    });
    [0, 17, 1.5, NaN].forEach(channel => input.emit('noteon', note(channel)));
    input.emit('noteon', note(1, 128));
    input.emit('noteon', note(1, 60, NaN));
    expect(options.onNoteOn).not.toHaveBeenCalled();
    input.emit('noteon', { ...note(), rawValue: 64 });
    expect(options.onNoteOn).toHaveBeenCalledWith('midi:one:1:60', 60, 64 / 127);
    cc(1, 200);
    input.emit('noteoff', note());
    expect(api.heldNotes).toEqual([]);
    act(() => { api.press('screen:1', 60); api.press('screen:1', 60, 0); });
    expect(api.heldNotes).toEqual([]);
    view.rerender(<Harness {...options} baseNote={NaN} />);
    fireEvent.keyDown(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([]);
});

test('disconnect clears sounding notes; missing/disabled MIDI never requests access', () => {
    const view = mount();
    input.emit('noteon', note());
    input.emit('disconnected');
    input.emit('noteon', note());
    expect(api.heldNotes).toEqual([]);
    (WebMidi.getInputById as jest.Mock).mockReturnValue(undefined);
    view.rerender(<Harness {...options} connectionRevision={1} />);
    Object.defineProperty(WebMidi, 'enabled', { configurable: true, value: false });
    (WebMidi.getInputById as jest.Mock).mockClear();
    view.rerender(<Harness {...options} connectionRevision={2} />);
    fireEvent.keyDown(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([48]);
    expect(WebMidi.getInputById).not.toHaveBeenCalled();
    expect(WebMidi.enable).not.toHaveBeenCalled();
});

test('enabling latch is silent and never resurrects a released note', () => {
    const view = mount();
    act(() => { api.press('pointer:1', 60); api.release('pointer:1'); });
    (options.onNoteOn as jest.Mock).mockClear();
    view.rerender(<Harness {...options} latch />);
    expect(api.heldNotes).toEqual([]);
    expect(options.onNoteOn).not.toHaveBeenCalled();
    act(() => { api.press('pointer:1', 62); api.release('pointer:1'); });
    expect(api.heldNotes).toEqual([62]);
    view.rerender(<Harness {...options} />);
    expect(api.heldNotes).toEqual([]);
    view.rerender(<Harness {...options} latch />);
    expect(api.heldNotes).toEqual([]);
    expect(options.onNoteOn).toHaveBeenCalledTimes(1);
});

test('screen latch replaces notes across pointer reuse and independent sources', () => {
    options.latch = true;
    mount();
    expect(options.onNoteOn).not.toHaveBeenCalled();
    act(() => { api.press('pointer:1', 60); api.release('pointer:1'); });
    expect(api.heldNotes).toEqual([60]);
    expect(options.onNoteOff).not.toHaveBeenCalled();
    act(() => api.press('pointer:1', 62));
    expect(api.heldNotes).toEqual([62]);
    expect(options.onNoteOff).toHaveBeenCalledWith('pointer:1');
    act(() => api.release('pointer:1'));
    input.emit('noteon', note(1, 64));
    input.emit('noteoff', note(1, 64));
    expect(api.heldNotes).toEqual([64]);
    act(() => api.press('pointer:1', 65));
    expect(api.heldNotes).toEqual([65]);
    expect(options.onNoteOff).toHaveBeenCalledWith('midi:one:1:64');
    act(() => { api.release('pointer:1'); api.release('pointer:1'); });
    expect(api.heldNotes).toEqual([65]);
    act(() => api.releaseAll());
    expect(api.heldNotes).toEqual([]);
});

test('computer keyboard latch holds only the latest released key, including after transposition', () => {
    options.latch = true;
    const view = mount();
    fireEvent.keyDown(window, { code: 'KeyZ' });
    fireEvent.keyUp(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([48]);
    fireEvent.keyDown(window, { code: 'KeyX' });
    expect(api.heldNotes).toEqual([50]);
    view.rerender(<Harness {...options} baseNote={60} />);
    fireEvent.keyUp(window, { code: 'KeyX' });
    expect(api.heldNotes).toEqual([50]);
    fireEvent.keyDown(window, { code: 'KeyZ' });
    fireEvent.keyDown(window, { code: 'KeyZ', repeat: true });
    fireEvent.keyUp(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([60]);
    expect(options.onNoteOn).toHaveBeenCalledTimes(3);
});

test('MIDI latch replaces channels and treats velocity zero as a physical release', () => {
    options.latch = true;
    mount();
    input.emit('noteon', note());
    input.emit('noteon', note(1, 60, 0));
    expect(api.heldNotes).toEqual([60]);
    input.emit('noteon', note(2, 62));
    expect(api.heldNotes).toEqual([62]);
    input.emit('noteoff', note(1, 60));
    input.emit('noteoff', note(2, 62));
    expect(api.heldNotes).toEqual([62]);
    expect(options.onNoteOff).toHaveBeenCalledTimes(1);
    expect(options.onNoteOff).toHaveBeenCalledWith('midi:one:1:60');
});

test('disabling latch releases its note while retaining physically held polyphony', () => {
    options.latch = true;
    const view = mount();
    act(() => api.press('pointer:1', 60));
    fireEvent.keyDown(window, { code: 'KeyZ' });
    input.emit('noteon', note(2, 64));
    input.emit('noteoff', note(2, 64));
    expect(api.heldNotes).toEqual([48, 60, 64]);
    view.rerender(<Harness {...options} latch={false} />);
    expect(api.heldNotes).toEqual([48, 60]);
    act(() => api.release('pointer:1'));
    fireEvent.keyUp(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([]);
    expect(options.onAllNotesOff).not.toHaveBeenCalled();
});

test('disabling latch while its latest key is down keeps it until physical release', () => {
    const view = mount();
    fireEvent.keyDown(window, { code: 'KeyZ' });
    view.rerender(<Harness {...options} latch />);
    expect(options.onNoteOn).toHaveBeenCalledTimes(1);
    act(() => api.press('pointer:1', 60));
    view.rerender(<Harness {...options} latch={false} />);
    expect(api.heldNotes).toEqual([48, 60]);
    expect(options.onNoteOff).not.toHaveBeenCalled();
    act(() => api.release('pointer:1'));
    fireEvent.keyUp(window, { code: 'KeyZ' });
    expect(api.heldNotes).toEqual([]);
});

test('latch and channel pedals release independently without losing the latest note', () => {
    options.latch = true;
    const view = mount();
    cc(1, 127); cc(2, 127);
    input.emit('noteon', note(1, 60));
    input.emit('noteoff', note(1, 60));
    input.emit('noteon', note(2, 62));
    input.emit('noteoff', note(2, 62));
    expect(api.heldNotes).toEqual([60, 62]);
    cc(1, 0);
    expect(api.heldNotes).toEqual([62]);
    cc(2, 0);
    expect(api.heldNotes).toEqual([62]);
    cc(2, 127);
    input.emit('noteon', note(2, 62));
    input.emit('noteoff', note(2, 62));
    view.rerender(<Harness {...options} latch={false} />);
    expect(api.heldNotes).toEqual([62]);
    cc(1, 0);
    expect(api.heldNotes).toEqual([62]);
    cc(2, 0);
    expect(api.heldNotes).toEqual([]);
});

test('retriggering a pedal-held MIDI ID clears its stale release even with latch enabled', () => {
    options.latch = true;
    mount();
    cc(1, 127);
    input.emit('noteon', note());
    input.emit('noteoff', note());
    input.emit('noteon', note());
    act(() => { api.press('pointer:1', 62); api.release('pointer:1'); });
    cc(1, 0);
    expect(api.heldNotes).toEqual([60, 62]);
    input.emit('noteoff', note());
    expect(api.heldNotes).toEqual([62]);
});

test.each(['panic', 'allnotesoff', 'allsoundoff', 120, 123, 'blur', 'hidden', 'disconnected',
    'disable', 'revision', 'unmount'])('latch is silenced and cleared by %s', event => {
    options.latch = true;
    const view = mount();
    cc(1, 127);
    input.emit('noteon', note());
    input.emit('noteoff', note());
    act(() => { api.press('pointer:1', 64); api.release('pointer:1'); });
    const noteOn = options.onNoteOn as jest.Mock;
    noteOn.mockClear();
    if (typeof event === 'number') cc(1, 0, event);
    else if (event === 'panic') act(() => api.releaseAll());
    else if (event === 'blur') fireEvent.blur(window);
    else if (event === 'hidden') {
        const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        fireEvent(document, new Event('visibilitychange'));
        hidden.mockRestore();
    } else if (event === 'disable') view.rerender(<Harness {...options} enabled={false} />);
    else if (event === 'revision') view.rerender(<Harness {...options} connectionRevision={1} />);
    else if (event === 'unmount') view.unmount();
    else input.emit(event);
    expect(options.onNoteOff).toHaveBeenCalledWith('pointer:1');
    expect(options.onNoteOff).toHaveBeenCalledWith('midi:one:1:60');
    expect(options.onAllNotesOff).toHaveBeenCalledTimes(1);
    if (event === 'unmount') {
        act(() => api.press('pointer:1', 65));
    } else {
        expect(api.heldNotes).toEqual([]);
        view.rerender(<Harness {...options} latch={false} />);
        view.rerender(<Harness {...options} latch />);
        expect(api.heldNotes).toEqual([]);
    }
    expect(noteOn).not.toHaveBeenCalled();
});

test('invalid latch presses and unmatched releases cannot replace the held note', () => {
    options.latch = true;
    mount();
    act(() => { api.press('pointer:1', 60); api.release('pointer:1'); });
    act(() => {
        [-1, 128, NaN, Infinity, 1.5].forEach(value => api.press('pointer:2', value));
        [-1, 2, NaN, Infinity].forEach(value => api.press('pointer:2', 62, value));
        api.press('', 62); api.press(' ', 62);
        api.release('pointer:2');
        api.press('pointer:2', 62, 0);
    });
    input.emit('noteon', note(0, 64));
    input.emit('noteon', note(1, 64, NaN));
    input.emit('noteoff', note(2, 60));
    expect(api.heldNotes).toEqual([60]);
    expect(options.onNoteOn).toHaveBeenCalledTimes(1);
    expect(options.onNoteOff).not.toHaveBeenCalled();
});
