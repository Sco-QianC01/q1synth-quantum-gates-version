import React, { useCallback, useEffect, useState } from 'react';
import { useAppSelector, useAppDispatch } from '../../app/hooks';
import { getState, loadState, getDisabled } from '../../synthesis/synthesisSlice';
import { getMidiStatus, getActiveMidiInput, getMidiConnectionRevision } from '../../midi/midiSlice'
import { WebMidi, ControlChangeMessageEvent } from 'webmidi';
import { midiMap } from '../../midi/midiMap'

import styles from './Presets.module.css'

function readPresets() {
    try {
        const presets = JSON.parse(localStorage.getItem('q1synth') || '{}')
        return presets && typeof presets === 'object' && !Array.isArray(presets) ? presets : {}
    } catch {
        return {}
    }
}

export function Presets() {
    const dispatch = useAppDispatch()
    const [activePreset, setActivePreset] = useState(0)
    const disabled = useAppSelector(getDisabled)
    const appState = useAppSelector(getState)
    const midiIsEnabled = useAppSelector(getMidiStatus)
    const midiInput = useAppSelector(getActiveMidiInput)
    const midiConnectionRevision = useAppSelector(getMidiConnectionRevision)
    const [stored, setStored] = useState({})

    useEffect(() => {
        setStored(readPresets())
    }, []);

    const handleSave = (i: number) => {
        const newStored = {...stored, [i]: appState}
        setStored(newStored)
        localStorage.setItem('q1synth', JSON.stringify(newStored))
        setActivePreset(i)
    }

    const handleLoad = useCallback((i: number) => {
        const preset = readPresets()[i]
        if (!preset || typeof preset !== 'object' || Array.isArray(preset)) return
        setActivePreset(i);
        dispatch(loadState(preset));
    }, [dispatch])

    useEffect(() => {
        const input = midiIsEnabled && midiInput ? WebMidi.getInputById(midiInput) : null
        if (!input) return
        const listener = (e: ControlChangeMessageEvent) => {
                const { value } = e
                const { number } = e.controller
                const map = midiMap(number)
                const {id} = map
                if(!map || typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || disabled) return
                
                (number >= 46 && number <= 53) && handleLoad(+id)
        }
        input.addListener('controlchange', listener)
        return () => { input.removeListener('controlchange', listener) }
    }, [midiIsEnabled, midiInput, midiConnectionRevision, disabled, handleLoad])

    return (
        <div className={styles.container} role="group" aria-label="预设">
            <h2>预设</h2>
            <div className={styles.buttons}>
                {Array.from(Array(8)).map((_, i) => (
                    <button 
                        // @ts-expect-error
                        className={`${styles.button} ${activePreset === i ? styles.active : ''} ${stored[i] && styles.exists}`}
                        onClick={e => e.shiftKey ? handleSave(i) : handleLoad(i)}
                        disabled={disabled}
                        key={i}
                    >
                        { i + 1 }
                    </button>
                ))}
            </div>
        </div>
    );
}

export default Presets;
