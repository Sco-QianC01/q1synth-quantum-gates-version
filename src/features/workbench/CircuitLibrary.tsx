import React, { useState } from 'react';
import { nanoid } from '@reduxjs/toolkit';
import { QuantumProgram, validateQuantumProgram } from '../../quantum/model';

const storageKey = 'q1synth.circuits.v1';
interface Entry { name: string; program: QuantumProgram }

function readLibrary(): Entry[] {
    const entries: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(entries) || !entries.every(entry => entry && typeof entry.name === 'string' &&
        entry.name.trim().length && validateQuantumProgram(entry.program))) throw new Error('电路库数据无效');
    return entries;
}

// Routes and MIDI mappings refer to wire IDs. Recall the circuit by wire position.
export function recallCircuit(current: QuantumProgram, saved: QuantumProgram): QuantumProgram {
    const qubits = [...current.qubits];
    const wires = new Map<string, string>();
    saved.qubits.forEach((qubit, i) => {
        const id = current.qubits[i]?.id ?? nanoid();
        wires.set(qubit.id, id);
        qubits[i] = { ...qubit, id };
    });
    const gates = saved.gates.map(gate => ({ ...gate, target: wires.get(gate.target)!,
        ...(gate.control !== undefined ? { control: wires.get(gate.control)! } : {}),
        ...(gate.control2 !== undefined ? { control2: wires.get(gate.control2)! } : {}),
    }));
    return { qubits, gates };
}

export default function CircuitLibrary({ program, onLoad }: { program: QuantumProgram; onLoad: (p: QuantumProgram) => void }) {
    const [entries, setEntries] = useState<Entry[]>(() => { try { return readLibrary(); } catch { return []; } });
    const [selected, setSelected] = useState('');
    const [message, setMessage] = useState('');
    function change(action: 'save' | 'rename' | 'delete') {
        try {
            const latest = readLibrary();
            let name = selected;
            if (action === 'delete') {
                if (!window.confirm(`删除电路「${selected}」？`)) return;
            } else {
                name = window.prompt(action === 'save' ? '保存电路名称' : '新的电路名称', selected || '新电路')?.trim() || '';
                if (!name) return;
                if (name.length > 80) throw new Error('电路名称最多 80 字');
                if (action === 'rename' && name === selected) return;
                if (latest.some(item => item.name === name)) {
                    if (action === 'rename') throw new Error('电路名称已存在');
                    if (!window.confirm(`覆盖电路「${name}」？`)) return;
                }
            }
            const previous = latest.find(item => item.name === selected);
            if (action !== 'save' && !previous) throw new Error('此电路已移除');
            const next = latest.filter(item => item.name !== (action === 'save' ? name : selected));
            if (action !== 'delete') next.push({ name, program: action === 'rename' ? previous!.program : program });
            localStorage.setItem(storageKey, JSON.stringify(next));
            setEntries(next);
            setSelected(action === 'delete' ? '' : name);
            setMessage('');
        } catch (error) { setMessage(error instanceof Error ? error.message : '无法写入电路库'); }
    }
    return <div className="circuit-library">
        <select aria-label="电路预设" value={selected} onChange={event => {
            const name = event.target.value;
            const entry = entries.find(item => item.name === name);
            if (entry) onLoad(recallCircuit(program, entry.program));
            setSelected(name);
        }}><option value="">电路预设</option>{entries.map(entry => <option key={entry.name}>{entry.name}</option>)}</select>
        <button type="button" onClick={() => change('save')}>存电路</button>
        {selected && <><button type="button" onClick={() => change('rename')}>改名</button>
            <button type="button" onClick={() => change('delete')}>删除电路预设</button>
            <button type="button" onClick={() => { const entry = entries.find(item => item.name === selected);
                if (entry) onLoad(recallCircuit(program, entry.program)); }}>重载电路</button></>}
        {message && <span role="alert">{message}</span>}
    </div>;
}
