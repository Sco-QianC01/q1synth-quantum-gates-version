import React, { useEffect, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus, faTrash, faArrowUp, faArrowDown, faPlay, faDice } from '@fortawesome/free-solid-svg-icons';
import { QuantumGate, QuantumOperation, QuantumProgram, QuantumResult, runCircuit, sampleCircuit } from '../../quantum/engine';
import { operationWires } from '../../quantum/model';
import styles from './CircuitPanel.module.css';

interface Props {
    program: QuantumProgram;
    onAddQubit: () => void;
    onRemoveQubit: (id: string) => void;
    onSetAngle: (id: string, axis: 'theta' | 'phi' | 'lambda', radians: number) => void;
    onAddGate: (gate: Omit<QuantumOperation, 'id'>) => void;
    onRemoveGate: (id: string) => void;
    onMoveGate: (id: string, direction: -1 | 1) => void;
    onApplyMeasurement: (bit: 0 | 1) => void;
    canApplyMeasurement: boolean;
}

const gates: QuantumGate[] = ['H', 'X', 'Y', 'Z', 'S', 'T', 'Rx', 'Ry', 'Rz', 'CX', 'CZ', 'SWAP'];
const degrees = (radians: number) => Math.round(radians * 180 / Math.PI * 10000) / 10000;

export default function CircuitPanel({ program, onAddQubit, onRemoveQubit, onSetAngle, onAddGate, onRemoveGate, onMoveGate, onApplyMeasurement, canApplyMeasurement }: Props) {
    const [gate, setGate] = useState<QuantumGate>('H');
    const [target, setTarget] = useState('');
    const [control, setControl] = useState('');
    const [outputQubit, setOutputQubit] = useState('');
    const [angle, setAngle] = useState('90');
    const [output, setOutput] = useState<{ signature: string; result?: QuantumResult; bits?: (0 | 1)[]; error?: string } | null>(null);
    const signature = JSON.stringify(program);
    useEffect(() => {
        setOutput(previous => previous && previous.signature !== signature ? null : previous);
    }, [signature]);
    const current = output && output.signature === signature ? output : null;
    const targetId = program.qubits.some(q => q.id === target) ? target : (program.qubits[0]?.id || '');
    const controlId = program.qubits.some(q => q.id === control && q.id !== targetId)
        ? control : (program.qubits.find(q => q.id !== targetId)?.id || '');
    const outputId = program.qubits.some(q => q.id === outputQubit) ? outputQubit : (program.qubits[0]?.id || '');
    const controlled = gate === 'CX' || gate === 'CZ' || gate === 'SWAP';
    const rotating = gate === 'Rx' || gate === 'Ry' || gate === 'Rz';
    const angleValue = Number(angle);
    const validAngle = angle.trim() !== '' && Number.isFinite(angleValue) && Number.isFinite(angleValue * Math.PI / 180);
    const qubitLabel = (id: string) => `q${program.qubits.findIndex(qubit => qubit.id === id)}`;
    const clear = () => setOutput(null);
    const execute = (measure: boolean) => {
        try {
            setOutput(measure
                ? { signature, bits: sampleCircuit(program) }
                : { signature, result: runCircuit(program) });
        } catch (error) {
            setOutput({ signature, error: error instanceof Error ? error.message : '电路运行失败' });
        }
    };
    const addGate = () => {
        if (!targetId || (controlled && !controlId) || (rotating && !validAngle)) return;
        clear();
        onAddGate({ gate, target: targetId, ...(controlled ? { control: controlId } : {}), ...(rotating ? { angle: angleValue * Math.PI / 180 } : {}) });
    };

    return <section className={styles.panel} aria-label="量子电路">
        <header className={styles.header}><strong>量子电路</strong><span>未保存 · 单声部试连</span></header>
        <div className={styles.heading}>
            <strong>量子位 ({program.qubits.length}/6)</strong>
            <button type="button" aria-label="添加量子位" title="添加量子位" disabled={program.qubits.length >= 6} onClick={() => { clear(); onAddQubit(); }}><FontAwesomeIcon icon={faPlus} /></button>
        </div>
        {program.qubits.map((qubit, index) => <div className={styles.row} key={qubit.id}>
            <strong>q{index}</strong>
            {(['theta', 'phi', 'lambda'] as const).map(axis => <label key={axis}>{axis} °
                <input aria-label={`q${index} ${axis} 角度`} type="number" step="any" value={degrees(qubit[axis])}
                    onChange={event => {
                        const value = event.currentTarget.value;
                        const radians = Number(value) * Math.PI / 180;
                        if (value.trim() !== '' && Number.isFinite(radians)) { clear(); onSetAngle(qubit.id, axis, radians); }
                    }} />
            </label>)}
            <button type="button" aria-label={`删除 q${index}`} title={`删除 q${index}`} disabled={program.qubits.length <= 1} onClick={() => {
                const related = program.gates.some(operation => operationWires(operation).includes(qubit.id));
                if (related && !window.confirm(`删除 q${index} 将同时删除相关门，是否继续？`)) return;
                clear(); onRemoveQubit(qubit.id);
            }}><FontAwesomeIcon icon={faTrash} /></button>
        </div>)}
        <div className={styles.heading}><strong>添加门</strong></div>
        <div className={styles.row}>
            <label>门 <select aria-label="门类型" value={gate} onChange={e => setGate(e.target.value as QuantumGate)}>{gates.map(item => <option key={item}>{item}</option>)}</select></label>
            <label>目标 <select aria-label="目标量子位" value={targetId} onChange={e => setTarget(e.target.value)}>{program.qubits.map((q, i) => <option key={q.id} value={q.id}>q{i}</option>)}</select></label>
            {controlled && <label>控制 <select aria-label="控制量子位" value={controlId} onChange={e => setControl(e.target.value)}>{program.qubits.filter(q => q.id !== targetId).map(q => <option key={q.id} value={q.id}>{qubitLabel(q.id)}</option>)}</select></label>}
            {rotating && <label>角度 ° <input aria-label="旋转角度" type="number" step="any" value={angle} onChange={e => setAngle(e.target.value)} /></label>}
            <button type="button" aria-label="添加门" title="添加门" disabled={!targetId || (controlled && !controlId) || (rotating && !validAngle)} onClick={addGate}><FontAwesomeIcon icon={faPlus} /></button>
        </div>
        <ol className={styles.gates}>{program.gates.map((operation, index) => <li className={styles.row} key={operation.id}>
            <span>{operation.gate} {operation.control ? `${operationWires(operation).slice(0,-1).map(qubitLabel).join(' + ')} → ` : ''}{qubitLabel(operation.target)}{operation.angle !== undefined ? ` (${degrees(operation.angle)}°)` : ''}</span>
            <button type="button" aria-label={`上移门 ${index + 1}`} title="上移门" disabled={index === 0} onClick={() => { clear(); onMoveGate(operation.id, -1); }}><FontAwesomeIcon icon={faArrowUp} /></button>
            <button type="button" aria-label={`下移门 ${index + 1}`} title="下移门" disabled={index === program.gates.length - 1} onClick={() => { clear(); onMoveGate(operation.id, 1); }}><FontAwesomeIcon icon={faArrowDown} /></button>
            <button type="button" aria-label={`删除门 ${index + 1}`} title="删除门" onClick={() => { clear(); onRemoveGate(operation.id); }}><FontAwesomeIcon icon={faTrash} /></button>
        </li>)}</ol>
        <div className={styles.row}>
            <button type="button" aria-label="运行电路" title="运行电路" onClick={() => execute(false)}><FontAwesomeIcon icon={faPlay} /> 运行</button>
            <button type="button" aria-label="测量电路" title="测量电路" onClick={() => execute(true)}><FontAwesomeIcon icon={faDice} /> 测量</button>
        </div>
        {current?.error && <p role="alert">{current.error}</p>}
        {current?.result && <div aria-label="运行概率"><strong>运行概率</strong><div className={styles.probabilities}>
            {current.result.probabilities.map((probability, index) => <span key={index}>|{index.toString(2).padStart(program.qubits.length, '0')}⟩: {(probability * 100).toFixed(2)}%</span>)}
        </div><small>状态位从左到右为 q{program.qubits.length - 1} 至 q0</small>
        <div>各位测得 1 的概率：{current.result.marginalProbabilities.map((p, i) => `q${i}: ${(p * 100).toFixed(2)}%`).join('，')}</div></div>}
        {current?.bits && <>
            <p aria-label="测量结果">测量结果：{current.bits.map((bit, i) => `q${i}: ${bit}`).join('，')}</p>
            <div className={styles.row}>
                <label>发送量子位 <select aria-label="发送量子位" value={outputId} onChange={e => setOutputQubit(e.target.value)}>
                    {program.qubits.map((q, i) => <option key={q.id} value={q.id}>q{i}</option>)}
                </select></label>
                <button type="button" aria-label="发送至单声部" disabled={!canApplyMeasurement}
                    title={canApplyMeasurement ? '发送至单声部' : '主测量结束且旧量子门清空后可发送'}
                    onClick={() => onApplyMeasurement(current.bits![program.qubits.findIndex(q => q.id === outputId)])}>
                    发送至单声部
                </button>
            </div>
        </>}
    </section>;
}
