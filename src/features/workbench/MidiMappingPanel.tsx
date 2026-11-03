import React from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCrosshairs, faXmark } from '@fortawesome/free-solid-svg-icons';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { mappingDestination, MidiTarget } from '../../midi/midiMappings';
import { removeMidiMapping } from '../../midi/midiSlice';
import { useMidiLearning } from '../../midi/useMidiLearning';

export default function MidiMappingPanel({ learning }: { learning: ReturnType<typeof useMidiLearning> }) {
    const dispatch = useAppDispatch();
    const qubits = useAppSelector(state => state.quantum.program.qubits);
    const midi = useAppSelector(state => state.midi);
    const rows: { target: MidiTarget; label: string }[] = [
        ...qubits.flatMap((qubit, i) => [
            { target: { target: 'theta' as const, qubit: qubit.id }, label: `q${i} θ` },
            { target: { target: 'phi' as const, qubit: qubit.id }, label: `q${i} φ` },
        ]),
        { target: { target: 'volume' }, label: '总音量' },
        { target: { target: 'measure' }, label: '测量 Z' },
    ];
    return <section className="midi-view">
        <header><h2>MIDI 映射</h2><span>{midi.inputs.find(input => input.id === midi.activeInputID)?.name || '未连接'}</span></header>
        <div className="midi-monitor" aria-live="polite">
            <output aria-label="最近 MIDI 控制">{learning.message
                ? `CH ${learning.message.channel} · CC ${learning.message.controller} · ${learning.message.value}` : '—'}</output>
            <span>{learning.error || (learning.target ? '监听 CC' : '')}</span>
        </div>
        <div className="midi-mapping-table" role="table" aria-label="MIDI 映射">
            <div className="midi-mapping-row midi-mapping-heading" role="row">
                {['目标', '控制器', '通道', '数值', ''].map((title, i) => <span role="columnheader" key={i}>{title}</span>)}
            </div>
            {rows.map(row => {
                const destination = mappingDestination(row.target);
                const mapping = midi.mappings?.find(item => mappingDestination(item) === destination);
                const selected = !!learning.target && mappingDestination(learning.target) === destination;
                const last = learning.message;
                const value = mapping && last?.channel === mapping.channel && last.controller === mapping.controller ? last.value : null;
                return <div className="midi-mapping-row" role="row" data-midi-destination={destination} key={destination}>
                    <span role="rowheader">{row.label}</span>
                    <code role="cell">{mapping ? `CC ${mapping.controller}` : '—'}</code>
                    <span role="cell">{mapping?.channel ?? '—'}</span>
                    <output role="cell">{value ?? '—'}</output>
                    <div className="midi-mapping-actions" role="cell">
                        <button type="button" aria-label={`学习 ${row.label}`} title={`学习 ${row.label}`} aria-pressed={selected}
                            disabled={!midi.isEnabled || !midi.activeInputID} onClick={() => learning.learn(row.target)}><FontAwesomeIcon icon={faCrosshairs} /></button>
                        <button type="button" aria-label={`移除 ${row.label} 映射`} title={`移除 ${row.label} 映射`} disabled={!mapping}
                            onClick={() => { learning.cancel(); dispatch(removeMidiMapping(row.target)); }}><FontAwesomeIcon icon={faXmark} /></button>
                    </div>
                </div>;
            })}
        </div>
    </section>;
}
