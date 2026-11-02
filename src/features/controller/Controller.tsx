import { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom';
import { useAppSelector, useAppDispatch } from '../../app/hooks';
import { Button } from '../buttons/Button';
import { Qubit } from '../qubit/Qubit';
import { SliderGroup } from '../sliderGroup/SliderGroup';
import { WebMidi, ControlChangeMessageEvent } from 'webmidi';
import { midiMap } from '../../midi/midiMap'
import { oscSocket } from '../../osc/socket';

import { getIsFullScreen, getMintData, getMode, getDestination, getShouldRecord, toggleIsFullScreen } from '../../data/dataSlice';
import { getXParams, getYParams, getZParams, setParam, play, stop, getQubit, randomise, setQubitAxis, getDisabled, setDisabled, getMeasureTime, getSampleError } from '../../synthesis/synthesisSlice';
import { getBackend, getIsCollapsing, getQasmStatus, setIsMeasuring, setIsCollapsing } from '../../qasm/qasmSlice';
import { getMidiStatus, getActiveMidiInput, getMidiConnectionRevision } from '../../midi/midiSlice'
import { handleMeasure, MeasureArgs } from '../../qasm/measure';
import { mapToRange } from '../../functions/utils';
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
    const measureInFlight = useRef(false)

    useEffect(() => {
        if (!disabled) measureInFlight.current = false
    }, [disabled])

    function handleParamChange(id: string, valuesI: number, value: number) {
        dispatch(setParam({id, valuesI, value}))
    }

    function togglePlay() {
        setIsPlaying(!isPlaying)
        isPlaying ? dispatch(stop()) : dispatch(play())
    }

    function handleMeasureClick(destination: number | null = null) {
        if (disabled || measureInFlight.current) return
        measureInFlight.current = true
        setMeasureError(false)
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
            dispatch
        }

        isPlaying && dispatch(stop())
        setIsPlaying(false)
        handleMeasure(measureArgs).catch(error => {
            measureInFlight.current = false
            dispatch(stop())
            dispatch(setDisabled(false))
            dispatch(setIsMeasuring(false))
            dispatch(setIsCollapsing(false))
            if (!isFullScreen && mode !== 'presentation') dispatch(toggleIsFullScreen())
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
                if(id === 'config') return document.getElementById('config')?.click()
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
            <div className={styles.container}>
                {mode === 'advanced' && !isFullScreen &&
                    <section className={`${styles.sliders} sliders`}>
                        <SliderGroup group="xParams" label="|0⟩" params={xParams} onChange={handleParamChange} />
                        <SliderGroup group="yParams" label="|+⟩" params={yParams} onChange={handleParamChange} />
                        <SliderGroup group="zParams" label="λ" params={zParams} onChange={handleParamChange} />
                    </section>
                }
                
                <section 
                    className={`${styles.qubit} ${isFullScreen && styles.qubitFW}`}
                >
                    <Qubit size={isFullScreen ? 500 : 350}/>
                </section>
                
                {mode === 'advanced' && !isFullScreen &&
                    <section className={`${styles.sliders} sliders`}>
                        <SliderGroup group="xParams" label="|1⟩" params={xParams} valuesI={1} onChange={handleParamChange} />
                        <SliderGroup group="yParams" label="|-⟩" params={yParams} valuesI={1} onChange={handleParamChange} />
                        <SliderGroup group="zParams" label="λ" params={zParams} valuesI={1} onChange={handleParamChange} />
                    </section>
                }
            </div>
            
            <div className={styles.buttons}>
                {mode !== 'presentation' 
                && <Button 
                    name="播放" 
                    activeName="停止"
                    onClick={togglePlay}
                    isActive={isPlaying}
                    disabled={disabled}
                    setButtonRef={setPlayButtonRef}
                />}
                <Button 
                    name="测量"
                    activeName="测量"
                    onClick={() => handleMeasureClick()}
                    isActive={isCollapsing}
                    disabled={disabled}
                    setButtonRef={setMeasureButtonRef}
                />
            </div>
            {sampleError && <p className={styles.error} role="alert">采样加载失败，请选择其他采样。</p>}
            {measureError && <p className={styles.error} role="alert">测量失败，请重试。</p>}
        
        </>
    )
}
