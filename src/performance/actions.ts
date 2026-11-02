import { createAction } from '@reduxjs/toolkit';

export const noteOn = createAction<{ id: string; note: number; velocity: number }>('performance/noteOn');
export const noteOff = createAction<string>('performance/noteOff');
export const allNotesOff = createAction('performance/allNotesOff');
export const stopDrone = createAction('performance/stopDrone');
