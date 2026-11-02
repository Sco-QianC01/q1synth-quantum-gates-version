import { EventEmitter } from 'events'

jest.mock('osc', () => {
    const EventEmitter = require('events').EventEmitter
    return {
        __esModule: true,
        default: {
            WebSocketPort: class extends EventEmitter {
                socket = {}
                open = jest.fn(() => { this.socket = {} })
                close = jest.fn()
                send = jest.fn()
            }
        }
    }
})

import { connectOsc, oscSocket, sendXyz } from './socket'

const port = oscSocket as typeof oscSocket & EventEmitter & {
    open: jest.Mock, close: jest.Mock, send: jest.Mock, socket: object
}

beforeEach(() => {
    port.open.mockImplementation(() => { port.socket = {} })
})

test('opens explicitly, shares listeners, and releases only its own listeners', () => {
    const external = jest.fn()
    port.on('close', external)
    sendXyz(1, 2, 3, 'a')
    expect(port.open).not.toHaveBeenCalled()
    expect(port.send).not.toHaveBeenCalled()

    const releaseFirst = connectOsc()
    const releaseSecond = connectOsc()
    expect(port.open).toHaveBeenCalledTimes(1)
    expect(port.listenerCount('ready')).toBe(1)
    expect(port.listenerCount('close')).toBe(2)
    expect(port.listenerCount('error')).toBe(1)
    port.emit('ready')
    sendXyz(1, 2, 3, 'a')
    expect(port.send).toHaveBeenCalledWith({
        address: '/q1synth/a/xyz',
        args: [{ type: 'f', value: 1 }, { type: 'f', value: 2 }, { type: 'f', value: 3 }]
    })
    releaseFirst()
    releaseFirst()
    expect(port.close).not.toHaveBeenCalled()
    releaseSecond()
    expect(port.close).toHaveBeenCalledTimes(1)
    expect(port.listenerCount('ready')).toBe(0)
    expect(port.listenerCount('close')).toBe(1)
    expect(port.listenerCount('error')).toBe(0)
    sendXyz(1, 2, 3, 'a')
    expect(port.send).toHaveBeenCalledTimes(1)
    port.removeListener('close', external)
})

test.each(['close', 'error'])('%s stops sends and supports a fresh connection', event => {
    const oldRelease = connectOsc()
    port.emit('ready')
    const oldSocket = port.socket
    port.emit(event, { target: oldSocket })
    const sends = port.send.mock.calls.length
    sendXyz(1, 2, 3, 'a')
    expect(port.send).toHaveBeenCalledTimes(sends)
    const newRelease = connectOsc()
    port.emit('close', { target: oldSocket })
    port.emit('ready')
    oldRelease()
    sendXyz(1, 2, 3, 'a')
    expect(port.send).toHaveBeenCalledTimes(sends + 1)
    expect(port.listenerCount('ready')).toBe(1)
    newRelease()
    expect(port.listenerCount('ready')).toBe(0)
})

test('closing a pending connection detaches its socket callbacks', () => {
    const release = connectOsc()
    const socket = port.socket as any
    socket.onopen = jest.fn()
    socket.onerror = jest.fn()
    socket.onmessage = jest.fn()
    socket.onclose = jest.fn()
    release()
    expect(socket.onopen).toBeNull()
    expect(socket.onerror).toBeNull()
    expect(socket.onmessage).toBeNull()
    expect(socket.onclose).toBeNull()
})

test('a synchronous connection failure does not crash the app', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    port.open.mockImplementationOnce(() => { throw new Error('unavailable') })
    const release = connectOsc()
    expect(release).toEqual(expect.any(Function))
    expect(warn).toHaveBeenCalled()
    release()
    warn.mockRestore()
})
