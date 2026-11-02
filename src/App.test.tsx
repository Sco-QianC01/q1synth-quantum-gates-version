import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import App from './App';
import { connectMidi } from './midi/midiSlice';

const mockDispatch = jest.fn();
const mockDisconnectMidi = jest.fn();
jest.mock('./app/hooks', () => ({
    useAppDispatch: () => mockDispatch,
    useAppSelector: (selector: any) => selector({
        data: { mode: 'advanced', isFullScreen: false },
        qasm: { isMeasuring: false },
        synthesis: { qubit: { x: 0, y: 0, z: 0 } },
    }),
}));
jest.mock('./features/controller/Controller', () => ({ Controller: () => null }));
jest.mock('./features/sidePanel/SidePanel', () => ({ SidePanel: () => null }));
jest.mock('./features/loading/Loading', () => ({ Loading: () => null }));
jest.mock('./midi/midiSlice', () => ({ connectMidi: jest.fn(() => mockDisconnectMidi) }));
jest.mock('./qasm/socket', () => ({ connectSocQasm: jest.fn() }));
jest.mock('./osc/socket', () => ({ connectOsc: jest.fn(), sendXyz: jest.fn() }));

beforeEach(() => {
    jest.clearAllMocks();
    (connectMidi as jest.Mock).mockReturnValue(mockDisconnectMidi);
});

test('renders the synth title and mode controls', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => [] });
    const { getByText } = render(<MemoryRouter><App /></MemoryRouter>);
    expect(getByText('量子合成器')).toBeInTheDocument();
    expect(getByText('简单模式')).toBeInTheDocument();
    expect(getByText('高级模式')).toBeInTheDocument();
    expect(getByText('随机设置')).toBeInTheDocument();
    await act(async () => { await Promise.resolve(); });
    expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('removes window listeners when the app unmounts', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => [] });
    const removeListener = jest.spyOn(window, 'removeEventListener');
    const view = render(<MemoryRouter><App /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { view.unmount(); });
    expect(removeListener).toHaveBeenCalledWith('keydown', expect.any(Function));
    removeListener.mockRestore();
});

test('keeps the selected classic mode when the window becomes narrow', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => [] });
    render(<MemoryRouter><App /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    mockDispatch.mockClear();
    fireEvent(window, new Event('resize'));
    expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'data/setMode', payload: 'simple' });
});

test('keeps the app usable when the sample manifest is unavailable', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<MemoryRouter><App /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    expect(view.getByText('量子合成器')).toBeInTheDocument();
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

test('releases an optional OSC connection on unmount', async () => {
    const release = jest.fn();
    const { connectOsc } = require('./osc/socket');
    connectOsc.mockReturnValue(release);
    global.fetch = jest.fn().mockResolvedValue({ json: async () => [] });
    const view = render(<MemoryRouter initialEntries={['/?ensemble=true']}><App /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    expect(connectOsc).toHaveBeenCalledTimes(1);
    expect(connectOsc.mock.results[0].value).toBe(release);
    await act(async () => { view.unmount(); });
    expect(release).toHaveBeenCalledTimes(1);
});

test('owns one MIDI connection across route changes and releases it on unmount', async () => {
    let navigate: ReturnType<typeof useNavigate>;
    function Navigation() {
        navigate = useNavigate();
        return null;
    }
    global.fetch = jest.fn().mockResolvedValue({ json: async () => [] });
    const view = render(<MemoryRouter><Navigation /><App /></MemoryRouter>);
    await act(async () => { await Promise.resolve(); });
    expect(connectMidi).toHaveBeenCalledTimes(1);
    expect(connectMidi).toHaveBeenCalledWith(mockDispatch);
    await act(async () => { navigate('/?ensemble=true&id=2'); });
    expect(connectMidi).toHaveBeenCalledTimes(1);
    expect(mockDisconnectMidi).not.toHaveBeenCalled();
    await act(async () => { view.unmount(); });
    expect(mockDisconnectMidi).toHaveBeenCalledTimes(1);
});
