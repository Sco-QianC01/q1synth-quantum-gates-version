import { configureStore } from '@reduxjs/toolkit';
import { EventEmitter } from 'events';
import { WebMidi } from 'webmidi';
import midiReducer, {
  connectMidi, enableMidi, getMidiConnectionRevision, setActiveInput,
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

test('same ID reconnection changes revision even when the selected ID is unchanged', async () => {
  const store = makeStore();
  midi.inputs = [input('a'), input('b')];
  mount(store);
  await flush();
  const revision = store.getState().midi.connectionRevision!;
  ports('disconnected', [input('b')]);
  ports('connected', [input('b'), input('a')]);
  expect(store.getState().midi.activeInputID).toBe('b');
  expect(store.getState().midi.connectionRevision).toBe(revision + 2);
  // Some hosts report a replacement Input object under the same ID directly.
  const selected = store.getState().midi.activeInputID;
  ports('connected', [input('b'), input('a')]);
  expect(store.getState().midi.activeInputID).toBe(selected);
  expect(store.getState().midi.connectionRevision).toBe(revision + 3);
  ports('disconnected', []);
  ports('connected', [input('b')]);
  expect(store.getState().midi.activeInputID).toBe(selected);
  expect(store.getState().midi.connectionRevision).toBe(revision + 5);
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
  expect(store.getState().midi.connectionRevision).toBe(1);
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
  expect(getMidiConnectionRevision(store.getState() as any)).toBe(1);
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
