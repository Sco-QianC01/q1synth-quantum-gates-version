import { useState, useEffect, useRef } from 'react'
import * as Tone from 'tone';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlay, faStop, faDice } from '@fortawesome/free-solid-svg-icons';
import { useLocation } from 'react-router-dom';
import { useAppSelector, useAppDispatch } from '../../app/hooks';
import { Qubit } from '../qubit/Qubit';
import { SliderGroup } from '../sliderGroup/SliderGroup';
import { WebMidi, ControlChangeMessageEvent } from 'webmidi';
import { midiMap } from '../../midi/midiMap'
import { oscSocket } from '../../osc/socket';

import { getIsFullScreen, getMintData, getMode, getDestination, getShouldRecord } from '../../data/dataSlice';
import { getXParams, getYParams, getZParams, setParam, play, stop, getQubit, randomise, setQubitAxis, getDisabled, setDisabled, getMeasureTime, getSampleError } from '../../synthesis/synthesisSlice';
import { getBackend, getIsCollapsing, getQasmStatus, setIsMeasuring, setIsCollapsing } from '../../qasm/qasmSlice';
import { getMidiStatus, getActiveMidiInput, getMidiConnectionRevision } from '../../midi/midiSlice'
import { handleMeasure, MeasureArgs } from '../../qasm/measure';
import { mapToRange } from '../../functions/utils';
import { allNotesOff } from '../../performance/actions';
import styles from './Controller.module.css';

export function Controller() {
    const appId = new URLSearchParams(useLocation().search).get('id') || '0';
    const dispatch = useAppDispatch()
    const mode = useAppSelector(getMode)
    const disabled = useAppSelector(getDisabled)
    const sampleError = useAppSelector(getSampleError)
    const isFullScreen = useAppSelector(getIsFullScreen)
    const xParams = useAppSelector(getXParams)
    const yParams = useAppSelector(getYParams)
    const zParams = useAppSelector(getZParams)
    const dur = useAppSelector(getMeasureTime)
    const storedDestination = useAppSelector(getDestination)
    const useQasm = useAppSelector(getQasmStatus)
    const backend = useAppSelector(getBackend)
    const mintData = useAppSelector(getMintData)
    const shouldRecord = useAppSelector(getShouldRecord)
    const qubit = useAppSelector(getQubit)
    const isCollapsing = useAppSelector(getIsCollapsing)
    const midiIsEnabled = useAppSelector(getMidiStatus)
    const midiInput = useAppSelector(getActiveMidiInput)
    const midiConnectionRevision = useAppSelector(getMidiConnectionRevision)

    const [measureButtonRef, setMeasureButtonRef] = useState<HTMLButtonElement | null>()
    const [playButtonRef, setPlayButtonRef] = useState<HTMLButtonElement | null>()
    const [isPlaying, setIsPlaying] = useState(false)
    const [measureError, setMeasureError] = useState(false)
    const [audioError, setAudioError] = useState(false)
    const measureInFlight = useRef(false)
    const measureAbort = useRef<AbortController | null>(null)
    const playRequest = useRef(0)
    const mounted = useRef(true)

    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
            measureAbort.current?.abort()
            dispatch(stop())
        }
    }, [dispatch])

    useEffect(() => {
        if (!disabled) measureInFlight.current = false
    }, [disabled])

    function handleParamChange(id: string, valuesI: number, value: number) {
        dispatch(setParam({id, valuesI, value}))
    }

    async function togglePlay() {
        const request = ++playRequest.current
        if (isPlaying) {
            setIsPlaying(false)
            dispatch(stop())
        } else if (await startAudio() && request === playRequest.current) {
            setIsPlaying(true)
            dispatch(play())
        }
    }

    async function startAudio() {
        setAudioError(false)
        try {
            await Tone.start()
            return mounted.current
        } catch {
            if (mounted.current) setAudioError(true)
            return false
        }
    }

    function panic() {
        playRequest.current++
        measureAbort.current?.abort()
        dispatch(allNotesOff())
        setIsPlaying(false)
    }

    async function handleMeasureClick(destination: number | null = null) {
        if (disabled || measureInFlight.current) return
        playRequest.current++
        measureInFlight.current = true
        measureAbort.current = new AbortController()
        const signal = measureAbort.current.signal
        setMeasureError(false)
        if (!await startAudio() || signal.aborted) {
            measureInFlight.current = false
            return
        }
        dispatch(setDisabled(true))
        const { x, y, z } = qubit

        const measureArgs: MeasureArgs = {
            x: x * 180,
            y: y * 180,
            z: z * 180,
            dur,
            mode,
            isFullScreen,
            destination,
            storedDestination,
            useQasm,
            mintData,
            backend,
            shouldRecord,
            dispatch,
            signal,
        }

        isPlaying && dispatch(stop())
        setIsPlaying(false)
        handleMeasure(measureArgs).catch(error => {
            if (signal.aborted || !mounted.current) return
            measureInFlight.current = false
            dispatch(stop())
            dispatch(setDisabled(false))
            dispatch(setIsMeasuring(false))
            dispatch(setIsCollapsing(false))
            setMeasureError(true)
            console.error('Measurement failed:', error)
        })
    }
    
    useEffect(() => {
        const input = midiIsEnabled && midiInput ? WebMidi.getInputById(midiInput) : null
        if (!input) return
        const listener = (e: ControlChangeMessageEvent) => {
                const { value } = e
                const { number } = e.controller
                const map = midiMap(number)
                const {id, valuesI } = map
                if (!map || typeof value !== 'number' || !Number.isFinite(value)) return

                // Qubit
                if(number <= 3 && (id === 'x' || id === 'y' || id === 'z')) return dispatch(setQubitAxis({axis: id, value: mapToRange(+value, 0, 1, -1, 1)}))
                // Params
                if(number <= 45) return dispatch(setParam({id, valuesI: valuesI || 0, value: +value}))
                if(id === 'volume') return dispatch(setParam({id, valuesI: valuesI || 0, value: +value}))
                // Actions
                if (value <= 0 || disabled) return
                if(id === 'play') return playButtonRef?.click()
                if(id === 'measure') return measureButtonRef?.click()
                if(id === 'randomise') return dispatch(randomise());
                if(id === 'config') return document.getElementById('side-panel-tab-0')?.click()
        }
        input.addListener('controlchange', listener)
        return () => { input.removeListener('controlchange', listener) }
    }, [midiIsEnabled, midiInput, midiConnectionRevision, playButtonRef, measureButtonRef, disabled, dispatch])

    useEffect(() => {
            const listener = (message: {address: string, args: {type: string, value: number}[]}) => {
                if (!message || typeof message.address !== 'string') return
                const {address, args} = message
                const id = address.split('/')[2]
                const action = address.split('/')[3]
                if(+id !== +appId || action !== 'meas') return

                const destination = args?.[0]?.value
                if ((destination === 0 || destination === 1) && measureButtonRef && !measureButtonRef.disabled && !disabled) {
                    handleMeasureClick(destination)
                }
            }
            oscSocket.on('message', listener)
            return () => { oscSocket.removeListener('message', listener) }
    })
    
    return (
        <>
            <div className={`${styles.container} ${mode !== 'advanced' || isFullScreen ? styles.single : ''}`}>
                {mode === 'advanced' && !isFullScreen &&
                    <section className={`${styles.sliders} sliders`}>
                        <header><h2>参数范围</h2><span>A</span></header>
                        <SliderGroup group="xParams" label="|0⟩" params={xParams} onChange={handleParamChange} />
                        <SliderGroup group="yParams" label="|+⟩" params={yParams} onChange={handleParamChange} />
                        <SliderGroup group="zParams" label="λ" params={zParams} onChange={handleParamChange} />
                    </section>
                }
                
                <section 
                    className={`${styles.qubit} ${isFullScreen && styles.qubitFW}`}
                >
                    <Qubit size={isFullScreen ? 500 : 350}/>
                    <div className={styles.buttons}>
                        {mode !== 'presentation' && <button ref={setPlayButtonRef} aria-pressed={isPlaying}
                            onClick={togglePlay} disabled={disabled}>
                            <FontAwesomeIcon icon={isPlaying ? faStop : faPlay} />{isPlaying ? '停止' : '播放'}
                        </button>}
                        <button ref={setMeasureButtonRef} onClick={() => handleMeasureClick()} disabled={disabled} aria-busy={isCollapsing}>
                            <FontAwesomeIcon icon={faDice} />{isCollapsing ? '测量中' : '测量'}
                        </button>
                        <button className={styles.panic} aria-label="全部停音" title="全部停音" onClick={panic}><FontAwesomeIcon icon={faStop} /></button>
                    </div>
                </section>
                
                {mode === 'advanced' && !isFullScreen &&
                    <section className={`${styles.sliders} sliders`}>
                        <header><h2>参数范围</h2><span>B</span></header>
                        <SliderGroup group="xParams" label="|1⟩" params={xParams} valuesI={1} onChange={handleParamChange} />
                        <SliderGroup group="yParams" label="|-⟩" params={yParams} valuesI={1} onChange={handleParamChange} />
                        <SliderGroup group="zParams" label="λ" params={zParams} valuesI={1} onChange={handleParamChange} />
                    </section>
                }
            </div>
            
            {audioError && <p className={styles.error} role="alert">音频启动失败，请重试。</p>}
            {sampleError && <p className={styles.error} role="alert">采样加载失败，请选择其他采样。</p>}
            {measureError && <p className={styles.error} role="alert">测量失败，请重试。</p>}
        
        </>
    )
}
