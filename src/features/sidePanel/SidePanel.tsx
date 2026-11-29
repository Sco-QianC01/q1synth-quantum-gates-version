import React, { MouseEvent, useState } from 'react';
import { useAppSelector, useAppDispatch } from '../../app/hooks';
import { SliderGroup } from '../sliderGroup/SliderGroup';
import { Select } from '../select/Select';
import { Input } from '../input/Input';
import { Button } from '../buttons/Button';
import { Presets } from '../presets/Presets';
import { getShouldRecord, setMode } from '../../data/dataSlice';
import { GateName, gateNames, getGates, addGate, removeGate, setGateValue, SynthType, synthTypes, setSynth, getDisabled, setSample, getSample, getSamples, getMeasureTime, setMeasureTime, getGlobalParams, setQubitAxis } from '../../synthesis/synthesisSlice';
import { getMidiInputs, setActiveInput, getActiveMidiInput, getMidiStatus, getMidiError } from '../../midi/midiSlice';
import { getUseQasm, getQasmStatus, getBackend, setBackend } from '../../qasm/qasmSlice';
import { getSynth, getEnvParams, getModEnvParams, setParam } from '../../synthesis/synthesisSlice';
import { usesSampleBuffer } from '../../synthesis/params';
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
    const disabled = useAppSelector(getDisabled);
    const midiInputs = useAppSelector(getMidiInputs);
    const activeMidiInput = useAppSelector(getActiveMidiInput);
    const midiEnabled = useAppSelector(getMidiStatus);
    const midiError = useAppSelector(getMidiError);
    const useQasm = useAppSelector(getUseQasm);
    const qasmConnected = useAppSelector(getQasmStatus);
    const qasmBackend = useAppSelector(getBackend);
    const [active, setActive] = useState(0);
    const [circuitLoaded, setCircuitLoaded] = useState(false);
    const shouldRecord = useAppSelector(getShouldRecord);
    const envParams = useAppSelector(getEnvParams);
    const modEnvParams = useAppSelector(getModEnvParams);
    const globalParams = useAppSelector(getGlobalParams);
    const synth = useAppSelector(getSynth);
    const sample = useAppSelector(getSample);
    const samples = useAppSelector(getSamples);
    const selectedGates = useAppSelector(getGates);
    const quantumProgram = useAppSelector(getQuantumProgram);

    function handleTimeOnClick(e: MouseEvent<HTMLButtonElement>, time: string) {
        dispatch(setMeasureTime(+time));
    }

    function selectTab(tab: number) {
        setActive(tab);
        if (tab === 2) setCircuitLoaded(true);
    }

    function handleTabKey(e: React.KeyboardEvent<HTMLButtonElement>, tab: number) {
        const next = e.key === 'ArrowRight' ? (tab + 1) % 4
            : e.key === 'ArrowLeft' ? (tab + 3) % 4
            : e.key === 'Home' ? 0 : e.key === 'End' ? 3 : null;
        if (next === null) return;
        e.preventDefault();
        selectTab(next);
        e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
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
        <aside className={styles.sidePanel} aria-label="参数面板">
            <div className={styles.tabs} role="tablist" aria-label="参数分类">
                {['设置', '量子门', '电路', '信息'].map((label, tab) => (
                    <button
                        key={label}
                        type="button"
                        role="tab"
                        id={`side-panel-tab-${tab}`}
                        aria-controls={`side-panel-content-${tab}`}
                        aria-selected={active === tab}
                        tabIndex={active === tab ? 0 : -1}
                        onClick={() => selectTab(tab)}
                        onKeyDown={e => handleTabKey(e, tab)}
                    >{label}</button>
                ))}
            </div>
                    <div className={styles.sidePanel__content} role="tabpanel" id="side-panel-content-0"
                        aria-labelledby="side-panel-tab-0" hidden={active !== 0} tabIndex={0}>
                        <Select
                            title="乐器"
                            options={synthTypes.map((type) => ({ id: type, label: type }))}
                            onChange={handleChangeSynth}
                            value={synth}
                        />

                        <SliderGroup group="envParams" label="包络" params={envParams} onChange={handleParamChange} />

                        {
                            (synth === 'fm' || synth === 'subtractive') &&
                            <SliderGroup
                                group="modEnvParams"
                                label={`${synth === 'fm' ? '调制' : '滤波器'}包络`}
                                params={modEnvParams}
                                onChange={handleParamChange}
                            />
                        }

                        <SliderGroup group="globalParams" label="全局" params={globalParams} onChange={handleParamChange} />

                        {
                            usesSampleBuffer(synth) &&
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
                                录音
                                <input
                                    className={styles.checkbox}
                                    type="checkbox"
                                    checked={shouldRecord}
                                    disabled
                                    title="录音未启用"
                                />
                            </label>
                        </div>
                        <div className={styles.buttons} role="group" aria-label="测量时间">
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
                            options={midiInputs.length ? midiInputs.map(({ id, name }) => ({ id, label: name })) :
                                [{ id: '', label: midiEnabled ? '无设备' : midiError === 'denied' ? '未授权' : midiError === 'unsupported' ? '不支持' : '未连接' }]}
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
                    <div className={styles.sidePanel__content} role="tabpanel" id="side-panel-content-1"
                        aria-labelledby="side-panel-tab-1" hidden={active !== 1} tabIndex={0}>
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
                                                    aria-label={`${selectedGate.gate} 角度`}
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
                    <div className={styles.sidePanel__content} role="tabpanel" id="side-panel-content-2"
                        aria-labelledby="side-panel-tab-2" hidden={active !== 2} tabIndex={0}>
                        {circuitLoaded && <CircuitBoundary><React.Suspense fallback={<p>正在加载电路...</p>}>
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
            <div className={styles.sidePanel__content} role="tabpanel" id="side-panel-content-3"
                aria-labelledby="side-panel-tab-3" hidden={active !== 3} tabIndex={0}>
                <h2>Q1Synth - Gates Version</h2>
                <p>旋转并测量量子比特，以量子设计声音。</p>
                <p>鼠标Y控制倾斜角度 (θ)。</p>
                <p>鼠标X控制方位角 (φ)。</p>
                <p>按住 shift 并移动鼠标X控制球体相位 (λ)。</p>
                <p>按 f 进入全屏模式。</p>
                <p>按住 shift 并点击预设按钮保存当前应用状态。</p>
            </div>
            <footer className={styles.footer}>
                <button type="button" onClick={() => dispatch(setMode('quantum'))}>回工作台</button>
            </footer>
        </aside>
    );
}
