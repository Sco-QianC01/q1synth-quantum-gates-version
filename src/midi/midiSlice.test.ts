import { configureStore } from '@reduxjs/toolkit';
import { EventEmitter } from 'events';
import { WebMidi } from 'webmidi';
import midiReducer, {
  connectMidi, enableMidi, getMidiConnectionRevision, getMidiError, setActiveInput,
} from './midiSlice';

jest.mock('webmidi', () => {
  const EventEmitter = require('events').EventEmitter;
  return {
    WebMidi: Object.assign(new EventEmitter(), {
      enabled: false,
      inputs: [],
      enable: jest.fn(),
      disable: jest.fn(),
    }),
  };
});

const midi = WebMidi as unknown as EventEmitter & {
  enabled: boolean;
  inputs: { id: string; name: string }[];
  enable: jest.Mock;
  disable: jest.Mock;
};
const input = (id: string, name = id) => ({ id, name });
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const makeStore = () => configureStore({ reducer: { midi: midiReducer } });
const cleanups: (() => void)[] = [];
function mount(store: ReturnType<typeof makeStore>) {
  const cleanup = connectMidi(store.dispatch);
  cleanups.push(cleanup);
  return cleanup;
}
function ports(event: 'connected' | 'disconnected', inputs: typeof midi.inputs) {
  midi.inputs = inputs;
  midi.emit(event, { type: event });
}

beforeEach(() => {
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true, value: jest.fn(),
  });
  midi.enabled = false;
  midi.inputs = [];
  midi.enable.mockReset();
  midi.enable.mockImplementation(async () => { midi.enabled = true; });
  midi.disable.mockClear();
});

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup());
  expect(midi.disable).not.toHaveBeenCalled();
  expect(midi.listenerCount('connected')).toBe(0);
  expect(midi.listenerCount('disconnected')).toBe(0);
});

test('refreshes devices attached after startup and preserves a valid selection', async () => {
  const store = makeStore();
  mount(store);
  await flush();
  expect(store.getState().midi.isEnabled).toBe(true);
  ports('connected', [input('a'), input('max', 'from Max 1')]);
  expect(store.getState().midi.activeInputID).toBe('max');
  store.dispatch(setActiveInput('a'));
  ports('connected', [...midi.inputs, input('b')]);
  expect(store.getState().midi.activeInputID).toBe('a');
  expect(store.getState().midi.inputs).toHaveLength(3);
  ports('disconnected', [input('a'), input('max', 'from Max 1')]);
  expect(store.getState().midi.activeInputID).toBe('a');
  ports('disconnected', [input('max', 'from Max 1')]);
  expect(store.getState().midi.activeInputID).toBe('max');
  ports('disconnected', []);
  expect(store.getState().midi.activeInputID).toBe('');
});

test('unrelated hotplug and repeated refresh preserve the selected connection revision', async () => {
  const store = makeStore();
  const a = input('a');
  const b = input('b');
  midi.inputs = [a];
  mount(store);
  await flush();
  const revision = store.getState().midi.connectionRevision!;
  ports('connected', [a, b]);
  expect(store.getState().midi.inputs).toEqual([a, b]);
  expect(store.getState().midi.connectionRevision).toBe(revision);
  ports('disconnected', [a]);
  expect(store.getState().midi.inputs).toEqual([a]);
  expect(store.getState().midi.activeInputID).toBe('a');
  expect(store.getState().midi.connectionRevision).toBe(revision);
  await store.dispatch(enableMidi() as any);
  store.dispatch(setActiveInput('a'));
  expect(store.getState().midi.connectionRevision).toBe(revision);
});

test('same ID replacement and actual disconnection change revision', async () => {
  const store = makeStore();
  const a = input('a');
  const b = input('b');
  midi.inputs = [a, b];
  mount(store);
  await flush();
  const revision = store.getState().midi.connectionRevision!;
  ports('disconnected', [b]);
  expect(store.getState().midi.activeInputID).toBe('b');
  expect(store.getState().midi.connectionRevision).toBe(revision + 1);
  ports('connected', [b, a]);
  expect(store.getState().midi.activeInputID).toBe('b');
  expect(store.getState().midi.connectionRevision).toBe(revision + 1);
  // Some hosts report a replacement Input object under the same ID directly.
  const selected = store.getState().midi.activeInputID;
  ports('connected', [input('b'), input('a')]);
  expect(store.getState().midi.activeInputID).toBe(selected);
  expect(store.getState().midi.connectionRevision).toBe(revision + 2);
  ports('disconnected', []);
  expect(store.getState().midi.activeInputID).toBe('');
  expect(store.getState().midi.connectionRevision).toBe(revision + 3);
  ports('connected', [input('b')]);
  expect(store.getState().midi.activeInputID).toBe(selected);
  expect(store.getState().midi.connectionRevision).toBe(revision + 4);
});

test('changing selection increments revision once without rebinding on unrelated hotplug', async () => {
  const store = makeStore();
  const a = input('a');
  const b = input('b');
  midi.inputs = [a, b];
  mount(store);
  await flush();
  const revision = store.getState().midi.connectionRevision!;
  store.dispatch(setActiveInput('b'));
  expect(store.getState().midi.connectionRevision).toBe(revision + 1);
  ports('connected', [a, b, input('c')]);
  expect(store.getState().midi.activeInputID).toBe('b');
  expect(store.getState().midi.connectionRevision).toBe(revision + 1);
});

test('current input port events rebind even when its ID and object are reused', async () => {
  const store = makeStore();
  const a = { ...input('a'), type: 'input', state: 'connected' };
  midi.inputs = [a];
  mount(store);
  await flush();
  let revision = store.getState().midi.connectionRevision!;
  midi.emit('connected', { port: { id: 'a', type: 'output' } });
  expect(store.getState().midi.connectionRevision).toBe(revision);
  a.state = 'disconnected';
  midi.emit('disconnected', { port: a });
  expect(store.getState().midi.connectionRevision).toBe(++revision);
  a.state = 'connected';
  midi.emit('connected', { port: a });
  expect(store.getState().midi.connectionRevision).toBe(++revision);
  ports('connected', [a]);
  expect(store.getState().midi.connectionRevision).toBe(revision);
});

test('repeated mounts share initialization and remove only owned listeners', async () => {
  const store = makeStore();
  const external = jest.fn();
  midi.addListener('connected', external);
  const first = mount(store);
  const second = mount(store);
  await flush();
  expect(midi.enable).toHaveBeenCalledTimes(1);
  expect(midi.listenerCount('connected')).toBe(2);
  expect(midi.listenerCount('disconnected')).toBe(1);
  first();
  first();
  expect(midi.listenerCount('disconnected')).toBe(1);
  second();
  expect(midi.listenerCount('connected')).toBe(1);
  const before = store.getState();
  ports('connected', [input('late')]);
  expect(external).toHaveBeenCalledTimes(1);
  expect(store.getState()).toBe(before);
  midi.removeListener('connected', external);
  mount(store);
  await flush();
  expect(store.getState().midi.activeInputID).toBe('late');
  expect(midi.listenerCount('disconnected')).toBe(1);
});

test.each(['resolve', 'reject'])('unmount during pending enable ignores %s', async outcome => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  midi.enable.mockImplementation(() => new Promise<void>((yes, no) => {
    resolve = () => { midi.enabled = true; yes(); };
    reject = no;
  }));
  const store = makeStore();
  const dispatch = jest.spyOn(store, 'dispatch');
  const cleanup = mount(store);
  // connectMidi dispatches a read-only thunk to identify this store's middleware owner.
  dispatch.mockClear();
  cleanup();
  if (outcome === 'resolve') resolve();
  else reject(new Error('permission denied'));
  await flush();
  expect(dispatch).not.toHaveBeenCalled();
  expect(midi.listenerCount('connected')).toBe(0);
});

test('pending unmount/remount keeps only the new owner active', async () => {
  let finish!: () => void;
  midi.enable.mockImplementation(() => new Promise<void>(resolve => {
    finish = () => { midi.enabled = true; resolve(); };
  }));
  const store = makeStore();
  mount(store)();
  mount(store);
  finish();
  await flush();
  expect(midi.enable).toHaveBeenCalledTimes(1);
  expect(store.getState().midi.connectionRevision).toBe(0);
  expect(midi.listenerCount('connected')).toBe(1);
});

test('different stores release independently', async () => {
  const first = makeStore();
  const second = makeStore();
  const release = mount(first);
  mount(second);
  await flush();
  release();
  const before = first.getState();
  ports('connected', [input('b')]);
  expect(first.getState()).toBe(before);
  expect(second.getState().midi.activeInputID).toBe('b');
});

test('legacy thunk still initializes and retains a valid chosen input', async () => {
  const store = makeStore();
  store.dispatch(setActiveInput('b'));
  midi.inputs = [input('max', 'from Max 1'), input('b')];
  await store.dispatch(enableMidi() as any);
  expect(store.getState().midi.activeInputID).toBe('b');
  expect(store.getState().midi.isEnabled).toBe(true);
  expect(getMidiConnectionRevision(store.getState() as any)).toBe(2);
});

test('enable failure clears stale devices and selection', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = makeStore();
  store.dispatch(setActiveInput('stale'));
  midi.enable.mockRejectedValueOnce(new Error('permission denied'));
  mount(store);
  await flush();
  expect(store.getState().midi).toMatchObject({
    isEnabled: false, inputs: [], activeInputID: '',
  });
  error.mockRestore();
});

test('manual retry after mounted denial installs topology listeners exactly once', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = makeStore();
  const external = jest.fn();
  midi.addListener('connected', external);
  midi.enable.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
  const first = mount(store);
  const second = mount(store);
  await flush();
  expect(midi.listenerCount('disconnected')).toBe(0);
  await Promise.all([
    store.dispatch(enableMidi() as any),
    store.dispatch(enableMidi() as any),
  ]);
  expect(midi.enable).toHaveBeenCalledTimes(2);
  expect(midi.listenerCount('connected')).toBe(2);
  expect(midi.listenerCount('disconnected')).toBe(1);
  await store.dispatch(enableMidi() as any);
  expect(midi.listenerCount('connected')).toBe(2);
  expect(midi.listenerCount('disconnected')).toBe(1);
  let revision = store.getState().midi.connectionRevision!;
  ports('connected', [input('retry')]);
  expect(store.getState().midi.activeInputID).toBe('retry');
  expect(store.getState().midi.connectionRevision).toBe(++revision);
  first();
  ports('disconnected', []);
  expect(store.getState().midi.activeInputID).toBe('');
  expect(store.getState().midi.connectionRevision).toBe(++revision);
  second();
  const before = store.getState();
  ports('connected', [input('external-only')]);
  expect(store.getState()).toBe(before);
  expect(external).toHaveBeenCalledTimes(2);
  expect(midi.listenerCount('connected')).toBe(1);
  midi.removeListener('connected', external);
  log.mockRestore();
});

test.each(['NotAllowedError', 'SecurityError', 'NetworkError'])(
  'reports %s and clears the error on successful manual retry', async name => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const store = makeStore();
    midi.enable.mockRejectedValueOnce(new DOMException('MIDI unavailable', name));
    mount(store);
    await flush();
    expect(getMidiError(store.getState() as any)).toBe(
      name === 'NetworkError' ? 'connection' : 'denied');
    expect(store.getState().midi.isEnabled).toBe(false);
    await store.dispatch(enableMidi() as any);
    expect(store.getState().midi.isEnabled).toBe(true);
    expect(getMidiError(store.getState() as any)).toBeNull();
    log.mockRestore();
  });

test('unsupported MIDI clears stale selection and can retry if support becomes available', async () => {
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true, value: undefined,
  });
  const store = makeStore();
  store.dispatch(setActiveInput('stale'));
  mount(store);
  await flush();
  expect(store.getState().midi).toMatchObject({
    isEnabled: false, error: 'unsupported', inputs: [], activeInputID: '',
  });
  await store.dispatch(enableMidi() as any);
  expect(getMidiError(store.getState() as any)).toBe('unsupported');
  expect(midi.enable).not.toHaveBeenCalled();
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true, value: jest.fn(),
  });
  await store.dispatch(enableMidi() as any);
  expect(getMidiError(store.getState() as any)).toBeNull();
  ports('connected', [input('supported')]);
  expect(store.getState().midi.activeInputID).toBe('supported');
  expect(midi.listenerCount('connected')).toBe(1);
});

test('unmounted compatibility thunk reports denial and unsupported status without listeners', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = makeStore();
  expect(getMidiError({ midi: { isEnabled: false } } as any)).toBeNull();
  midi.enable.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  await store.dispatch(enableMidi() as any);
  expect(getMidiError(store.getState() as any)).toBe('denied');
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true, value: undefined,
  });
  await store.dispatch(enableMidi() as any);
  expect(getMidiError(store.getState() as any)).toBe('unsupported');
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true, value: jest.fn(),
  });
  await store.dispatch(enableMidi() as any);
  expect(getMidiError(store.getState() as any)).toBeNull();
  expect(midi.listenerCount('connected')).toBe(0);
  log.mockRestore();
});

test.each(['resolve', 'reject'])('unmount during manual retry ignores late %s', async outcome => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = makeStore();
  midi.enable.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  const cleanup = mount(store);
  await flush();
  let finish!: () => void;
  let fail!: (error: Error) => void;
  midi.enable.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
    finish = () => { midi.enabled = true; resolve(); };
    fail = reject;
  }));
  const pending = store.dispatch(enableMidi() as any);
  cleanup();
  const before = store.getState();
  if (outcome === 'resolve') finish();
  else fail(new Error('retry failed'));
  await pending;
  expect(store.getState()).toBe(before);
  expect(midi.listenerCount('connected')).toBe(0);
  log.mockRestore();
});

test('pending retry remount installs listeners only for the new mounted owner', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = makeStore();
  midi.enable.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  const cleanup = mount(store);
  await flush();
  let finish!: () => void;
  midi.enable.mockImplementationOnce(() => new Promise<void>(resolve => {
    finish = () => { midi.enabled = true; resolve(); };
  }));
  const retry = store.dispatch(enableMidi() as any);
  cleanup();
  mount(store);
  const revision = store.getState().midi.connectionRevision!;
  finish();
  await retry;
  await flush();
  expect(store.getState().midi.connectionRevision).toBe(revision);
  expect(midi.listenerCount('connected')).toBe(1);
  ports('connected', [input('new-owner')]);
  expect(store.getState().midi.activeInputID).toBe('new-owner');
  log.mockRestore();
});

test('different stores retry and own topology listeners independently', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const first = makeStore();
  const second = makeStore();
  midi.enable.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
  const releaseFirst = mount(first);
  mount(second);
  await flush();
  expect(midi.enable).toHaveBeenCalledTimes(1);
  await first.dispatch(enableMidi() as any);
  expect(first.getState().midi.isEnabled).toBe(true);
  expect(getMidiError(second.getState() as any)).toBe('denied');
  expect(midi.listenerCount('connected')).toBe(1);
  await second.dispatch(enableMidi() as any);
  expect(getMidiError(second.getState() as any)).toBeNull();
  expect(midi.listenerCount('connected')).toBe(2);
  releaseFirst();
  const before = first.getState();
  ports('connected', [input('second-only')]);
  expect(first.getState()).toBe(before);
  expect(second.getState().midi.activeInputID).toBe('second-only');
  expect(midi.listenerCount('connected')).toBe(1);
  log.mockRestore();
});
