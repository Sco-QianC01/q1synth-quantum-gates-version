import { configureStore, ThunkAction, Action } from '@reduxjs/toolkit';
import dataReducer from '../data/dataSlice';
import midiReducer from '../midi/midiSlice';
import qasmReducer from '../qasm/qasmSlice';
import synthesisReducer from '../synthesis/synthesisSlice';
import quantumReducer from '../quantum/quantumSlice';
import { audioMiddleware } from '../synthesis/audioMiddleware';

export const store = configureStore({
    reducer: {
        data: dataReducer,
        midi: midiReducer,
        qasm: qasmReducer,
        synthesis: synthesisReducer,
        quantum: quantumReducer
    },
    middleware: getDefaultMiddleware => getDefaultMiddleware().concat(audioMiddleware),
});

export type AppDispatch = typeof store.dispatch;
export type RootState = ReturnType<typeof store.getState>;
export type AppThunk<ReturnType = void> = ThunkAction<
    ReturnType,
    RootState,
    unknown,
    Action<string>
>;
