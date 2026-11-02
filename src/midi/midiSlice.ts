import { createSlice, Dispatch, PayloadAction } from '@reduxjs/toolkit';
import type { RootState, AppThunk } from '../app/store';
import { WebMidi } from 'webmidi';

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
}

const initialState: MidiState = {
  isEnabled: false,
  inputs: [],
  activeInputID: '',
  connectionRevision: 0,
};

export const midiSlice = createSlice({
  name: 'midi',
  initialState,
  reducers: {
    setMidiStatus: (state, action: PayloadAction<boolean>) => {
      state.isEnabled = action.payload;
    },
    setMidiInputs: (state, action: PayloadAction<MidiInput[]>) => {
      state.inputs = action.payload;
    },
    setActiveInput: (state, action: PayloadAction<string>) => {
      state.activeInputID = action.payload;
    },
    refreshMidiConnection: (state, action: PayloadAction<{
      isEnabled: boolean;
      inputs: MidiInput[];
    }>) => {
      state.isEnabled = action.payload.isEnabled;
      state.inputs = action.payload.inputs;
      if (!state.inputs.some(input => input.id === state.activeInputID)) {
        const preferred = state.inputs.find(input => input.name === 'from Max 1');
        state.activeInputID = preferred?.id || state.inputs[0]?.id || '';
      }
      state.connectionRevision = (state.connectionRevision || 0) + 1;
    },
  },
});

export const { setMidiStatus, setMidiInputs, setActiveInput } = midiSlice.actions;

export const getMidiStatus = (state: RootState) => state.midi.isEnabled;
export const getMidiInputs = (state: RootState) => state.midi.inputs;
export const getActiveMidiInput = (state: RootState) => state.midi.activeInputID;
export const getMidiConnectionRevision = (state: RootState) =>
  state.midi.connectionRevision || 0;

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

function refreshMidi(dispatch: Dispatch, isEnabled = WebMidi.enabled) {
  dispatch(midiSlice.actions.refreshMidiConnection({
    isEnabled,
    inputs: isEnabled ? WebMidi.inputs.map(({ id, name }) => ({ id, name })) : [],
  }));
}

const supportsMidi = () =>
  WebMidi.enabled || (typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess);

// Compatibility snapshot; mounted consumers should use connectMidi for owned listeners.
export const enableMidi = (): AppThunk<Promise<void>> => async (dispatch) => {
  if (!supportsMidi()) return;
  try {
    await ensureMidiEnabled();
    refreshMidi(dispatch);
  } catch (error) {
    console.error('Failed to enable WebMIDI:', error);
    refreshMidi(dispatch, false);
  }
};

const connections = new Map<Dispatch, { users: number; dispose: () => void }>();

export function connectMidi(dispatch: Dispatch): () => void {
  let connection = connections.get(dispatch);
  if (!connection) {
    let disposed = false;
    const refresh = () => {
      if (!disposed) refreshMidi(dispatch);
    };
    const current = {
      users: 0,
      dispose: () => {
        disposed = true;
        connections.delete(dispatch);
        WebMidi.removeListener('connected', refresh);
        WebMidi.removeListener('disconnected', refresh);
      },
    };
    connections.set(dispatch, current);
    connection = current;
    void (async () => {
      if (!supportsMidi()) return;
      try {
        await ensureMidiEnabled();
        if (disposed) return;
        WebMidi.addListener('connected', refresh);
        WebMidi.addListener('disconnected', refresh);
        refresh();
      } catch (error) {
        if (disposed) return;
        console.error('Failed to enable WebMIDI:', error);
        refreshMidi(dispatch, false);
      }
    })();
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
