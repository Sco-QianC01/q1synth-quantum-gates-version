import osc from 'osc'
import { oscUrl } from '../config'

export const oscSocket = new osc.WebSocketPort({
    url: oscUrl,
    metadata: true
});

let oscSocketIsConnected = false
let connection: { users: number, failed: boolean, dispose: () => void } | null = null

export function connectOsc() {
    if (connection?.failed) connection.dispose()
    if (!connection) {
        const current = { users: 0, failed: false, dispose: () => {} }
        const ready = () => {
            if (connection !== current || current.failed) return
            oscSocketIsConnected = true
        }
        const disconnected = (event?: { target?: unknown }) => {
            if (event?.target && event.target !== oscSocket.socket) return
            oscSocketIsConnected = false
            current.failed = true
        }
        current.dispose = () => {
            if (connection !== current) return
            connection = null
            oscSocketIsConnected = false
            oscSocket.removeListener("ready", ready)
            oscSocket.removeListener("close", disconnected)
            oscSocket.removeListener("error", disconnected)
            if (oscSocket.socket) {
                oscSocket.socket.onopen = null
                oscSocket.socket.onerror = null
                oscSocket.socket.onmessage = null
                oscSocket.socket.onclose = null
                oscSocket.close()
            }
        }
        connection = current
        oscSocket.on("ready", ready)
        oscSocket.on("close", disconnected)
        oscSocket.on("error", disconnected)
        try {
            oscSocket.open()
        } catch (error) {
            connection = null
            oscSocket.removeListener("ready", ready)
            oscSocket.removeListener("close", disconnected)
            oscSocket.removeListener("error", disconnected)
            console.warn('OSC connection unavailable:', error)
            return () => {}
        }
    }
    const current = connection
    current.users++
    let released = false
    return () => {
        if (released) return
        released = true
        if (--current.users === 0) current.dispose()
    }
}

export function sendXyz(x: number, y: number, z: number, id: string) {
    oscSocketIsConnected && oscSocket.send({
        address: `/q1synth/${id}/xyz`,
        args: [
            {type: "f", value: x},
            {type: "f", value: y},
            {type: "f", value: z},
        ]
    })
}
