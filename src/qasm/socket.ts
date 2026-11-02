import { io } from 'socket.io-client';
import { degreesToRadians as dtr } from '../functions/utils'
import type { AppDispatch } from '../app/store';
import { setQasmResponse, setQasmStatus } from './qasmSlice'
import { qasmUrl } from '../config'

type ConnectionHandler = (id?: string) => void
interface PromiseCallback {
    (anything: any) : any
}

const qasmSocket = io(qasmUrl, {autoConnect: false, reconnectionAttempts: 1, timeout: 10000});
let connectionHandler: ConnectionHandler | undefined
let connectionDispatch: AppDispatch | undefined

qasmSocket.on('connect', () => {
    connectionDispatch && connectionDispatch(setQasmStatus(true))
    connectionHandler && connectionHandler(qasmSocket.id)
})
qasmSocket.on('disconnect', () => {
    if (connectionDispatch) {
        connectionDispatch(setQasmStatus(false))
        connectionDispatch(setQasmResponse('Qasm backend disconnected. \rPress escape to simulate calculation'))
    }
})
qasmSocket.on('connect_error', () => connectionDispatch && connectionDispatch(setQasmStatus(false)))
qasmSocket.on('response', data => Array.isArray(data) && data[0] === 'info' && connectionDispatch && connectionDispatch(setQasmResponse(data[1])))

export function connectSocQasm(
    handleConnection : ConnectionHandler,
    dispatch: AppDispatch
) {
    connectionHandler = handleConnection
    connectionDispatch = dispatch
    if (qasmSocket.connected) {
        dispatch(setQasmStatus(true))
    } else {
        qasmSocket.connect()
    }
    return () => {
        if (connectionDispatch !== dispatch || connectionHandler !== handleConnection) return
        qasmSocket.disconnect()
        dispatch(setQasmStatus(false))
        connectionHandler = undefined
        connectionDispatch = undefined
    }
}

export function sendQasm(x: number, y: number, z: number, backend: string, socket = qasmSocket) {
    const qasmCode = `OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[1];\ncreg c[1];\nu(${dtr(x)},${dtr(y)},${dtr(z)}) q[0];\nmeasure q[0] -> c[0];\n`
    socket.emit('QuTune', qasmCode, 1, backend)
}

export function receiveQasm(resolve: PromiseCallback, reject: PromiseCallback, socket = qasmSocket) {
    let settled = false
    const onResponse = (data: any) => {
        if (!Array.isArray(data)) return
        if (socket !== qasmSocket && data[0] === 'info' && typeof data[1] === 'string' && connectionDispatch) {
            connectionDispatch(setQasmResponse(data[1]))
        }
        if (settled || (data[0] !== 'error' && data[0] !== 'counts')) return
        settled = true
        const outcome = typeof data[1] === 'string' && /^[01]/.test(data[1])
            ? Number(data[1].charAt(0)) : NaN
        if (data[0] === 'error') reject(data)
        else if (outcome === 0 || outcome === 1) resolve(outcome)
        else reject('Invalid Qasm result.')
    }
    socket.on('response', onResponse)
    return () => socket.off('response', onResponse)
}

export function createMeasurementSocket() {
    if (!qasmSocket.connected) return null
    return io(qasmUrl, {autoConnect: false, forceNew: true, reconnection: false, timeout: 10000})
}
