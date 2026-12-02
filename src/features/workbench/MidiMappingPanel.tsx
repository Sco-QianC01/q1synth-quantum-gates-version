import React from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCrosshairs, faXmark } from '@fortawesome/free-solid-svg-icons';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { addMissingMappings, envelopeTargets, referenceMidiMappings, mappingDestination, midiSource, MidiTarget } from '../../midi/midiMappings';
import { removeMidiMapping, replaceMidiMappings } from '../../midi/midiSlice';
import { useMidiLearning } from '../../midi/useMidiLearning';

export default function MidiMappingPanel({ learning, qubitId }: { learning: ReturnType<typeof useMidiLearning>; qubitId?: string }) {
    const dispatch = useAppDispatch();
    const qubits = useAppSelector(state => state.quantum.program.qubits);
    const midi = useAppSelector(state => state.midi);
    const device = midi.inputs.find(input => input.id === midi.activeInputID);
    const last = learning.message;
    const unassigned = last && last.controller !== 64 && !midi.mappings?.some(mapping => midiSource(mapping) === midiSource(last));
    const rows: { target: MidiTarget; label: string }[] = [
        ...qubits.flatMap((qubit, i) => [
            { target: { target: 'theta' as const, qubit: qubit.id }, label: `q${i} θ` },
            { target: { target: 'phi' as const, qubit: qubit.id }, label: `q${i} φ` },
            { target: { target: 'lambda' as const, qubit: qubit.id }, label: `q${i} λ` },
        ]),
        { target: { target: 'volume' }, label: '总音量' },
        ...envelopeTargets.map((target, i) => ({
            target: { target }, label: (i < 4 ? '振幅' : '调制') + ['起音', '衰减', '维持', '释放'][i % 4],
        })),
        { target: { target: 'measure' }, label: '测量 Z' },
        { target: { target: 'drone' }, label: '持续音开关' },
    ];
    const referenceQubit = qubitId ?? qubits[0]?.id;
    const mappings = midi.mappings || [];
    const supplemented = referenceQubit ? addMissingMappings(mappings, referenceMidiMappings(referenceQubit)) : mappings;
    return <section className="midi-view">
        <header><h2>MIDI 映射</h2><span title={device?.id}>{device?.name || '未连接'}</span></header>
        <button type="button" disabled={supplemented.length === mappings.length} onClick={() => {
            learning.cancel();
            dispatch(replaceMidiMappings(supplemented));
        }}>补入参考 CC（通道 1）</button>
        <div className="midi-monitor" aria-live="polite">
            <output aria-label="最近 MIDI 控制">{learning.message
                ? `CH ${learning.message.channel} · CC ${learning.message.controller} · ${learning.message.value}` : '—'}</output>
            <span>{learning.error || (learning.target ? '拨动控制器' : unassigned ? '此 CC 未映射' : '')}</span>
        </div>
        <div className="midi-mapping-table" role="table" aria-label="MIDI 映射">
            <div className="midi-mapping-row midi-mapping-heading" role="row">
                {['目标', '控制器', '通道', '数值', ''].map((title, i) => <span role="columnheader" key={i}>{title}</span>)}
            </div>
            {rows.filter(({ target }) => !qubitId || !target.qubit || target.qubit === qubitId).map(row => {
                const destination = mappingDestination(row.target);
                const mapping = midi.mappings?.find(item => mappingDestination(item) === destination);
                const selected = !!learning.target && mappingDestination(learning.target) === destination;
                const value = mapping ? learning.values.get(midiSource(mapping)) : undefined;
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
