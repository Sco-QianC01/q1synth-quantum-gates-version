import * as Tone from 'tone'
import { tossWeightedCoin, mapToRange } from '../functions/utils';
import { setIsMeasuring, clearQasmResponses, setIsCollapsing } from '../qasm/qasmSlice';
import type { AppDispatch } from '../app/store';
import { 
    setData,
    DataState, 
    Mode
} from '../data/dataSlice';

import { incrementQubitBy, stop, setDisabled, collapseSynth } from '../synthesis/synthesisSlice';
import { sendQasm, receiveQasm, createMeasurementSocket } from './socket';

declare global {
    interface Window { qusynth?: DataState }
}

export interface MeasureArgs {
    x: number 
    y: number 
    z: number 
    dur: number
    mode: Mode
    isFullScreen: boolean
    destination: number | null
    storedDestination: number
    useQasm: boolean
    mintData: DataState
    backend: string
    shouldRecord: boolean
    dispatch: AppDispatch
    signal?: AbortSignal
}

const mint = (destination: number, data: DataState) => {
    // console.log(JSON.stringify(
    //     {
    //         ...data, 
    //         mode: 'presentation',
    //         destination: destination === 180 ? 1 : 0
    //     }))
}

function measureWithQasm(
    x: number, 
    y: number, 
    z: number, 
    backend: string,
    signal?: AbortSignal
) {
    return new Promise((resolve, reject) => {
        const socket = createMeasurementSocket()
        if (!socket) {
            reject('Qasm backend disconnected.')
            return
        }
        let finished = false
        const finish = (success: boolean, value?: any) => {
            if (finished) return
            finished = true
            clearTimeout(timeout)
            window.removeEventListener('keydown', onKeyDown)
            signal?.removeEventListener('abort', onAbort)
            cleanupResponse()
            socket.off('connect', onConnect)
            socket.off('disconnect', onDisconnect)
            socket.off('connect_error', onError)
            socket.off('error', onError)
            socket.disconnect()
            success ? resolve(value) : reject(value)
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') finish(false)
        }
        const onAbort = () => finish(false, new DOMException('Measurement cancelled', 'AbortError'))
        const onConnect = () => sendQasm(x, y, z, backend, socket)
        const onDisconnect = () => finish(false, 'Qasm backend disconnected.')
        const onError = (error: any) => finish(false, error)
        const cleanupResponse = receiveQasm(value => finish(true, value), error => finish(false, error), socket)
        const timeout = setTimeout(() => finish(false, 'Qasm measurement timed out.'), 10000)
        window.addEventListener('keydown', onKeyDown)
        signal?.addEventListener('abort', onAbort, { once: true })
        socket.on('connect', onConnect)
        socket.on('disconnect', onDisconnect)
        socket.on('connect_error', onError)
        socket.on('error', onError)
        socket.connect()
    });
}

function measure(
    x: number, 
    y: number, 
    z: number, 
    useQasm: boolean, 
    backend: string,
    signal?: AbortSignal
) : any {
    const weight = Math.abs(x)

    return useQasm
        ? measureWithQasm(x, y, z, backend, signal)
            .then(response => response)
            .catch(error => {
                if (signal?.aborted) throw error
                console.log(error + ' Calculating measurement locally.')
                return tossWeightedCoin(mapToRange(weight, 0, 180, 0, 1)) ? 0 : 1
            })
        : tossWeightedCoin(mapToRange(weight, 0, 180, 0, 1)) ? 0 : 1
}

export async function handleMeasure(args: MeasureArgs) {
    const { x, y, z, dur, mode, destination, storedDestination, useQasm, mintData, backend, dispatch, signal } = args
    if (signal?.aborted) return

    dispatch(setIsMeasuring(true))
    dispatch(clearQasmResponses())

    let xDestination: number
    try {
        xDestination = destination !== null
            ? destination * 180
            : mode === 'presentation'
                ? storedDestination
                : await measure(x, y, z, useQasm, backend, signal) * (x < 0 ? -180 : 180)
    } catch (error) {
        if (!signal?.aborted) throw error
        dispatch(setIsMeasuring(false))
        dispatch(setDisabled(false))
        return
    }
    if (signal?.aborted) {
        dispatch(setIsMeasuring(false))
        dispatch(setDisabled(false))
        return
    }

    const yDestination = (y < 0 ? 0 : -0)
    const zDestination = (z < 0 ? 0 : -0)
    const destinationCoordinates = {x: xDestination/180, y: yDestination, z: zDestination}

    dispatch(setIsMeasuring(false))
    dispatch(setIsCollapsing(true))
    
    mint(xDestination, mintData)
    
    const xStep = ((xDestination - x) / (dur * 64))/180
    const yStep = ((yDestination - y) / (dur * 64))/180
    const zStep = ((zDestination - z) / (dur * 64))/180
    
    let finished = false
    let tailTimer: number | undefined
    const loopID = Tone.Transport.scheduleRepeat(time => {
        Tone.Draw.schedule(() => {
            if (!finished && !signal?.aborted) dispatch(incrementQubitBy({x: xStep, y: yStep, z: zStep}))
        }, time);
    }, "128n");

    const finish = (cancelled: boolean) => {
        if (finished) return
        finished = true
        Tone.Transport.clear(loopID)
        Tone.Transport.off('stop', onStop)
        window.clearTimeout(tailTimer)
        signal?.removeEventListener('abort', onAbort)
        dispatch(stop())
        dispatch(setDisabled(false))
        dispatch(setIsCollapsing(false))
        if (!cancelled && window.qusynth) dispatch(setData(window.qusynth))
    }
    const onStop = () => {
        if (finished) return
        Tone.Transport.clear(loopID)
        tailTimer = window.setTimeout(() => finish(false), 1000)
    }
    const onAbort = () => {
        finish(true)
        Tone.Transport.stop()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    Tone.Transport.once('stop', onStop)
    dispatch(collapseSynth(destinationCoordinates))
    Tone.Transport.start('+0.01').stop(`+${dur + 0.01}`)
}
