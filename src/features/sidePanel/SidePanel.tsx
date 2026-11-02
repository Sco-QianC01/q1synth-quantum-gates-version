import React, { MouseEvent, useState, useEffect } from 'react';
import { useAppSelector, useAppDispatch } from '../../app/hooks';
import { SliderGroup } from '../sliderGroup/SliderGroup';
import { Select } from '../select/Select';
import { Input } from '../input/Input';
import { Button } from '../buttons/Button';
import { Presets } from '../presets/Presets';
import { getMode, getShouldRecord, setShouldRecord } from '../../data/dataSlice';
import { GateName, gateNames, getGates, addGate, removeGate, setGateValue, SynthType, synthTypes, setSynth, getDisabled, setSample, getSample, getSamples, getMeasureTime, setMeasureTime, getGlobalParams, setQubitAxis } from '../../synthesis/synthesisSlice';
import { getMidiInputs, setActiveInput, getActiveMidiInput } from '../../midi/midiSlice';
import { getUseQasm, getQasmStatus, getBackend, setBackend } from '../../qasm/qasmSlice';
import { getSynth, getEnvParams, getModEnvParams, setParam } from '../../synthesis/synthesisSlice';
import {
    getQuantumProgram, addQubit, removeQubit, setQubitAngle,
    addGate as addCircuitGate, removeGate as removeCircuitGate, moveGate as moveCircuitGate,
} from '../../quantum/quantumSlice';
import CircuitBoundary from '../circuit/CircuitBoundary';
import styles from './SidePanel.module.css';

const CircuitPanel = React.lazy(() => import('../circuit/CircuitPanel'));

export function SidePanel() {
    const dispatch = useAppDispatch();
    const measureTime = useAppSelector(getMeasureTime);
    const mode = useAppSelector(getMode);
    const disabled = useAppSelector(getDisabled);
    const midiInputs = useAppSelector(getMidiInputs);
    const activeMidiInput = useAppSelector(getActiveMidiInput);
    const useQasm = useAppSelector(getUseQasm);
    const qasmConnected = useAppSelector(getQasmStatus);
    const qasmBackend = useAppSelector(getBackend);
    const [active, setActive] = useState(0);
    const [show, setShow] = useState(false);
    const shouldRecord = useAppSelector(getShouldRecord);
    const envParams = useAppSelector(getEnvParams);
    const modEnvParams = useAppSelector(getModEnvParams);
    const globalParams = useAppSelector(getGlobalParams);
    const synth = useAppSelector(getSynth);
    const sample = useAppSelector(getSample);
    const samples = useAppSelector(getSamples);
    const selectedGates = useAppSelector(getGates);
    const quantumProgram = useAppSelector(getQuantumProgram);

    useEffect(() => {
        const handleKeyDownRun = (e: KeyboardEvent) => {
            if (e.code !== 'Escape') return;
            e.preventDefault();
            setShow(false);
        };
        const handleResize = () => setShow(false);

        window.addEventListener('keydown', handleKeyDownRun);
        window.addEventListener('resize', handleResize);
        return () => {
            window.removeEventListener('keydown', handleKeyDownRun);
            window.removeEventListener('resize', handleResize);
        };
    }, []);

    function handleTimeOnClick(e: MouseEvent<HTMLButtonElement>, time: string) {
        dispatch(setMeasureTime(+time));
    }

    function handleHideShow(tab: number) {
        (show && tab !== active) || setShow(!show);
        setActive(tab);
    }

    function handleMidiSelect(e: React.ChangeEvent<HTMLSelectElement>) {
        dispatch(setActiveInput(e.target.value));
    }

    function handleBackendInput(e: React.ChangeEvent<HTMLInputElement>) {
        dispatch(setBackend(e.target.value));
    }

    function handleChangeSynth(e: React.ChangeEvent<HTMLSelectElement>) {
        const type = e.target.value as SynthType;
        dispatch(setSynth(type));
    }

    function handleParamChange(id: string, valuesI: number, value: number) {
        dispatch(setParam({ id, valuesI, value }));
    }

    function handleChangeSample(e: React.ChangeEvent<HTMLSelectElement>) {
        const sampleI = +e.target.value;
        dispatch(setSample(sampleI));
    }

    function handleGateClick(gate: GateName) {
        dispatch(addGate(gate));
    }

    function handleDeleteGate(id: string) {
        dispatch(removeGate(id));
    }

    function handleSliderChange(id: string, value: number) {
        dispatch(setGateValue({ id, value }));
    }

    return (
        <aside className={`${styles.sidePanel} ${show ? styles.sidePanelOpen : styles.sidePanelClosed}`}>
            <div className={`${styles.sidePanel__content} ${active === 0 && styles.contentActive}`}>
                <span
                    className={`${styles.toggle} ${styles.toggle0} ${active === 0 && styles.toggleActive}`}
                    onClick={() => handleHideShow(0)}
                >信息</span>
                <div>
                    <h2>Q1Synth - Gates Version</h2>
                    <p>旋转并测量量子比特，以量子设计声音。</p>
                    <p>鼠标Y控制倾斜角度 (θ)。</p>
                    <p>鼠标X控制方位角 (φ)。</p>
                    <p>按住 shift 并移动鼠标X控制球体相位 (λ)。</p>
                    <p>按 f 进入全屏模式。</p>
                    <p>按住 shift 并点击预设按钮保存当前应用状态。</p>
                </div>
            </div>
            {mode === 'advanced' &&
                <>
                    <div className={`${styles.sidePanel__content} ${active === 1 && styles.contentActive}`}>
                        <span
                            id="config"
                            className={`${styles.toggle} ${styles.toggle1} ${active === 1 && styles.toggleActive}`}
                            onClick={() => handleHideShow(1)}
                        >设置</span>
                        <Select
                            title="乐器"
                            options={synthTypes.map((type) => ({ id: type, label: type }))}
                            onChange={handleChangeSynth}
                            value={synth}
                        />

                        <SliderGroup group="envParams" label="包络" params={envParams} onChange={handleParamChange} />

                        {
                            synth !== 'granular' &&
                            <SliderGroup
                                group="modEnvParams"
                                label={`${synth === 'fm' ? '调制' : '滤波器'}包络`}
                                params={modEnvParams}
                                onChange={handleParamChange}
                            />
                        }

                        <SliderGroup group="globalParams" label="全局" params={globalParams} onChange={handleParamChange} />

                        {
                            synth === 'granular' &&
                            <Select
                                title="Sample"
                                options={
                                    samples.map((name: string, i: number) => ({
                                        id: i.toString(),
                                        label: name.substring(name.lastIndexOf('/') + 1)
                                    }))
                                }
                                onChange={handleChangeSample}
                                value={sample.toString()}
                            />
                        }

                        <Presets />
                        <div className={styles.measureContainer}>
                            <h2>测量时间</h2>
                            <label className={styles.checkboxLabel}>
                                记录?
                                <input
                                    className={styles.checkbox}
                                    type="checkbox"
                                    checked={shouldRecord}
                                    onChange={() => dispatch(setShouldRecord(!shouldRecord))}
                                />
                            </label>
                        </div>
                        <div className={styles.buttons}>
                            {[1, 5, 10].map((seconds, i) => (
                                <Button
                                    key={i}
                                    name={seconds.toString()}
                                    isActive={seconds === measureTime}
                                    disabled={disabled}
                                    onClick={handleTimeOnClick}
                                />
                            ))}
                        </div>

                        <Select
                            title="MIDI"
                            options={midiInputs.map(({ id, name }) => ({ id, label: name }))}
                            value={activeMidiInput}
                            onChange={handleMidiSelect}
                        />
                        {useQasm && <>
                            <Input
                                title="Qasm Backend"
                                value={qasmBackend}
                                onChange={handleBackendInput}
                            />
                            <p role="status">量子后端：{qasmConnected ? '已连接' : '未连接，使用本地计算'}</p>
                        </>}
                    </div>

                    {/* New Quantum Gate Tab */}
                    <div className={`${styles.sidePanel__content} ${active === 2 && styles.contentActive}`}>
                        <span
                            id="quantumGate"
                            className={`${styles.toggle} ${styles.toggle2} ${active === 2 && styles.toggleActive}`}
                            onClick={() => handleHideShow(2)}
                        >量子门</span>

                        <h2>选择量子门</h2>
                        <div className={styles.gatesGrid}>
                            {gateNames.map(gate => (
                                <Button
                                    key={gate}
                                    name={gate}
                                    onClick={() => handleGateClick(gate)}
                                    isActive={false}
                                />
                            ))}
                        </div>

                        {/* Selected Gates Section */}
                        <h2>已选择量子门</h2>
                        <div className={styles.selectedGatesContainer}>
                            <div className={styles.scrollableContainer}>
                                {selectedGates.map(selectedGate => (
                                    <div key={selectedGate.id} className={styles.selectedGateBox}>
                                        <span>{selectedGate.gate}</span>
                                        {['Rx', 'Ry', 'Rz'].includes(selectedGate.gate) && (
                                            <div className={styles.sliderContainer}>
                                                <input
                                                    type="range"
                                                    min="0"
                                                    max="1"
                                                    step="0.01"
                                                    value={selectedGate.value}
                                                    onChange={(e) => handleSliderChange(selectedGate.id, +e.target.value)}
                                                />
                                                <span>{selectedGate.value.toFixed(2)}</span>
                                            </div>
                                        )}
                                        <button className={styles.deleteButton} onClick={() => handleDeleteGate(selectedGate.id)}>删除</button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className={`${styles.sidePanel__content} ${active === 3 && styles.contentActive}`}>
                        <button
                            type="button"
                            className={`${styles.toggle} ${styles.toggle3} ${active === 3 && styles.toggleActive}`}
                            onClick={() => handleHideShow(3)}
                        >电路</button>
                        {active === 3 && show && <CircuitBoundary><React.Suspense fallback={<p>正在加载电路...</p>}>
                            <CircuitPanel
                                program={quantumProgram}
                                onAddQubit={() => dispatch(addQubit())}
                                onRemoveQubit={id => dispatch(removeQubit(id))}
                                onSetAngle={(id, axis, value) => dispatch(setQubitAngle({ id, axis, value }))}
                                onAddGate={gate => dispatch(addCircuitGate(gate))}
                                onRemoveGate={id => dispatch(removeCircuitGate(id))}
                                onMoveGate={(id, direction) => dispatch(moveCircuitGate({ id, direction }))}
                                onApplyMeasurement={bit => dispatch(setQubitAxis({ axis: 'x', value: bit }))}
                                canApplyMeasurement={!disabled && selectedGates.length === 0}
                            />
                        </React.Suspense></CircuitBoundary>}
                    </div>
                </>
            }
        </aside>
    );
}
