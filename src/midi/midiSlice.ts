import { createSlice, Dispatch, PayloadAction } from '@reduxjs/toolkit';
import type { RootState, AppThunk } from '../app/store';
import { Input, PortEvent, WebMidi } from 'webmidi';
import { isMidiTrigger, isMidiMapping, mappingDestination, midiSource, validateMidiMappings } from './midiMappings';
import type { MidiMapping, MidiTarget } from './midiMappings';
import { replaceProgram } from '../quantum/quantumSlice';
import { validateQuantumProgram } from '../quantum/model';

export interface MidiInput {
  id: string;
  name: string;
}

export interface MidiState {
  isEnabled: boolean;
  inputs: MidiInput[];
  activeInputID: string;
  // Optional for state restored from versions without connection tracking.
  connectionRevision?: number;
  error?: 'unsupported' | 'denied' | 'connection' | null;
  mappings?: MidiMapping[];
}

const initialState: MidiState = {
  isEnabled: false,
  inputs: [],
  activeInputID: '',
  connectionRevision: 0,
  error: null,
  mappings: [],
};

export const midiSlice = createSlice({
  name: 'midi',
  initialState,
  reducers: {
    setMidiMapping: (state, { payload }: PayloadAction<MidiMapping>) => {
      if (!isMidiMapping(payload)) return;
      const mappings = (state.mappings || []).filter(mapping =>
        mappingDestination(mapping) !== mappingDestination(payload) &&
        !(midiSource(mapping) === midiSource(payload) && (isMidiTrigger(mapping.target) || isMidiTrigger(payload.target))));
      mappings.push(payload);
      if (validateMidiMappings(mappings)) state.mappings = mappings;
    },
    removeMidiMapping: (state, { payload }: PayloadAction<MidiTarget>) => {
      if (!isMidiMapping({ ...payload, controller: 0, channel: 1 })) return;
      state.mappings = (state.mappings || []).filter(mapping =>
        mappingDestination(mapping) !== mappingDestination(payload));
    },
    replaceMidiMappings: (state, { payload }: PayloadAction<MidiMapping[]>) => {
      if (validateMidiMappings(payload)) state.mappings = payload;
    },
    setMidiStatus: (state, action: PayloadAction<boolean>) => {
      state.isEnabled = action.payload;
      if (action.payload) state.error = null;
    },
    setMidiInputs: (state, action: PayloadAction<MidiInput[]>) => {
      state.inputs = action.payload;
    },
    setActiveInput: (state, action: PayloadAction<string>) => {
      if (state.activeInputID !== action.payload) {
        state.connectionRevision = (state.connectionRevision || 0) + 1;
      }
      state.activeInputID = action.payload;
    },
    refreshMidiConnection: (state, action: PayloadAction<{
      isEnabled: boolean;
      inputs: MidiInput[];
      rebind: boolean;
      error?: MidiState['error'];
    }>) => {
      const previousID = state.activeInputID;
      state.isEnabled = action.payload.isEnabled;
      state.inputs = action.payload.inputs;
      state.error = action.payload.error || null;
      if (!state.inputs.some(input => input.id === state.activeInputID)) {
        const preferred = state.inputs.find(input => input.name === 'from Max 1');
        state.activeInputID = preferred?.id || state.inputs[0]?.id || '';
      }
      if (state.activeInputID !== previousID || action.payload.rebind) {
        state.connectionRevision = (state.connectionRevision || 0) + 1;
      }
    },
  },
  extraReducers: builder => {
    builder.addCase(replaceProgram, (state, { payload }) => {
      if (!validateQuantumProgram(payload)) return;
      state.mappings = (state.mappings || []).filter(mapping => mapping.qubit === undefined ||
        payload.qubits.some(qubit => qubit.id === mapping.qubit));
    });
  },
});

export const {
  setMidiStatus, setMidiInputs, setActiveInput, setMidiMapping, removeMidiMapping, replaceMidiMappings,
} = midiSlice.actions;

export const getMidiStatus = (state: RootState) => state.midi.isEnabled;
export const getMidiInputs = (state: RootState) => state.midi.inputs;
export const getActiveMidiInput = (state: RootState) => state.midi.activeInputID;
export const getMidiConnectionRevision = (state: RootState) =>
  state.midi.connectionRevision || 0;
export const getMidiError = (state: RootState) => state.midi.error || null;

let pendingEnable: Promise<unknown> | null = null;

async function ensureMidiEnabled() {
  if (WebMidi.enabled) return;
  if (!pendingEnable) pendingEnable = WebMidi.enable();
  const pending = pendingEnable;
  try {
    await pending;
  } finally {
    if (pendingEnable === pending) pendingEnable = null;
  }
}

// Keep native objects outside Redux and isolate snapshots between stores.
const inputSnapshots = new WeakMap<Dispatch, Map<string, { input: Input; state: string }>>();

function refreshMidi(dispatch: Dispatch, isEnabled = WebMidi.enabled,
  error: MidiState['error'] = null, event?: PortEvent) {
  (dispatch as Dispatch & ((thunk: AppThunk) => void))((owner, getState) => {
    const inputs = isEnabled ? WebMidi.inputs : [];
    const id = getState().midi.activeInputID;
    const input = inputs.find(input => input.id === id);
    const previous = inputSnapshots.get(owner)?.get(id);
    const rebind = input !== previous?.input || input?.state !== previous?.state ||
      (event?.port?.type === 'input' && event.port.id === id);
    inputSnapshots.set(owner, new Map(inputs.map(input =>
      [input.id, { input, state: input.state }])));
    owner(midiSlice.actions.refreshMidiConnection({
      isEnabled,
      inputs: inputs.map(({ id, name }) => ({ id, name })),
      rebind,
      error,
    }));
  });
}

const supportsMidi = () =>
  WebMidi.enabled || (typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess);

async function initializeMidi(dispatch: Dispatch, ready: () => void,
  active: () => boolean = () => true) {
  if (!supportsMidi()) {
    if (active()) refreshMidi(dispatch, false, 'unsupported');
    return;
  }
  try {
    await ensureMidiEnabled();
    if (active()) ready();
  } catch (error) {
    if (!active()) return;
    console.error('Failed to enable WebMIDI:', error);
    const name = (error as { name?: string } | null)?.name;
    refreshMidi(dispatch, false,
      name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'connection');
  }
}

const connections = new Map<Dispatch, {
  users: number;
  enable: () => Promise<void>;
  dispose: () => void;
}>();

// Retry through the mounted owner so successful permission grants also restore hotplug.
export const enableMidi = (): AppThunk<Promise<void>> => (dispatch) =>
  connections.get(dispatch)?.enable() ||
  initializeMidi(dispatch, () => refreshMidi(dispatch));

export function connectMidi(dispatch: Dispatch): () => void {
  // Thunks receive a middleware dispatch wrapper, not the public store.dispatch.
  const owner = (dispatch as Dispatch & ((thunk: AppThunk<Dispatch>) => Dispatch))(
    innerDispatch => innerDispatch);
  let connection = connections.get(owner);
  if (!connection) {
    let disposed = false;
    let listening = false;
    let pending: Promise<void> | null = null;
    const refresh = (event?: PortEvent) => {
      if (!disposed) refreshMidi(dispatch, WebMidi.enabled, null, event);
    };
    const current = {
      users: 0,
      enable: () => {
        if (!pending) {
          pending = initializeMidi(dispatch, () => {
            if (!listening) {
              WebMidi.addListener('connected', refresh);
              WebMidi.addListener('disconnected', refresh);
              listening = true;
            }
            refresh();
          }, () => !disposed).finally(() => { pending = null; });
        }
        return pending;
      },
      dispose: () => {
        disposed = true;
        connections.delete(owner);
        WebMidi.removeListener('connected', refresh);
        WebMidi.removeListener('disconnected', refresh);
      },
    };
    connections.set(owner, current);
    connection = current;
    void current.enable();
  }
  const current = connection;
  current.users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--current.users === 0) current.dispose();
  };
}

export default midiSlice.reducer;
