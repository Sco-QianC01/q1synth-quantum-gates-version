import { createSlice, PayloadAction } from '@reduxjs/toolkit';

const slice = createSlice({
    name: 'project',
    initialState: { name: '未命名工程', saved: '', storageRead: false },
    reducers: {
        setProjectName(state, action: PayloadAction<string>) { state.name = action.payload.slice(0, 80); },
        setSavedProject(state, action: PayloadAction<string>) { state.saved = action.payload; },
        markStorageRead(state) { state.storageRead = true; },
    },
});
export const { setProjectName, setSavedProject, markStorageRead } = slice.actions;
export default slice.reducer;
