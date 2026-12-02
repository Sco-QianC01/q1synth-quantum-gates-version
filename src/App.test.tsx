import React from 'react';
import { act, render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import App from './App';
import { connectMidi } from './midi/midiSlice';

const mockDispatch = jest.fn();
const mockDisconnectMidi = jest.fn();
jest.mock('./app/hooks', () => ({ useAppDispatch: () => mockDispatch }));
jest.mock('./features/workbench/Workbench', () => () => <main aria-label="量子工作台" />);
jest.mock('./midi/midiSlice', () => ({ connectMidi: jest.fn(() => mockDisconnectMidi) }));

beforeEach(() => {
    jest.clearAllMocks();
    (connectMidi as jest.Mock).mockReturnValue(mockDisconnectMidi);
    global.fetch = jest.fn().mockResolvedValue({ json: async () => [] });
});

test('legacy URLs and host data open the quantum workbench', async () => {
    window.qusynth = { mode: 'advanced', isFullScreen: true, preset: 0, destination: 0, shouldRecord: false };
    try {
        const view = render(<MemoryRouter initialEntries={['/?mode=advanced&qasm=1&ensemble=true']}><App /></MemoryRouter>);
        expect(await view.findByRole('main', { name: '量子工作台' })).toBeInTheDocument();
        expect(view.queryByText('单量子版')).not.toBeInTheDocument();
        expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'data/setData' }));
        expect(global.fetch).toHaveBeenCalledTimes(1);
    } finally { delete window.qusynth; }
});

test('keeps the workbench usable when the sample manifest is unavailable', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<MemoryRouter><App /></MemoryRouter>);
    expect(await view.findByRole('main', { name: '量子工作台' })).toBeInTheDocument();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
});

test('normalizes paths from older Windows sample manifests', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => ['\\samples\\test.wav'] });
    render(<MemoryRouter><App /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
        type: 'synthesis/updateSamples', payload: [origin + '/samples/test.wav'],
    }));
});

test('keeps one MIDI connection across route changes and releases it on unmount', async () => {
    const disconnect = jest.fn();
    (connectMidi as jest.Mock).mockReturnValueOnce(disconnect);
    let navigate: ReturnType<typeof useNavigate>;
    function Navigation() {
        navigate = useNavigate();
        return null;
    }
    const view = render(<MemoryRouter><Navigation /><App /></MemoryRouter>);
    await view.findByRole('main', { name: '量子工作台' });
    expect(connectMidi).toHaveBeenCalledTimes(1);
    await act(async () => { navigate('/?ensemble=true&id=2'); });
    expect(connectMidi).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();
    await act(async () => { view.unmount(); });
    expect(disconnect).toHaveBeenCalledTimes(1);
});
