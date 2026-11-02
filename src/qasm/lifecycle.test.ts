export {}

const mockSockets: any[] = []
jest.mock('socket.io-client', () => ({
    io: () => {
        const listeners: Record<string, Set<Function>> = {}
        const socket: any = {
            connected: false,
            id: 'mock',
            on: (event: string, fn: Function) => {
                (listeners[event] || (listeners[event] = new Set())).add(fn)
                return socket
            },
            off: (event: string, fn: Function) => {
                listeners[event] && listeners[event].delete(fn)
                return socket
            },
            fire: (event: string, ...args: any[]) => {
                if (event === 'connect') socket.connected = true
                if (event === 'disconnect') socket.connected = false
                Array.from(listeners[event] || []).forEach(fn => fn(...args))
            },
            count: (event: string) => (listeners[event] || new Set()).size,
            connect: jest.fn(),
            disconnect: jest.fn(() => { socket.connected = false }),
            emit: jest.fn()
        }
        mockSockets.push(socket)
        return socket
    }
}))
jest.mock('tone', () => ({
    Transport: {
        scheduleRepeat: jest.fn(() => 1),
        start: () => ({ stop: jest.fn() }),
        once: jest.fn(),
        clear: jest.fn(),
        off: jest.fn(),
        stop: jest.fn()
    },
    Draw: { schedule: jest.fn() }
}))
jest.mock('../functions/utils', () => ({
    degreesToRadians: (x: number) => x,
    tossWeightedCoin: () => true,
    mapToRange: () => 0.5
}))
jest.mock('../synthesis/synthesisSlice', () => ({
    incrementQubitBy: jest.fn(), stop: jest.fn(), play: jest.fn(), setDisabled: jest.fn(),
    collapseSynth: (value: any) => ({ type: 'collapse', payload: value })
}))
jest.mock('../data/dataSlice', () => ({
    toggleIsFullScreen: jest.fn(), setData: jest.fn()
}))

const { connectSocQasm } = require('./socket')
const { handleMeasure } = require('./measure')

const dispatch = jest.fn()
const args: any = {
    x: 90, y: 0, z: 0, dur: 1, mode: 'normal', isFullScreen: true,
    destination: null, storedDestination: 0, useQasm: true,
    mintData: {}, backend: 'mock', shouldRecord: false, dispatch
}

beforeEach(() => {
    jest.useFakeTimers()
    dispatch.mockClear()
    require('tone').Transport.scheduleRepeat.mockReturnValue(1)
})
afterEach(() => jest.useRealTimers())

test('connection listeners remain stable and status follows disconnect', () => {
    const socket = mockSockets[0]
    connectSocQasm(jest.fn(), dispatch as any)
    connectSocQasm(jest.fn(), dispatch as any)
    expect(socket.count('connect')).toBe(1)
    expect(socket.count('disconnect')).toBe(1)
    expect(socket.count('response')).toBe(1)
    socket.fire('connect')
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'qasm/setQasmStatus', payload: true }))
    socket.fire('disconnect')
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'qasm/setQasmStatus', payload: false }))
})

test('disconnected measurement falls back locally without connecting', async () => {
    const count = mockSockets.length
    await handleMeasure(args)
    expect(mockSockets).toHaveLength(count)
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'collapse', payload: expect.objectContaining({ x: 0 }) }))
})

test.each(['timeout', 'disconnect', 'connect_error', 'socket_error', 'escape', 'error', 'success'])(
    '%s settles once and removes measurement resources', async outcome => {
        mockSockets[0].fire('connect')
        const remove = jest.spyOn(window, 'removeEventListener')
        const pending = handleMeasure(args)
        const socket = mockSockets[mockSockets.length - 1]
        socket.fire('connect')
        if (outcome === 'timeout') jest.advanceTimersByTime(10000)
        if (outcome === 'disconnect') socket.fire('disconnect')
        if (outcome === 'connect_error') socket.fire('connect_error', 'error')
        if (outcome === 'socket_error') socket.fire('error', 'error')
        if (outcome === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        if (outcome === 'error') {
            socket.fire('response', ['error', 'failure'])
            jest.advanceTimersByTime(3000)
        }
        if (outcome === 'success') {
            socket.fire('response', ['counts', '1'])
            socket.fire('response', ['counts', '0'])
            jest.advanceTimersByTime(3000)
        }
        await pending
        expect(socket.count('response')).toBe(0)
        expect(socket.count('disconnect')).toBe(0)
        expect(socket.count('connect_error')).toBe(0)
        expect(socket.count('error')).toBe(0)
        expect(socket.disconnect).toHaveBeenCalledTimes(1)
        expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function))
        expect(jest.getTimerCount()).toBe(0)
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
            type: 'collapse', payload: expect.objectContaining({ x: outcome === 'success' ? 1 : 0 })
        }))
        remove.mockRestore()
    }
)

test('a late response on a retired connection cannot settle the next measurement', async () => {
    mockSockets[0].fire('connect')
    const first = handleMeasure(args)
    const oldSocket = mockSockets[mockSockets.length - 1]
    oldSocket.fire('connect')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await first
    dispatch.mockClear()
    const second = handleMeasure(args)
    const newSocket = mockSockets[mockSockets.length - 1]
    newSocket.fire('connect')
    oldSocket.fire('response', ['counts', '1'])
    jest.advanceTimersByTime(3000)
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'collapse' }))
    newSocket.fire('response', ['counts', '0'])
    jest.advanceTimersByTime(3000)
    await second
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'collapse', payload: expect.objectContaining({ x: 0 }) }))
})

test('invalid measurement data falls back locally instead of producing NaN', async () => {
    mockSockets[0].fire('connect')
    const pending = handleMeasure(args)
    const socket = mockSockets[mockSockets.length - 1]
    socket.fire('connect')
    socket.fire('response', ['counts', 'invalid'])
    jest.advanceTimersByTime(3000)
    await pending
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
        type: 'collapse', payload: expect.objectContaining({ x: 0 })
    }))
})

test('cancelling a pending backend request closes it without starting a fallback sound', async () => {
    mockSockets[0].fire('connect')
    const controller = new AbortController()
    const pending = handleMeasure({ ...args, signal: controller.signal })
    const socket = mockSockets[mockSockets.length - 1]
    controller.abort()
    await pending
    expect(socket.count('response')).toBe(0)
    expect(socket.disconnect).toHaveBeenCalledTimes(1)
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'collapse' }))
    expect(jest.getTimerCount()).toBe(0)
})

test('cancelling an audible measurement removes its transport work and ignores late frames', async () => {
    const Tone = require('tone')
    const controller = new AbortController()
    await handleMeasure({ ...args, useQasm: false, signal: controller.signal })
    const onStop = Tone.Transport.once.mock.calls.slice(-1)[0][1]
    const onTick = Tone.Transport.scheduleRepeat.mock.calls.slice(-1)[0][0]
    onTick(0)
    const onDraw = Tone.Draw.schedule.mock.calls.slice(-1)[0][0]
    controller.abort()
    expect(Tone.Transport.clear).toHaveBeenCalledWith(1)
    expect(Tone.Transport.off).toHaveBeenCalledWith('stop', onStop)
    expect(Tone.Transport.stop).toHaveBeenCalled()
    dispatch.mockClear()
    onDraw()
    onStop()
    jest.advanceTimersByTime(2000)
    expect(dispatch).not.toHaveBeenCalled()
    expect(jest.getTimerCount()).toBe(0)
})

test('the connection owner can disconnect on unmount', () => {
    const socket = mockSockets[0]
    socket.connected = false
    socket.disconnect.mockClear()
    const disconnect = connectSocQasm(jest.fn(), dispatch as any)
    socket.fire('connect')
    disconnect()
    expect(socket.disconnect).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'qasm/setQasmStatus', payload: false }))
})
