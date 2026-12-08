import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faAtom, faCodeBranch, faSliders, faWaveSquare, faSave, faFolderOpen, faDownload, faPlus, faTrash, faArrowUp, faArrowDown, faStop, faInfinity, faRotateLeft, faDice, faChevronDown, faChevronUp, faMinus, faPlug, faLock, faLockOpen } from '@fortawesome/free-solid-svg-icons';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { setActiveInput, enableMidi, replaceMidiMappings } from '../../midi/midiSlice';
import { useMidiLearning } from '../../midi/useMidiLearning';
import { addQubit, removeQubit, setQubitAngle, rotateQubit, setQubitRotation, setOutputAngle, addGate, dropGate, updateGate, removeGate, moveGate, getQuantumOutput, getQuantumDisplayVectors, getQuantumDisplayRotations, getQuantumControlOutput, beginQuantumMeasurement, clearMeasurement, replaceProgram } from '../../quantum/quantumSlice';
import { CcxControl, gateControlCount, operationWires, quantumGateNames, QuantumGate, QuantumOperation, Rotation } from '../../quantum/model';
import { directionThreshold, getOutputAngles, identityRotation } from '../../quantum/rotation';
import { useMeasurement } from '../../quantum/useMeasurement';
import { components, Component, Route, setRoute, disconnectRoute, moveRoute, toggleRouteLock, replaceRoutes, formatQuantumParams, sourceValue } from '../../patching/patchingSlice';
import { loadState, setSynth, setParam, reverseParamRange, toggleParamRangeLock, setSample, setRandomisedParams, setMeasureTime, setResetAfterMeasure, updateSamples, synthTypes, SynthType, Param } from '../../synthesis/synthesisSlice';
import { scaleParamValue } from '../../synthesis/mapping';
import { effectParams, genericParams, synthesisParams, usesSampleBuffer } from '../../synthesis/params';
import { noteOn, noteOff, allNotesOff } from '../../performance/actions';
import { usePerformanceInput } from '../../performance/usePerformanceInput';
import { decodeProject, encodeProject, Project, storageKey } from '../../project/project';
import { setProjectName, setSavedProject, markStorageRead } from '../../project/projectSlice';
import { actiasPerformancePresets, factoryPresets, factoryProject, presetSlots, presetSlotKey, presetSlotName } from '../../project/presets';
import BlochView from './BlochView';
import MidiMappingPanel from './MidiMappingPanel';
import CircuitLibrary from './CircuitLibrary';
import SampleWaveform from './SampleWaveform';
import WavetablePanel from './WavetablePanel';
import { usePointerDrag } from './usePointerDrag';
import PatchCables, { cableColors } from './PatchCables';
import './Workbench.css';

const tabs = [
    { id: 'qubits', label: '量子比特', icon: faAtom },
    { id: 'circuit', label: '量子电路', icon: faCodeBranch },
    { id: 'patch', label: '映射', icon: faSliders },
    { id: 'sound', label: '声音', icon: faWaveSquare },
    { id: 'midi', label: 'MIDI', icon: faPlug },
] as const;
const synthLabels: Record<SynthType, string> = { fm: 'FM', sampler: '采样器', granular: '颗粒', wavetable: '波表', wavegrid: '采样波表', subtractive: '减法' };
const keyLabels = ['Z', 'S', 'X', 'D', 'C', 'V', 'G', 'B', 'H', 'N', 'J', 'M', 'Q', '2', 'W', '3', 'E', 'R', '5', 'T', '6', 'Y', '7', 'U', ''];
const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const componentLabels: Record<Component, string> = {
    x: 'x', y: 'y', z: 'z', theta: 'θ', phi: 'φ', lambda: 'λ', p1: 'P(1)', radius: 'r', gesture: '拖动',
    gestureX: '横拖', gestureUp: '上拖', gestureDown: '下拖',
};
const directionArrows: Partial<Record<Component, string>> = { gestureX: '↔', gestureUp: '↑', gestureDown: '↓' };
const labelComponent = (component: Component) => componentLabels[component];
type PatchSource = Pick<Route, 'qubit' | 'component'>;
type PatchLead = PatchSource & { from?: string };
type DragItem = { kind: 'new'; gate: QuantumGate } | { kind: 'gate'; operation: QuantumOperation; controlPoint?: CcxControl }
    | { kind: 'jack'; param: string } | { kind: 'patch'; source: PatchLead };
type DropTarget = { kind: 'circuit'; target: string; before?: string; cell: string; edge: 'left' | 'right' | 'center' }
    | { kind: 'patch'; param: string } | { kind: 'patch-output'; output: PatchSource } | { kind: 'patch-disconnect' };
const isRotationGate = (gate: QuantumGate) => gate === 'Rx' || gate === 'Ry' || gate === 'Rz';
const gateDescriptions: Record<QuantumGate, string> = {
    X: '交换 |0⟩ 和 |1⟩', Y: '绕 Y 轴旋转半周', Z: '将 |1⟩ 的相位翻转',
    H: '在计算基和叠加基之间切换', S: '给 |1⟩ 增加 90° 相位', T: '给 |1⟩ 增加 45° 相位',
    Rx: '绕 X 轴旋转指定角度', Ry: '绕 Y 轴旋转指定角度', Rz: '绕 Z 轴旋转指定角度',
    CX: '控制位为 1 时翻转目标位', CZ: '两个位都为 1 时翻转该振幅的相位',
    CCX: '两个控制位都为 1 时翻转目标位', SWAP: '交换两个量子位的状态',
};
const probabilityEpsilon = 1e-12;

function probabilityText(probability: number, fixed = false) {
    if (probability <= probabilityEpsilon) return fixed ? '0.0%' : '0%';
    if (probability >= 1 - probabilityEpsilon) return fixed ? '100.0%' : '100%';
    const percent = probability * 100;
    if (percent < 0.1) return '<0.1%';
    if (percent > 99.9) return '>99.9%';
    return `${fixed ? percent.toFixed(1) : Number(percent.toFixed(1))}%`;
}

function scrollAtEdge(element: HTMLElement | null, x: number, y: number, horizontal = false) {
    if (!element) return false;
    const box = element.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return false;
    const leading = horizontal ? x - box.left : y - box.top;
    const trailing = horizontal ? box.right - x : box.bottom - y;
    const step = leading < 24 ? -Math.ceil((24 - leading) / 2) : trailing < 24 ? Math.ceil((24 - trailing) / 2) : 0;
    const axis = horizontal ? 'scrollLeft' : 'scrollTop';
    const before = element[axis];
    element[axis] += step;
    return before !== element[axis];
}

function sampleName(url: string) {
    const name = url.split('/').pop() || url;
    try { return decodeURIComponent(name); } catch { return name; }
}

export default function Workbench() {
    const dispatch = useAppDispatch();
    const synthesis = useAppSelector(state => state.synthesis);
    const quantum = useAppSelector(state => state.quantum);
    const routes = useAppSelector(state => state.patching);
    const midi = useAppSelector(state => state.midi);
    const projectState = useAppSelector(state => state.project);
    const { name, saved } = projectState;
    const output = useAppSelector(getQuantumOutput);
    const displayVectors = useAppSelector(getQuantumDisplayVectors);
    const displayRotations = useAppSelector(getQuantumDisplayRotations);
    const controls = useAppSelector(getQuantumControlOutput);
    const program = quantum.program;
    const [editTab, setTab] = useState<typeof tabs[number]['id']>('qubits');
    const [presentation, setPresentation] = useState<'edit' | 'perform' | 'stage'>('edit');
    const performing = presentation !== 'edit';
    const onStage = presentation === 'stage';
    const [editorKeyboardOpen, setEditorKeyboardOpen] = useState(true);
    const [performanceKeyboardOpen, setPerformanceKeyboardOpen] = useState(false);
    const keyboardOpen = performing ? performanceKeyboardOpen : editorKeyboardOpen;
    const [quickMidiOpen, setQuickMidiOpen] = useState(false);
    const tab = performing ? 'qubits' : editTab;
    const [selected, setSelected] = useState('q0');
    const [status, setStatus] = useState('');
    const [audioReady, setAudioReady] = useState(false);
    const [drone, setDrone] = useState(false);
    const [baseNote, setBaseNote] = useState(48);
    const [gate, setGate] = useState<QuantumGate>('H');
    const [control, setControl] = useState('');
    const [control2, setControl2] = useState('');
    const [angle, setAngle] = useState('90');
    const [editingGateId, setEditingGateId] = useState<string | null>(null);
    const [onlyActiveRoutes, setOnlyActiveRoutes] = useState(false);
    const [onlyCurrentCables, setOnlyCurrentCables] = useState(false);
    const [showFullControls, setShowFullControls] = useState(false);
    const [patchSource, setPatchSource] = useState<PatchLead | null>(null);
    const [pendingJack, setPendingJack] = useState<string | null>(null);
    const gateTools = useRef<HTMLDivElement>(null);
    const circuitScroll = useRef<HTMLDivElement>(null);
    const workbenchContent = useRef<HTMLDivElement>(null);
    const performanceSide = useRef<HTMLDivElement>(null);
    const patchBoard = useRef<HTMLDivElement>(null);
    const [presetsOpen, setPresetsOpen] = useState(false);
    const [presetSlot, setPresetSlot] = useState(1);
    const [slotEntries, setSlotEntries] = useState<(string | null)[]>([]);
    const presetToggle = useRef<HTMLButtonElement>(null);
    const file = useRef<HTMLInputElement>(null);
    const blochGrid = useRef<HTMLDivElement>(null);
    const qubitStrip = useRef<HTMLDivElement>(null);
    const pointerNotes = useRef(new Map<number, number>());
    const restored = useRef(false);
    const mounted = useRef(true);
    const measureRequest = useRef(0);
    const stageToggle = useRef<HTMLButtonElement>(null);
    const performanceToggle = useRef<HTMLButtonElement>(null);
    const wasOnStage = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useLayoutEffect(() => {
        if (onStage) performanceToggle.current?.focus({ preventScroll: true });
        else if (wasOnStage.current) stageToggle.current?.focus({ preventScroll: true });
        wasOnStage.current = onStage;
    }, [onStage]);
    const active = program.qubits.find(qubit => qubit.id === selected) || program.qubits[0];
    const index = program.qubits.indexOf(active);
    useLayoutEffect(() => {
        if (!performing || onStage) return;
        qubitStrip.current?.children[index]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        blochGrid.current?.children[index]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }, [performing, onStage, index, keyboardOpen]);
    const vector = displayVectors[index];
    const stateAngles = getOutputAngles(vector, displayRotations[index]);
    const values = formatQuantumParams(synthesis, routes, program, controls, quantum.transition);
    const samplesEnabled = usesSampleBuffer(synthesis.synth);
    const sampler = synthesis.synth === 'sampler';
    const measuring = !!quantum.transition;
    const phaseScale = quantum.transition && !quantum.transition.fromProjected
        ? 1 - quantum.transition.progress : Number(!quantum.measurement);
    const phaseDegrees = Math.abs(active.lambda) * phaseScale * 180 / Math.PI;
    const measurementPhase = quantum.transition?.phase === 'resetting' ? '归零' : '测量';
    const midiMappings = (midi.mappings || []).filter(mapping =>
        !mapping.qubit || program.qubits.some(qubit => qubit.id === mapping.qubit));
    const snapshot = encodeProject(name, program, routes, synthesis, midiMappings);
    useEffect(() => {
        if (status === '工程已保存' && snapshot !== saved) setStatus('');
    }, [status, snapshot, saved]);
    const controlCount = gateControlCount(gate);
    const rotating = isRotationGate(gate);
    const editingGateIndex = program.gates.findIndex(operation => operation.id === editingGateId);
    const editingGate = program.gates[editingGateIndex];
    const selectedControls = (kind: QuantumGate, target: string) => {
        const available = program.qubits.map(qubit => qubit.id).filter(id => id !== target);
        const count = gateControlCount(kind);
        if (count === 0) return {};
        const first = available.includes(control) ? control : available[0];
        if (count === 1) return { control: first };
        const remaining = available.filter(id => id !== first);
        return { control: first, control2: remaining.includes(control2) ? control2 : remaining[0] };
    };
    const controlsByGate = selectedControls(gate, active.id);
    const changePhase = (id: string, delta: number) => dispatch((dispatch, getState) => {
        const state = getState().quantum;
        const current = state.program.qubits.find(qubit => qubit.id === id);
        if (!current || state.transition) return;
        const start = state.measurement ? 0 : Math.abs(current.lambda);
        dispatch(setQubitAngle({ id, axis: 'lambda', value: Math.min(Math.PI, Math.max(0, start + delta)) }));
    });
    const qubitLabel = (id: string) => `q${program.qubits.findIndex(qubit => qubit.id === id)}`;
    const canSubmitGate = program.qubits.length > controlCount &&
        (!rotating || (angle.trim() !== '' && Number.isFinite(Number(angle)))) &&
        (!!editingGate || program.gates.length < 128);
    const editGate = (operation: QuantumOperation) => {
        setEditingGateId(operation.id);
        setGate(operation.gate);
        setSelected(operation.target);
        setControl(operation.control || '');
        setControl2(operation.control2 || '');
        setAngle(operation.angle === undefined ? '90' : String(operation.angle * 180 / Math.PI));
        gateTools.current?.scrollIntoView?.({ block: 'nearest' });
    };
    const submitGate = () => {
        if (!canSubmitGate) return;
        const operation = { gate, target: active.id, ...controlsByGate,
            ...(rotating ? { angle: Number(angle) * (Math.PI / 180) } : {}) };
        if (editingGate) {
            dispatch(updateGate({ id: editingGate.id, ...operation }));
            setEditingGateId(null);
        } else dispatch(addGate(operation));
    };
    const canUseSource = ({ qubit, component, from }: PatchLead) =>
        program.qubits.some(item => item.id === qubit) &&
        (!from || routes.some(route => route.param === from && !route.locked && route.qubit === qubit && route.component === component));
    const connectSource = ({ qubit, component, from }: PatchLead, param: string) => {
        if (!canUseSource({ qubit, component, from }) || !params.some(p => p.id === param && !p.rangeLocked) ||
            routes.some(route => route.param === param && route.locked)) return;
        if (from) dispatch(moveRoute({ from, to: param }));
        else dispatch(setRoute({ param, qubit, component }));
        setPatchSource(null); setPendingJack(null);
    };
    const disconnectCable = (source: PatchLead) => {
        if (source.from && canUseSource(source)) dispatch(disconnectRoute(source.from));
        setPatchSource(null); setPendingJack(null);
    };
    const drag = usePointerDrag<DragItem, DropTarget>((item, x, y) => {
        const element = document.elementFromPoint(x, y);
        if (item.kind === 'jack' || item.kind === 'patch') {
            if (item.kind === 'jack' || item.source.from) {
                if (item.kind === 'patch' && element?.closest('[data-patch-disconnect]')) return { kind: 'patch-disconnect' };
                const output = element?.closest<HTMLElement>('[data-output-qubit]');
                const { outputQubit, component } = output?.dataset ?? {};
                if (outputQubit && components.includes(component as Component)) {
                    return { kind: 'patch-output', output: { qubit: outputQubit, component: component as Component } };
                }
            }
            if (item.kind === 'jack') return null;
            const param = element?.closest<HTMLElement>('[data-patch-param]')?.dataset.patchParam;
            return param && !rangeLocked(param) && !routes.some(route => route.param === param && route.locked) ? { kind: 'patch', param } : null;
        }
        const cell = element?.closest<HTMLElement>('[data-circuit-cell]');
        const row = element?.closest<HTMLElement>('[data-wire]')?.dataset.wire;
        if (row === undefined) return null;
        if (item.kind === 'gate' && (item.controlPoint || (item.operation.gate === 'CCX' && !cell))) {
            const column = program.gates.findIndex(gate => gate.id === item.operation.id);
            return column < 0 ? null : {
                kind: 'circuit', target: row, cell: String(column), before: item.operation.id, edge: 'center',
            };
        }
        if (!cell || (item.kind === 'gate' && item.operation.gate !== 'CCX' && item.operation.control === row)) return null;
        const column = Number(cell.dataset.circuitCell);
        const box = cell.getBoundingClientRect();
        const after = column < program.gates.length && x > box.left + box.width / 2;
        return {
            kind: 'circuit', target: row, cell: String(column), edge: after ? 'right' : 'left',
            before: program.gates[column + Number(after)]?.id,
        };
    }, (item, drop) => {
        if (item.kind === 'jack') {
            if (drop.kind === 'patch-output') connectSource(drop.output, item.param);
            return;
        }
        if (item.kind === 'patch') {
            if (drop.kind === 'patch') connectSource(item.source, drop.param);
            if (drop.kind === 'patch-output' && item.source.from && canUseSource(item.source)) {
                connectSource(drop.output, item.source.from);
            }
            if (drop.kind === 'patch-disconnect') disconnectCable(item.source);
            return;
        }
        if (drop.kind !== 'circuit') return;
        const { target, before } = drop;
        if (item.kind === 'gate') {
            dispatch(dropGate({ id: item.operation.id, target, before, controlPoint: item.controlPoint }));
            if (item.operation.id === editingGateId) {
                const operation = dispatch((_, getState) => getState().quantum.program.gates.find(gate => gate.id === editingGateId));
                if (operation) {
                    setSelected(operation.target);
                    setControl(operation.control || '');
                    setControl2(operation.control2 || '');
                }
            }
            return;
        }
        const angleValue = gate === item.gate && angle.trim() !== '' && Number.isFinite(Number(angle)) ? Number(angle) : 90;
        dispatch(dropGate({ gate: item.gate, target, before,
            ...selectedControls(item.gate, target),
            angle: isRotationGate(item.gate) ? angleValue * (Math.PI / 180) : undefined }));
    }, (item, x, y) => {
        const patching = item.kind === 'patch' || item.kind === 'jack';
        const across = !patching && scrollAtEdge(circuitScroll.current, x, y, true);
        const panel = patching && scrollAtEdge(performanceSide.current, x, y);
        const spheres = patching && scrollAtEdge(blochGrid.current, x, y);
        const down = !panel && !spheres && scrollAtEdge(workbenchContent.current, x, y);
        return across || panel || spheres || down;
    });
    const selectedSource = patchSource && canUseSource(patchSource) ? patchSource : null;
    const preview = drag.preview;
    const hovered = preview?.target;
    const arm = async () => {
        try {
            await Tone.start();
            if (!mounted.current) return false;
            setAudioReady(true);
            return true;
        } catch {
            if (mounted.current) setStatus('音频启动失败，请重新尝试');
            return false;
        }
    };
    const midiLearning = useMidiLearning({
        onMeasure: () => { void measure(); },
        onDrone: () => setDrone(value => !value),
        onAudioStart: () => { void arm(); },
    });
    const cancelMidiLearning = midiLearning.cancel;
    useLayoutEffect(() => {
        if (quickMidiOpen) cancelMidiLearning();
    }, [quickMidiOpen, active.id, cancelMidiLearning]);
    useEffect(() => {
        if (!performing) return;
        const exit = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (quickMidiOpen) {
                setQuickMidiOpen(false);
                cancelMidiLearning();
            } else setPresentation(view => view === 'stage' ? 'perform' : 'edit');
        };
        window.addEventListener('keydown', exit);
        return () => window.removeEventListener('keydown', exit);
    }, [performing, quickMidiOpen, cancelMidiLearning]);
    const input = usePerformanceInput({
        inputId: midi.activeInputID, connectionRevision: midi.connectionRevision || 0, baseNote, latch: drone,
        onNoteOn: (id, note, velocity) => { arm(); dispatch(noteOn({ id, note, velocity })); },
        onNoteOff: id => { dispatch(noteOff(id)); },
        onAllNotesOff: () => { measureRequest.current++; dispatch(allNotesOff()); setDrone(false); midiLearning.cancel(); },
        onControlChange: midiLearning.onControlChange,
    });
    const releaseScreenNote = input.release;
    useLayoutEffect(() => {
        if (keyboardOpen && !onStage) return;
        pointerNotes.current.forEach((_, pointerId) => releaseScreenNote(`pointer:${pointerId}`));
        pointerNotes.current.clear();
    }, [keyboardOpen, onStage, releaseScreenNote]);
    const toggleKeyboard = () => {
        if (keyboardOpen && quickMidiOpen) {
            setQuickMidiOpen(false);
            cancelMidiLearning();
        }
        (performing ? setPerformanceKeyboardOpen : setEditorKeyboardOpen)(!keyboardOpen);
    };
    useMeasurement();
    const panic = () => { measureRequest.current++; pointerNotes.current.clear(); input.releaseAll(); setDrone(false); };
    const restoreOutput = () => { measureRequest.current++; dispatch(clearMeasurement()); };
    const restore = (project: Project, persisted = false) => {
        panic();
        dispatch(setSynth(project.synthesis.synth));
        dispatch((dispatch, getState) => {
            const source = project.synthesis.sampleSource && new URL(project.synthesis.sampleSource, window.location.origin).href;
            if (source) dispatch(updateSamples([source]));
            const current = getState().synthesis;
            const sample = source ? current.samples.indexOf(source) : project.synthesis.sample;
            dispatch(loadState({ ...current, ...project.synthesis, sample, gates: [] }));
        });
        dispatch(setParam({ id: 'volume', valuesI: 0, value: project.synthesis.params.globalParams[0].values[0] }));
        dispatch(replaceProgram(project.program));
        dispatch(replaceRoutes(project.routes));
        dispatch(replaceMidiMappings(project.midiMappings));
        drag.cancel();
        setPatchSource(null); setPendingJack(null);
        setEditingGateId(null);
        setSelected(project.program.qubits[0].id);
        dispatch(setProjectName(project.name));
        if (persisted) dispatch((dispatch, getState) => {
            const state = getState();
            dispatch(setSavedProject(encodeProject(project.name, state.quantum.program, state.patching, state.synthesis, state.midi.mappings)));
        });
        setStatus(persisted ? '工程已载入' : '工程已载入，尚未保存');
    };
    useEffect(() => {
        if (restored.current || projectState.storageRead) return;
        restored.current = true;
        dispatch(markStorageRead());
        try {
            const stored = localStorage.getItem(storageKey);
            if (stored) restore(decodeProject(stored), true);
        } catch { setStatus('本地工程无法读取，原记录已保留'); }
        // Load once; live edits must not be replaced on later store updates.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const save = () => {
        try { localStorage.setItem(storageKey, snapshot); dispatch(setSavedProject(snapshot)); setStatus('工程已保存'); }
        catch { setStatus('保存失败，浏览器存储不可用'); }
    };
    const refreshSlots = () => {
        try { setSlotEntries(presetSlots.map(slot => localStorage.getItem(presetSlotKey(slot)))); }
        catch { setSlotEntries([]); setStatus('预设存储不可用'); }
    };
    const loadPreset = (read: () => Project) => {
        try {
            const preset = read();
            if (snapshot !== saved && !window.confirm('载入预设将替换当前未保存的设置，是否继续？')) return;
            restore(preset);
            setPresetsOpen(false);
            setStatus(`已载入预设：${preset.name || '未命名工程'}`);
        } catch { setStatus('预设无法载入，当前工程已保留'); }
    };
    const writeSlot = (clear: boolean) => {
        try {
            const key = presetSlotKey(presetSlot);
            const current = localStorage.getItem(key);
            if (current !== null && !window.confirm(`${clear ? '清空' : '覆盖'}槽位 ${presetSlot}「${presetSlotName(current)}」？`)) return;
            if (clear) localStorage.removeItem(key);
            else localStorage.setItem(key, snapshot);
            refreshSlots();
            setStatus(`槽位 ${presetSlot} 已${clear ? '清空' : '保存'}`);
        } catch { setStatus('无法写入预设，请检查浏览器存储'); }
    };
    const exportProject = () => {
        const url = URL.createObjectURL(new Blob([snapshot], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${name.replace(/[\\/:*?"<>|]/g, '_') || 'Q1Synth'}.q1synth.json`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const importProject = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const source = event.target.files?.[0];
        event.target.value = '';
        if (!source) return;
        try {
            if (source.size > 1024 * 1024) throw new Error('工程文件超过 1 MB');
            const text = await source.text();
            if (!mounted.current) return;
            const project = decodeProject(text);
            if (snapshot !== saved && !window.confirm('载入工程将替换当前未保存的设置，是否继续？')) return;
            restore(project);
        } catch (error) { setStatus(error instanceof Error ? error.message : '工程载入失败'); }
    };
    const measure = async () => {
        const request = ++measureRequest.current;
        if (!await arm() || request !== measureRequest.current) return;
        try { dispatch(beginQuantumMeasurement(synthesis.measureTime, synthesis.resetAfterMeasure)); }
        catch { setStatus('测量失败，请检查电路'); }
    };
    const paramSlider = (param: Param, endpoint: number, suffix = '', displayValue?: number) => <input
        type="range" min="0" max="1" step="0.001" value={param.values[endpoint]}
        aria-valuetext={displayValue === undefined ? undefined : String(displayValue)}
        aria-label={`${param.type}${suffix}`} onChange={event => dispatch(setParam({ id: param.id, valuesI: endpoint, value: Number(event.target.value) }))} />;
    const params = [...synthesis.params.xParams, ...synthesis.params.yParams, ...synthesis.params.zParams];
    const rangeLocked = (id: string) => params.some(param => param.id === id && param.rangeLocked);
    const randomizeGroup = (label: string, group: Param[]) => <button className="group-random" type="button"
        aria-label={`随机化${label}范围`} title="随机调整此组未锁定的 A/B 范围" onClick={() => {
            const unlocked = group.filter(param => !rangeLocked(param.id) && !routes.some(route => route.param === param.id && route.locked));
            dispatch(setRandomisedParams(unlocked.map(param => ({ id: param.id, values: param.values.map(() => Math.random()) }))));
        }}>{label} <FontAwesomeIcon icon={faDice} /></button>;
    const patchBatchControls = (restrictToCurrent: boolean) => {
        const candidates = params.filter(param => !param.rangeLocked && param.values[0] !== param.values[1] &&
            !routes.some(route => route.param === param.id));
        const removable = new Set(routes.filter(route => !route.locked &&
            (!restrictToCurrent || route.qubit === active.id) &&
            params.some(param => param.id === route.param)).map(route => route.param));
        const settlePatch = () => { drag.cancel(); setPatchSource(null); setPendingJack(null); };
        return <>
            <button type="button" disabled={!candidates.length} title="把有 A/B 范围的空端子接到当前球"
                onClick={() => {
                    const axes: Component[] = vector.radius < directionThreshold
                        ? ['gestureX', 'gestureUp', 'gestureDown'] : ['x', 'y', 'z'];
                    const start = Math.floor(Math.random() * axes.length);
                    settlePatch();
                    dispatch(replaceRoutes([...routes, ...candidates.map((param, i) => ({
                        param: param.id, qubit: active.id, component: axes[(start + i) % axes.length],
                    }))]));
                }}>自动接线</button>
            <button type="button" disabled={!removable.size} title="清除当前范围内未锁定的接线"
                onClick={() => {
                    if (!window.confirm('清除未锁定的接线？')) return;
                    settlePatch();
                    dispatch(replaceRoutes(routes.filter(route => !removable.has(route.param))));
                }}>清除接线</button>
        </>;
    };
    const primaryParamIds = new Set([synthesis.synth === 'granular' ? 'bend' : 'n', ...synthesisParams[synthesis.synth].slice(0, 2).map(param => param.id),
        'bend', 'amp', 'pan', 'reverb', ...routes.map(route => route.param)]);
    const connecting = !!pendingJack || !!selectedSource || preview?.item.kind === 'patch' || preview?.item.kind === 'jack';
    const canDisconnect = Boolean(selectedSource?.from || (preview?.item.kind === 'patch' && preview.item.source.from));
    const visibleCable = selectedSource?.from && (!onlyCurrentCables || selectedSource.qubit === active.id)
        ? selectedSource : null;
    const focusCable = ({ param, qubit, component }: Route) => {
        setPendingJack(null);
        if (routes.some(route => route.param === param && route.locked)) return;
        const jack = Array.from(patchBoard.current?.querySelectorAll<HTMLButtonElement>('[data-cable-input]') ?? [])
            .find(button => button.dataset.cableInput === param);
        jack?.focus({ preventScroll: true });
        setPatchSource(selectedSource?.from === param ? null : { from: param, qubit, component });
    };
    const patchPorts = (qubit: string, wire: number, live = false) => {
        const compact = live && !showFullControls;
        const wired = routes.filter(route => route.qubit === qubit).map(route => route.component);
        const defaultPorts: readonly Component[] = wired.length ? wired : ['x', 'y', 'z'];
        const visible = components.filter(component => !compact || defaultPorts.includes(component));
        return <div className={`patch-ports${live ? ' sphere-ports' : ''}${compact ? ' sphere-ports--compact' : ''}`}
            role="group" aria-label={`q${wire} 输出`}>
            {visible.map(component => {
                const armed = !selectedSource?.from && selectedSource?.qubit === qubit && selectedSource.component === component;
                return <button type="button" key={component} className="patch-port"
                    data-component={component} data-connected={wired.includes(component)} aria-pressed={armed}
                    data-output-qubit={qubit}
                    data-cable-wire={live ? wire : undefined}
                    data-cable-active={(live && visibleCable?.qubit === qubit &&
                        visibleCable.component === component) || undefined}
                    data-drop-active={(hovered?.kind === 'patch-output' && hovered.output.qubit === qubit &&
                        hovered.output.component === component) || undefined}
                    aria-label={`从 q${wire} ${labelComponent(component)} 连接`}
                    title={component === 'gesture' ? '旋转角度，0° 到 180°' : undefined}
                    onPointerDown={event => drag.start(event, { kind: 'patch', source: { qubit, component } })}
                    onClick={() => {
                        if (pendingJack) connectSource({ qubit, component }, pendingJack);
                        else if (selectedSource?.from) connectSource({ qubit, component }, selectedSource.from);
                        else setPatchSource(armed ? null : { qubit, component });
                    }}>
                    {labelComponent(component)}</button>;
            })}
        </div>;
    };
    const patchRows = (compact: boolean, selectedOnly = false, jacks = false, group?: Param[]) => {
        const live = compact && jacks;
        const visible = params.filter(param => (!compact || showFullControls || primaryParamIds.has(param.id)) &&
            (!group || group.some(item => item.id === param.id)) &&
            (!selectedOnly || routes.some(route => route.param === param.id && route.qubit === active.id)));
        return <div className={`route-table ${compact ? 'compact' : ''}`}>
        {visible.length === 0 && <p className="mapping-empty">q{index} 暂无参数映射</p>}
        {visible.map(param => {
            const route = routes.find(item => item.param === param.id && program.qubits.some(q => q.id === item.qubit));
            const signal = route ? Math.max(0, Math.min(1, sourceValue(route, program, controls))) : 0;
            const cable = route && { qubit: route.qubit, component: route.component, from: param.id };
            const [a, b] = param.values;
            const valueA = scaleParamValue(param, a);
            const valueB = scaleParamValue(param, b);
            const output = values[param.id];
            const position = param.id === 'n' || param.max === param.min
                ? a + (b - a) * signal : Math.max(0, Math.min(1, (output - param.min) / (param.max - param.min)));
            const jack = jacks && <button type="button" className="patch-jack" aria-label={`接入${param.type}`}
                title={`接入${param.type}`} data-connected={!!route} data-component={route?.component}
                data-cable-input={live ? param.id : undefined}
                data-cable-active={(live && visibleCable?.from === param.id) || undefined}
                style={live && route ? { color: cableColors[program.qubits.findIndex(qubit => qubit.id === route.qubit)] } : undefined}
                aria-pressed={cable ? selectedSource?.from === param.id : pendingJack === param.id}
                aria-disabled={!!(route?.locked || param.rangeLocked)}
                onPointerDown={event => {
                    if (route?.locked || param.rangeLocked || selectedSource) return;
                    if (cable) drag.start(event, { kind: 'patch', source: cable });
                    else drag.start(event, { kind: 'jack', param: param.id });
                }}
                onClick={() => {
                    if (route && (!selectedSource || selectedSource.from === param.id)) focusCable(route);
                    else if (selectedSource) connectSource(selectedSource, param.id);
                    else if (!route && !param.rangeLocked) setPendingJack(pendingJack === param.id ? null : param.id);
                }}
                onKeyDown={event => {
                    if (cable && (event.key === 'Delete' || event.key === 'Backspace')) {
                        event.preventDefault();
                        disconnectCable(cable);
                    }
                }} />;
            const reverse = route && <button type="button" className="reverse-range" aria-label={`反转${param.type}范围`} title="交换 A / B"
                disabled={a === b} onClick={() => dispatch(reverseParamRange(param.id))}>⇄</button>;
            return <div className="route-row" key={param.id} data-patch-param={jacks ? param.id : undefined}
                data-cable-active={(live && visibleCable?.from === param.id) || undefined}
                data-drop-active={(hovered?.kind === 'patch' && hovered.param === param.id) || undefined}>
                <div className="route-name">{!live && jack}
                    <span>{param.type}</span><output aria-label={live ? `${param.type}当前值` : undefined}>{Number(output.toFixed(2))}</output>
                    {(!live || showFullControls || route?.locked || param.rangeLocked) && <button type="button" className="route-lock"
                        aria-label={`锁定${param.type}${route ? '接线' : '范围'}`} aria-pressed={!!(route?.locked || param.rangeLocked)}
                        title={route?.locked || param.rangeLocked ? '解除锁定' : '锁定自动接线与随机范围'}
                        onClick={() => { setPatchSource(null); setPendingJack(null); dispatch(route && !param.rangeLocked ? toggleRouteLock(param.id) : toggleParamRangeLock(param.id)); }}>
                        <FontAwesomeIcon icon={route?.locked || param.rangeLocked ? faLock : faLockOpen} />
                    </button>}
                </div>
                <div className="route-source">
                <select aria-label={`${param.type}来源`} disabled={route?.locked || param.rangeLocked} value={route ? `${route.qubit}:${route.component}` : ''}
                    onChange={event => {
                        if (!event.target.value) dispatch(disconnectRoute(param.id));
                        else {
                            const split = event.target.value.lastIndexOf(':');
                            dispatch(setRoute({ param: param.id, qubit: event.target.value.slice(0, split), component: event.target.value.slice(split + 1) as Component }));
                        }
                    }}>
                    <option value="">固定</option>
                    {program.qubits.map((qubit, i) => <optgroup key={qubit.id} label={`q${i}`}>{components.map(component =>
                        <option key={component} value={`${qubit.id}:${component}`}>q{i} · {labelComponent(component)}</option>)}</optgroup>)}
                </select>
                {live && jack}
                {!compact && route && <div className="route-signal" title="归一化来源读数">
                    <meter min="0" max="1" value={signal} aria-label={`${param.type}来源读数`} />
                    <span>{Math.round(signal * 100)}%</span>
                </div>}</div>
                {jacks ? <div className="performance-range" role="group" aria-label={`${param.type}范围`}>
                    <div className="performance-rail" style={{
                        '--range-start': `${Math.min(a, b) * 100}%`, '--range-end': `${Math.max(a, b) * 100}%`,
                        '--range-current': `${position * 100}%`,
                    } as React.CSSProperties}>
                        <div className="performance-range-track" aria-hidden="true"><i /></div>
                        {paramSlider(param, 0, '范围 A', valueA)}
                        {paramSlider(param, 1, '范围 B', valueB)}
                    </div>
                    <div className="performance-range-values">
                        <span title="来源读数为 0 时的参数值">A <output>{valueA}</output></span>
                        <span title="来源读数为 1 时的参数值">B <output>{valueB}</output></span>{reverse}
                    </div>
                </div> : <>
                    <div className="endpoint"><span title="来源读数为 0 时的参数值">A</span>{paramSlider(param, 0, '范围 A')}<output>{valueA}</output></div>
                    <div className="endpoint"><span title="来源读数为 1 时的参数值">B</span>{paramSlider(param, 1, '范围 B')}<output>{valueB}</output>{!compact && reverse}</div>
                </>}
            </div>;
        })}
        </div>;
    };
    const envelope = (group: 'envParams' | 'modEnvParams', title: string) => <fieldset className="envelope">
        <legend>{title}</legend>
        {synthesis.params[group].map(param => <label key={param.id}>{param.type}{paramSlider(param, 0, title)}<output>{scaleParamValue(param, param.values[0])}{param.id.endsWith('s') ? '' : ' s'}</output></label>)}
    </fieldset>;
    const soundPanel = () => <section className="sound-view" aria-label={`${synthLabels[synthesis.synth]}声音设置`}>
        <section className="sound-section" aria-label="音源参数">
            <header><h2>{randomizeGroup('音源参数', synthesisParams[synthesis.synth])}</h2>
                {samplesEnabled && <label className="sample-select">采样<select aria-label="采样" value={synthesis.sample} onChange={event => dispatch(setSample(Number(event.target.value)))}>
                    {synthesis.samples.map((url, i) => <option key={url} value={i}>{sampleName(url)}</option>)}</select></label>}
            </header>
            {(synthesis.synth === 'wavetable' || synthesis.synth === 'wavegrid') && <label className="sample-mode">波表方式
                <select aria-label="波表方式" value={synthesis.synth} onChange={event => { setPatchSource(null); setPendingJack(null); dispatch(setSynth(event.target.value as SynthType)); }}>
                    <option value="wavetable">内建波形</option><option value="wavegrid">二维采样</option>
                </select>
            </label>}
            {synthesis.synth === 'wavegrid' && synthesis.sampleError && <button type="button" onClick={() => dispatch(setSample(synthesis.sample))}>重新载入波表</button>}
            {sampler && <label className="sample-mode">触发方式<select aria-label="采样触发方式"
                value={values.samplerLoop} disabled={routes.some(route => route.param === 'samplerLoop')}
                onChange={event => dispatch(setParam({ id: 'samplerLoop', valuesI: 0, value: Number(event.target.value) }))}>
                <option value={0}>单次</option><option value={1}>循环</option>
            </select></label>}
            {(sampler || synthesis.synth === 'granular') && <SampleWaveform source={synthesis.samples[synthesis.sample]} failed={synthesis.sampleError}
                begin={values.begin} end={values.end} looping={!sampler || values.samplerLoop === 1}
                mapped={{
                    begin: routes.some(route => route.param === 'begin'),
                    end: routes.some(route => route.param === 'end'),
                }}
                onChange={(id, value) => dispatch(setParam({ id, valuesI: 0, value }))}
                onRetry={() => dispatch(setSample(synthesis.sample))} />}
            {synthesis.synth === 'wavetable' && <WavetablePanel table={values.waveTable === 1 ? 1 : 0}
                position={values.wavePosition} mappedTable={routes.some(route => route.param === 'waveTable')}
                mappedPosition={routes.some(route => route.param === 'wavePosition')}
                onChange={(id, value) => dispatch(setParam({ id, valuesI: 0, value }))} />}
            {patchRows(false, false, false, synthesisParams[synthesis.synth])}
        </section>
        <div className="sound-envelopes">{envelope('envParams', '振幅包络')}{synthesis.synth === 'fm' && envelope('modEnvParams', '调制包络')}</div>
        <section className="sound-section" aria-label="音高与增益">
            <header><h2>{randomizeGroup('音高与增益', genericParams)}</h2></header>
            {patchRows(false, false, false, genericParams)}
        </section>
        <section className="sound-section" aria-label="效果">
            <header><h2>{randomizeGroup('效果', effectParams)}</h2></header>
            {patchRows(false, false, false, effectParams)}
        </section>
    </section>;
    const circuitPanel = () => <section className="circuit-view">
        <header><h2>电路编排</h2><CircuitLibrary program={program} onLoad={next => { dispatch(replaceProgram(next)); setEditingGateId(null); }} /><span>{program.gates.length} / 128</span></header>
        <div className="gate-palette" role="group" aria-label="量子门库">
            {quantumGateNames.map(item => <button type="button" key={item} aria-label={`门库 ${item}`}
                title={gateDescriptions[item]} disabled={program.gates.length >= 128 || program.qubits.length <= gateControlCount(item)}
                onPointerDown={event => drag.start(event, { kind: 'new', gate: item })}
                onClick={() => {
                    setEditingGateId(null);
                    setGate(item);
                    gateTools.current?.querySelector('select')?.focus();
                }}>{item}</button>)}
        </div>
        <p className="editor-hint">拖门到线路或格子的两侧。CCX 的控制点也可拖动，放到同门的端点上会交换线路。</p>
        <div className="circuit-scroll" ref={circuitScroll} tabIndex={0} aria-label="量子电路线路">
            <div className="circuit-wires" style={{ minWidth: 64 + (program.gates.length + 1) * 66 }}>
                {program.gates.map((operation, i) => {
                    if (!operation.control) return null;
                    const wires = operationWires(operation).map(id => program.qubits.findIndex(q => q.id === id));
                    const from = Math.min(...wires);
                    const to = Math.max(...wires);
                    return <span aria-hidden="true" key={operation.id} className="circuit-connection"
                        style={{ left: 64 + i * 66 + 33, top: from * 52 + 26, height: (to - from) * 52 }} />;
                })}
                {program.qubits.map((qubit, i) => {
                    const highlight = (column: number) => hovered?.kind === 'circuit' && hovered.target === qubit.id &&
                        hovered.cell === String(column) ? hovered.edge : undefined;
                    return <div className="circuit-wire" key={qubit.id} data-wire={qubit.id}><strong>q{i}</strong>
                        {program.gates.map((operation, gateIndex) => {
                            const controlPoint = operation.control === qubit.id ? 'control' :
                                operation.control2 === qubit.id ? 'control2' : undefined;
                            return <span key={operation.id} data-circuit-cell={gateIndex} data-drop-edge={highlight(gateIndex)}
                                className={`wire-cell${controlPoint ? ' control' : ''}`}>
                                {operation.target === qubit.id && <button type="button" className="wire-gate"
                                    aria-label={`从电路图编辑门 ${gateIndex + 1}`} aria-pressed={editingGate?.id === operation.id}
                                    onPointerDown={event => drag.start(event, { kind: 'gate', operation })}
                                    onClick={() => editGate(operation)}>{operation.gate === 'SWAP' ? '×' : operation.gate}</button>}
                                {controlPoint && <button type="button" className="wire-control"
                                    aria-label={`第 ${gateIndex + 1} 门控制点 ${controlPoint === 'control' ? 1 : 2}`}
                                    title="拖到另一线路" onPointerDown={event => drag.start(event, { kind: 'gate', operation, controlPoint })}
                                    onClick={() => editGate(operation)}>{operation.gate === 'SWAP' ? '×' : '●'}</button>}
                            </span>;
                        })}
                        <span className="wire-cell wire-end" data-circuit-cell={program.gates.length}
                            data-drop-edge={highlight(program.gates.length)} title={`追加到 q${i}`} aria-hidden="true">+</span>
                    </div>;
                })}
            </div>
        </div>
        <div className="gate-tools" ref={gateTools}>
            {editingGate && <span className="gate-edit-status">编辑第 {editingGateIndex + 1} 门</span>}
            <label>量子门<select aria-label="量子门" value={gate} onChange={event => setGate(event.target.value as QuantumGate)}>{quantumGateNames.map(item => <option key={item}>{item}</option>)}</select></label>
            <label>目标<select aria-label="目标量子比特" value={active.id} onChange={event => setSelected(event.target.value)}>{program.qubits.map((qubit, i) => <option key={qubit.id} value={qubit.id}>q{i}</option>)}</select></label>
            {controlCount > 0 && <label>{gate === 'SWAP' ? '交换位' : controlCount === 2 ? '控制 1' : '控制'}
                <select aria-label={gate === 'SWAP' ? '交换量子比特' : '控制量子比特'} value={controlsByGate.control ?? ''} onChange={event => setControl(event.target.value)}>
                    {program.qubits.filter(q => q.id !== active.id).map(qubit => <option key={qubit.id} value={qubit.id}>{qubitLabel(qubit.id)}</option>)}
                </select></label>}
            {controlCount === 2 && <label>控制 2
                <select aria-label="第二控制量子比特" value={controlsByGate.control2 ?? ''} onChange={event => setControl2(event.target.value)}>
                    {program.qubits.filter(q => q.id !== active.id && q.id !== controlsByGate.control)
                        .map(qubit => <option key={qubit.id} value={qubit.id}>{qubitLabel(qubit.id)}</option>)}
                </select></label>}
            {rotating && <label>角度 °<input aria-label="电路旋转角度滑轨" type="range" min="-360" max="360" step="1"
                value={Number(angle) || 0} onChange={event => {
                    const degrees = Number(event.target.value);
                    setAngle(String(degrees));
                    if (editingGate && editingGate.gate === gate) dispatch(updateGate({ ...editingGate, angle: degrees * Math.PI / 180 }));
                }} /><input aria-label="量子门角度" type="number" value={angle} onChange={event => setAngle(event.target.value)} /></label>}
            <button aria-label={editingGate ? '应用修改' : '添加量子门'} disabled={!canSubmitGate} onClick={submitGate}>
                {editingGate ? '应用修改' : <><FontAwesomeIcon icon={faPlus} /> 添加</>}
            </button>
            {editingGate ? <button onClick={() => setEditingGateId(null)}>取消修改</button> : <button onClick={() => {
                if (program.gates.length && !window.confirm('载入 Bell 电路将替换当前电路，是否继续？')) return;
                dispatch(replaceProgram({ qubits: [{ id: 'q0', theta: 0, phi: 0, lambda: 0 }, { id: 'q1', theta: 0, phi: 0, lambda: 0 }], gates: [{ id: 'bell-h', gate: 'H', target: 'q0' }, { id: 'bell-cx', gate: 'CX', control: 'q0', target: 'q1' }] }));
                dispatch(replaceRoutes(routes.filter(route => route.qubit === 'q0' || route.qubit === 'q1')));
            }}>Bell</button>}
        </div>
        <ol className="gate-list">{program.gates.map((operation, i) => <li key={operation.id}>
            <span className="gate-number">{String(i + 1).padStart(2, '0')}</span>
            <button type="button" className="gate-list-edit" aria-label={`编辑门 ${i + 1}`} aria-pressed={editingGate?.id === operation.id}
                onClick={() => editGate(operation)}>{operation.gate}</button>
            <span>{operation.control ? `${operationWires(operation).slice(0, -1).map(qubitLabel).join(' + ')} ${operation.gate === 'SWAP' ? '↔' : '→'} ` : ''}
                {qubitLabel(operation.target)}{operation.angle !== undefined ? ` · ${(operation.angle * 180 / Math.PI).toFixed(1)}°` : ''}</span>
            <button aria-label={`上移门 ${i + 1}`} title="上移" disabled={i === 0} onClick={() => dispatch(moveGate({ id: operation.id, direction: -1 }))}><FontAwesomeIcon icon={faArrowUp} /></button>
            <button aria-label={`下移门 ${i + 1}`} title="下移" disabled={i === program.gates.length - 1} onClick={() => dispatch(moveGate({ id: operation.id, direction: 1 }))}><FontAwesomeIcon icon={faArrowDown} /></button>
            <button aria-label={`删除门 ${i + 1}`} title="删除门" onClick={() => {
                dispatch(removeGate(operation.id));
                if (editingGateId === operation.id) setEditingGateId(null);
            }}><FontAwesomeIcon icon={faTrash} /></button>
        </li>)}</ol>
    </section>;
    let whiteIndex = 0;
    const previewSource = preview?.item.kind === 'patch' ? preview.item.source : undefined;
    const previewColor = tab === 'qubits' && previewSource
        ? cableColors[program.qubits.findIndex(qubit => qubit.id === previewSource.qubit)] : undefined;
    const measureActions = (
        <div className="measure-actions">
            <button className="measure-button" disabled={measuring} onClick={measure}><FontAwesomeIcon icon={faDice} />{measuring ? `${measurementPhase} ${Math.round((quantum.transition?.progress || 0) * 100)}%` : '测量 Z'}</button>
            <button aria-label={measuring ? '取消测量' : '恢复电路输出'} title={measuring ? '取消测量' : '恢复电路输出'} onClick={restoreOutput}><FontAwesomeIcon icon={measuring ? faStop : faRotateLeft} /></button>
        </div>
    );

    return <div className={`workbench${performing ? ' workbench--perform' : ''}${onStage ? ' workbench--stage' : ''}`} {...drag.handlers}
        onKeyDown={event => {
            if ((event.key === 'Backspace' || event.key === 'Delete') && !event.defaultPrevented &&
                !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.repeat &&
                !(event.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]')) {
                if (tab === 'circuit' && editingGate && (event.target as HTMLElement).closest('.circuit-view')) {
                    event.preventDefault();
                    dispatch(removeGate(editingGate.id));
                    setEditingGateId(null);
                } else if (selectedSource && (event.target as HTMLElement).closest('.patch-ports, .sphere-ports, .patch-jack')) {
                    event.preventDefault();
                    dispatch(replaceRoutes(routes.filter(route => route.locked || (selectedSource.from
                        ? route.param !== selectedSource.from
                        : route.qubit !== selectedSource.qubit || route.component !== selectedSource.component))));
                    setPatchSource(null); setPendingJack(null);
                }
            }
            if (event.key === 'Escape' && (preview || selectedSource || pendingJack)) {
                drag.cancel();
                setPatchSource(null); setPendingJack(null);
                event.preventDefault();
            }
        }}>
        {preview && (preview.item.kind === 'patch' || preview.item.kind === 'jack'
            ? <span className="patch-lead" aria-hidden="true" data-component={previewSource?.component}
                style={{ left: preview.originX, top: preview.originY,
                    background: previewColor,
                    width: Math.hypot(preview.x - preview.originX, preview.y - preview.originY),
                    transform: `rotate(${Math.atan2(preview.y - preview.originY, preview.x - preview.originX)}rad)` }} />
            : <span className="gate-ghost" aria-hidden="true"
                style={{ left: preview.x + 12, top: preview.y + 12 }}>
                {preview.item.kind === 'new' ? preview.item.gate : preview.item.operation.gate}</span>)}
        <header className="wb-header">
            <h1>量子合成器 <span>Q1Synth</span></h1>
            {onStage && <span className="stage-qubit">q{index}</span>}
            <div className="project-tools">
                <span title={snapshot === saved ? '已保存' : '未保存'} className={`save-dot ${snapshot === saved ? 'saved' : ''}`} />
                <input aria-label="工程名称" maxLength={80} value={name} onChange={event => dispatch(setProjectName(event.target.value))} />
                <button title="保存工程" aria-label="保存工程" onClick={save}><FontAwesomeIcon icon={faSave} /></button>
                <button title="打开工程" aria-label="打开工程" onClick={() => file.current?.click()}><FontAwesomeIcon icon={faFolderOpen} /></button>
                <button title="导出工程" aria-label="导出工程" onClick={exportProject}><FontAwesomeIcon icon={faDownload} /></button>
                <div className="preset-tool" onKeyDown={event => {
                    if (event.key === 'Escape' && presetsOpen) {
                        setPresetsOpen(false);
                        presetToggle.current?.focus();
                    }
                }}>
                    <button ref={presetToggle} type="button" aria-expanded={presetsOpen} aria-controls="workbench-presets" onClick={() => {
                        if (!presetsOpen) refreshSlots();
                        setPresetsOpen(!presetsOpen);
                    }}>预设</button>
                    <section className="preset-panel" id="workbench-presets" aria-label="预设库" hidden={!presetsOpen}>
                        <div className="factory-presets">
                            {['performance', ...synthTypes, 'reference'].map(group => {
                                const presets = group === 'performance' ? actiasPerformancePresets : factoryPresets.filter(preset => group === 'reference'
                                    ? preset.reference : !preset.reference && preset.synth === group);
                                if (!presets.length) return null;
                                return <section className="preset-group" key={group}>
                                    <h2>{group === 'performance' ? '演奏工程' : group === 'reference' ? '参考音色' : synthLabels[group as SynthType]}</h2>
                                    {presets.map(preset => <button key={preset.name} type="button" className="factory-preset"
                                        aria-label={`载入${group === 'performance' ? '演奏工程 ' : ''}${preset.name}`}
                                        onClick={() => loadPreset(() => factoryProject(preset, synthesis.params.globalParams[0].values[0], synthesis.measureTime, midiMappings))}>
                                        {preset.name}<span>{group === 'performance' ? synthLabels[preset.synth] : preset.description}</span>
                                    </button>)}
                                </section>;
                            })}
                        </div>
                        <label className="preset-slot">自订槽位<select aria-label="自订槽位" value={presetSlot} onChange={event => setPresetSlot(Number(event.target.value))}>
                            {presetSlots.map(slot => <option key={slot} value={slot}>{slot} · {presetSlotName(slotEntries[slot - 1] ?? null)}</option>)}
                        </select></label>
                        <div className="preset-actions">
                            <button type="button" onClick={() => writeSlot(false)}>存入当前</button>
                            <button type="button" disabled={slotEntries[presetSlot - 1] == null} onClick={() => loadPreset(() =>
                                decodeProject(localStorage.getItem(presetSlotKey(presetSlot)) ?? ''))}>载入槽位</button>
                            <button type="button" disabled={slotEntries[presetSlot - 1] == null} onClick={() => writeSlot(true)}>清空槽位</button>
                        </div>
                    </section>
                </div>
                <input ref={file} type="file" accept=".json,.q1synth" onChange={importProject} hidden />
            </div>
            {performing && !onStage && <button ref={stageToggle} type="button" className="stage-toggle" onClick={async () => {
                if (!audioReady && !await arm()) return;
                drag.cancel();
                setPatchSource(null); setPendingJack(null);
                setQuickMidiOpen(false);
                cancelMidiLearning();
                setPresentation(view => view === 'perform' ? 'stage' : view);
            }}>舞台视图</button>}
            <button ref={performanceToggle} type="button" className="performance-mode-toggle"
                aria-keyshortcuts={performing ? 'Escape' : undefined} onClick={() => {
                if (onStage) {
                    setPresentation('perform');
                    return;
                }
                if (!performing) {
                    setPresetsOpen(false);
                    setPerformanceKeyboardOpen(false);
                }
                setQuickMidiOpen(false);
                cancelMidiLearning();
                setPresentation(performing ? 'edit' : 'perform');
            }}>{onStage ? '返回演奏' : performing ? '退出演奏' : '演奏模式'}</button>
        </header>
        <div className="wb-body">
            <nav className="wb-nav" aria-label="工作台">
                {tabs.map(item => <button key={item.id} aria-pressed={tab === item.id} onClick={() => { midiLearning.cancel(); setPatchSource(null); setPendingJack(null); setTab(item.id); }}>
                    <FontAwesomeIcon icon={item.icon} /><span>{item.label}</span>
                </button>)}
            </nav>
            <main className="wb-main">
                <div className="wb-toolbar">
                    <div className="engine-tabs" aria-label="声音引擎">{synthTypes.filter(synth => synth !== 'wavegrid').map(synth =>
                        <button key={synth} aria-pressed={synthesis.synth === synth || (synth === 'wavetable' && synthesis.synth === 'wavegrid')} onClick={() => {
                            setPatchSource(null); setPendingJack(null);
                            if (!(synth === 'wavetable' && synthesis.synth === 'wavegrid')) dispatch(setSynth(synth));
                            if (synth === 'sampler' || synth === 'wavetable') setTab('sound');
                        }}>{synthLabels[synth]}</button>)}</div>
                    <div className="runtime-status">
                        {audioReady ? <><i className="on" />音频已启动</> : <button type="button" onClick={() => { void arm(); }}>启用音频</button>}
                        <span>{program.qubits.length} QUBITS</span>
                    </div>
                </div>
                <div className={`wb-content wb-content--${tab}`} ref={workbenchContent}>
                    <div className="qubit-toolbar">
                        <div className="qubit-strip" ref={qubitStrip}>
                            {program.qubits.map((qubit, i) => <button key={qubit.id} aria-label={`快速选择量子比特 q${i}`} aria-pressed={active.id === qubit.id} onClick={() => {
                                setSelected(qubit.id);
                                blochGrid.current?.children[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                            }}>
                                q{i}<span title="该量子比特测得 |1⟩ 的概率">P(1) {probabilityText(controls.marginalProbabilities[i])}</span>
                            </button>)}
                        </div>
                        <div className="qubit-actions" role="group" aria-label="量子比特管理">
                            <button type="button" title="添加量子比特" aria-label="添加量子比特"
                                disabled={program.qubits.length >= 6} onClick={() => dispatch(addQubit())}><FontAwesomeIcon icon={faPlus} /></button>
                            <button type="button" title={program.qubits.length === 1 ? '至少保留一个量子比特' : `删除量子比特 q${index}`}
                                aria-label="删除量子比特" disabled={program.qubits.length === 1} onClick={() => {
                                    if (program.gates.some(gate => operationWires(gate).includes(active.id)) &&
                                        !window.confirm(`删除 q${index} 及其关联门，是否继续？`)) return;
                                    const nearby = program.qubits[index - 1] || program.qubits[index + 1];
                                    if (!nearby) return;
                                    dispatch(removeQubit(active.id));
                                    setSelected(nearby.id);
                                }}><FontAwesomeIcon icon={faTrash} /> 删除 q{index}</button>
                        </div>
                    </div>
                    {tab === 'qubits' && <div className="qubits-view" ref={patchBoard}>
                        <div className="performance-side" ref={performanceSide}>
                            <section className="performance-patch" aria-label="演奏接线" data-connecting={connecting}>
                                <div className="performance-patch-tools">
                                    <header><h2>参数映射</h2><div className="performance-patch-actions">
                                        <button type="button" className="patch-disconnect" data-patch-disconnect
                                            data-drop-active={hovered?.kind === 'patch-disconnect' || undefined}
                                            aria-label="断开线缆" title="将线缆拖到这里断开"
                                            aria-disabled={!canDisconnect} tabIndex={canDisconnect ? 0 : -1}
                                            onClick={() => { if (selectedSource?.from) disconnectCable(selectedSource); }}>断开</button>
                                        <button type="button" aria-pressed={showFullControls} title="显示全部声音参数和量子球输出端子"
                                            onClick={() => {
                                                setShowFullControls(!showFullControls);
                                                if (showFullControls && !selectedSource?.from) { setPatchSource(null); setPendingJack(null); }
                                            }}>完整控制</button>
                                        <button type="button" aria-pressed={onlyCurrentCables} title="只显示当前球的线缆"
                                            onClick={() => setOnlyCurrentCables(!onlyCurrentCables)}>只看当前球</button>
                                        {showFullControls && patchBatchControls(onlyCurrentCables)}
                                    </div></header>
                                </div>
                                {patchRows(true, false, true)}
                            </section>
                            <section className="preparation">
                                <header><h2>量子比特 · q{index}</h2></header>
                                <div className="output-angle-label">{vector.radius < directionThreshold ? '输出旋转 · 空环参考' : '输出角度'}</div>
                                {(['theta', 'phi'] as const).map((axis, i) => <label className={`angle angle-${i}`} key={axis}>
                                    <span title={axis === 'theta' ? '极角，从 |0⟩ 指向 |1⟩' : '方位角，绕 Z 轴'}>{['θ', 'φ'][i]}</span>
                                    <input aria-label={`q${index} ${axis}`} type="range" min={axis === 'theta' ? 0 : -180} max="180" step="1"
                                        disabled={measuring} value={stateAngles[axis] * 180 / Math.PI}
                                        onChange={event => dispatch(setOutputAngle(active.id, axis, Number(event.target.value) * Math.PI / 180))} />
                                    <output>{(stateAngles[axis] * 180 / Math.PI).toFixed(0)}°</output>
                                </label>)}
                                <label className="angle angle-2"><span title="U3 相位。Shift 横拖球体调相位，Alt 拖动细调方向">λ</span>
                                    <input aria-label={`q${index} lambda`} type="range" min="0" max="180" step="1" disabled={measuring}
                                        value={phaseDegrees} onChange={event =>
                                            dispatch(setQubitAngle({ id: active.id, axis: 'lambda', value: Number(event.target.value) * Math.PI / 180 }))} />
                                    <output>{phaseDegrees.toFixed(0)}°</output>
                                </label>
                                <aside className="state-readout" aria-label="Z 基测量概率">
                                    <h2>{measuring ? `${measurementPhase}目标联合概率` : '联合概率'}</h2>
                                    <div className="probability-list">
                                        {output.probabilities.map((probability, i) => probability > probabilityEpsilon && <div key={i}>
                                            <code>|{i.toString(2).padStart(program.qubits.length, '0')}⟩</code><meter min="0" max="1" value={probability} /><span>{probabilityText(probability, true)}</span>
                                        </div>)}
                                    </div>
                                    <span className="basis-order">Z 基 · {program.qubits.length > 1 ? `q${program.qubits.length - 1} … q0` : 'q0'}</span>
                                </aside>
                                <details className="preparation-details"><summary>电路初始态</summary>
                                    {(['theta', 'phi'] as const).map((axis, i) => <label className={`angle angle-${i}`} key={axis}>
                                        <span>{['θ', 'φ'][i]}</span><input aria-label={`q${index} 初始 ${axis}`} type="range" min={axis === 'theta' ? 0 : -180} max="180" step="1"
                                            disabled={measuring} value={active[axis] * 180 / Math.PI}
                                            onChange={event => dispatch(setQubitAngle({ id: active.id, axis, value: Number(event.target.value) * Math.PI / 180 }))} />
                                        <output>{(active[axis] * 180 / Math.PI).toFixed(0)}°</output>
                                    </label>)}
                                </details>
                            </section>
                        </div>
                        <section className="state-view" aria-label="量子比特状态">
                            <header><h2>布洛赫球</h2><div className="state-tools"><span>{measuring ? `${measurementPhase}中` : quantum.measurement ? '测量态' : '电路输出'}</span></div></header>
                            <div className="bloch-grid" ref={blochGrid}>
                                {program.qubits.map((qubit, qubitIndex) => {
                                    const qubitVector = displayVectors[qubitIndex];
                                    const selectedQubit = active.id === qubit.id;
                                    const gestures = routes.filter(route =>
                                        route.qubit === qubit.id && directionArrows[route.component] && params.some(param => param.id === route.param));
                                    return <article className={`bloch-overview-item ${selectedQubit ? 'selected' : ''}`} key={qubit.id}
                                        style={{ '--cable-color': cableColors[qubitIndex] } as React.CSSProperties}>
                                        <header>
                                            <button className="bloch-qubit-select" aria-label={`选择量子比特 q${qubitIndex}`} aria-pressed={selectedQubit}
                                                onClick={() => setSelected(qubit.id)}>q{qubitIndex}</button>
                                            <button aria-label={`复位旋转 q${qubitIndex}`} title={`复位旋转 q${qubitIndex}`} disabled={measuring}
                                                onClick={() => dispatch(setQubitRotation({ id: qubit.id, rotation: quantum.measurement
                                                    ? quantum.measuredRotations[qubit.id] || identityRotation : identityRotation }))}>
                                                <FontAwesomeIcon icon={faRotateLeft} />
                                            </button>
                                        </header>
                                        {patchPorts(qubit.id, qubitIndex, true)}
                                        <BlochView vector={qubitVector} rotation={displayRotations[qubitIndex]} disabled={measuring} label={`q${qubitIndex}`}
                                            onPhase={(delta: number) => changePhase(qubit.id, delta)} onRotate={(delta: Rotation) => dispatch(rotateQubit({ id: qubit.id, delta }))} />
                                        {gestures.length > 0 && <div className="sphere-gestures">
                                            {gestures.map(route => <span key={route.param}>
                                                <b>{directionArrows[route.component]}</b> {route.param === 'bend' ? '音高' :
                                                    params.find(param => param.id === route.param)?.type}
                                            </span>)}
                                        </div>}
                                        {(!performing || showFullControls) && <div className="vector-values">{(['x', 'y', 'z', 'radius'] as const).map(axis =>
                                            <span key={axis}><b>{axis === 'radius' ? 'r' : axis}</b>{qubitVector[axis].toFixed(3)}</span>)}</div>}
                                    </article>;
                                })}
                            </div>
                        </section>
                        {!onStage && <PatchCables board={patchBoard} routes={routes}
                            layoutKey={`${synthesis.synth}:${program.qubits.length}:${showFullControls}:${performing}`}
                            onlyQubit={onlyCurrentCables ? active.id : undefined} selected={visibleCable?.from}
                            lifted={preview?.item.kind === 'patch' ? preview.item.source.from : undefined}
                            onSelect={focusCable} onGrab={(event, route, origin) =>
                                drag.start(event, { kind: 'patch', source: { qubit: route.qubit, component: route.component, from: route.param } }, origin)} />}
                    </div>}
                    {tab === 'circuit' && circuitPanel()}
                    {tab === 'patch' && <section className="patch-view">
                        <header><h2>声音参数映射</h2><div className="performance-patch-actions">
                            {patchBatchControls(onlyActiveRoutes)}
                            <button type="button" aria-pressed={onlyActiveRoutes}
                                onClick={() => setOnlyActiveRoutes(!onlyActiveRoutes)}>仅当前球</button>
                        </div></header>
                        <p className="editor-hint">将球的输出拖到声音参数。也可以先点输出，再点参数旁的端子。</p>
                        <div className="patch-layout" data-connecting={connecting}>
                            <aside className="patch-spheres" aria-label="布洛赫球输出">
                                {program.qubits.map((qubit, i) => <article className="patch-sphere" key={qubit.id}
                                    data-selected={qubit.id === active.id}>
                                    <h3>q{i}</h3>
                                    <BlochView vector={displayVectors[i]} rotation={displayRotations[i]} disabled={measuring} label={`q${i}`}
                                        onPhase={(delta: number) => changePhase(qubit.id, delta)} onRotate={(delta: Rotation) => dispatch(rotateQubit({ id: qubit.id, delta }))} />
                                    {patchPorts(qubit.id, i)}
                                </article>)}
                            </aside>
                            {patchRows(false, onlyActiveRoutes, true)}
                        </div>
                    </section>}
                    {tab === 'sound' && soundPanel()}
                    {tab === 'midi' && <MidiMappingPanel learning={midiLearning} />}
                </div>
                <section className={`performance${keyboardOpen ? '' : ' performance--collapsed'}`} aria-label="演奏控制">
                    <div className="performance-toolbar">
                        <div id="keyboard-controls" className="keyboard-controls" hidden={!keyboardOpen}>
                            <div className="midi-select"><label>MIDI<select aria-label="MIDI 输入" value={midi.activeInputID} onChange={event => dispatch(setActiveInput(event.target.value))}>
                                <option value="">{midi.isEnabled ? '无设备' : midi.error === 'denied' ? '未授权' : midi.error === 'unsupported' ? '不支持' : '未连接'}</option>
                                {midi.inputs.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                                <button className="midi-retry" type="button" aria-label="重新连接 MIDI" title={midi.error === 'unsupported' ? '浏览器不支持 Web MIDI' : '重新连接 MIDI'}
                                    disabled={midi.error === 'unsupported'} onClick={() => void dispatch(enableMidi())}><FontAwesomeIcon icon={faPlug} /></button></div>
                            {performing && <button type="button" aria-expanded={quickMidiOpen} aria-controls="performance-midi" onClick={() => {
                                if (quickMidiOpen) cancelMidiLearning();
                                setQuickMidiOpen(!quickMidiOpen);
                            }}>MIDI 学习</button>}
                            <div className="octave"><button aria-label="降低八度" title="降低八度" disabled={baseNote <= 12} onClick={() => { panic(); setBaseNote(baseNote - 12); }}><FontAwesomeIcon icon={faMinus} /></button><span>C{baseNote / 12 - 1}</span><button aria-label="升高八度" title="升高八度" disabled={baseNote >= 96} onClick={() => { panic(); setBaseNote(baseNote + 12); }}><FontAwesomeIcon icon={faPlus} /></button></div>
                            <button className="drone-button" aria-pressed={drone} onClick={() => setDrone(!drone)}><FontAwesomeIcon icon={faInfinity} /> 持续音</button>
                            <label className="master-volume">音量{paramSlider(synthesis.params.globalParams[0], 0)}</label>
                        </div>
                        {!keyboardOpen && measureActions}
                        <div className="performance-actions">
                            <button className="panic" aria-label="全部停音" title="全部停音" onClick={panic}><FontAwesomeIcon icon={faStop} /> <span>停音</span></button>
                            <button type="button" className="keyboard-fold" aria-expanded={keyboardOpen}
                                aria-controls="keyboard-controls performance-keyboard" aria-label={keyboardOpen ? '收起键盘' : '展开键盘'}
                                onClick={toggleKeyboard}>
                                <FontAwesomeIcon icon={keyboardOpen ? faChevronDown : faChevronUp} />{keyboardOpen ? ' 收起' : ' 展开键盘'}
                            </button>
                        </div>
                    </div>
                    {performing && <section id="performance-midi" className="performance-midi" aria-label="演奏 MIDI 学习" hidden={!quickMidiOpen || !keyboardOpen}>
                        {quickMidiOpen && <MidiMappingPanel learning={midiLearning} qubitId={active.id} />}
                    </section>}
                    <div id="performance-keyboard" className="performance-bottom" hidden={!keyboardOpen}>
                        <div className="performance-instrument">
                        <div className="keyboard-scroll"><div className="piano" aria-label="屏幕键盘">
                            {Array.from({ length: 25 }, (_, offset) => {
                                const note = baseNote + offset;
                                const black = [1, 3, 6, 8, 10].includes(note % 12);
                                const position = whiteIndex;
                                if (!black) whiteIndex++;
                                return <button key={note} className={`piano-key ${black ? 'black' : 'white'} ${input.heldNotes.includes(note) ? 'held' : ''}`}
                                    style={black ? { left: `calc(${position * 100 / 15}% - 2.1%)` } : undefined}
                                    data-midi-note={note}
                                    aria-label={`${noteNames[note % 12]}${Math.floor(note / 12) - 1}`} aria-pressed={input.heldNotes.includes(note)}
                                    onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); pointerNotes.current.set(event.pointerId, note); input.press(`pointer:${event.pointerId}`, note, 0.85); }}
                                    onPointerMove={event => {
                                        if (!pointerNotes.current.has(event.pointerId)) return;
                                        const key = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-midi-note]');
                                        const next = key ? Number(key.getAttribute('data-midi-note')) : -1;
                                        if (pointerNotes.current.get(event.pointerId) === next) return;
                                        pointerNotes.current.set(event.pointerId, next);
                                        if (next >= 0) input.press(`pointer:${event.pointerId}`, next, 0.85);
                                        else input.release(`pointer:${event.pointerId}`);
                                    }}
                                    onPointerUp={event => { pointerNotes.current.delete(event.pointerId); input.release(`pointer:${event.pointerId}`); }}
                                    onPointerCancel={event => { pointerNotes.current.delete(event.pointerId); input.release(`pointer:${event.pointerId}`); }}
                                    onLostPointerCapture={event => { pointerNotes.current.delete(event.pointerId); input.release(`pointer:${event.pointerId}`); }}
                                    onKeyDown={event => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); input.press(`button:${note}`, note, 0.85); } }}
                                    onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') input.release(`button:${note}`); }}
                                    onBlur={() => input.release(`button:${note}`)}>
                                    {!black && offset % 12 === 0 && <small>C{Math.floor(note / 12) - 1}</small>}<span>{keyLabels[offset]}</span>
                                </button>;
                            })}
                        </div></div>
                        {tab !== 'sound' && <div className="performance-envelopes">
                            {envelope('envParams', '振幅包络')}
                            {synthesis.synth === 'fm' && envelope('modEnvParams', '调制包络')}
                        </div>}
                        </div>
                        <div className="measure-controls" aria-busy={measuring}>
                            <header><h2>测量</h2><output aria-label="测量结果">{quantum.outcome ? `|${[...quantum.outcome].reverse().join('')}⟩` : '—'}</output></header>
                            <label className="measure-duration">过渡<input aria-label="测量过渡秒数" type="number" min="0.01" max="30" step="0.1" disabled={measuring} value={synthesis.measureTime}
                                onChange={event => { const value = Number(event.target.value); if (value >= 0.01 && value <= 30) dispatch(setMeasureTime(value)); }} />s</label>
                            <label className="reset-measure"><input type="checkbox" aria-label="测后归零" checked={synthesis.resetAfterMeasure} disabled={measuring}
                                onChange={event => dispatch(setResetAfterMeasure(event.target.checked))} />测后归零 |0⟩</label>
                            {keyboardOpen && measureActions}
                            <progress aria-label="测量进度" max="1" value={quantum.transition?.progress || 0} />
                        </div>
                    </div>
                </section>
                <footer className="wb-footer"><span role="status">{status || (snapshot === saved ? '已保存' : '未保存')}</span><a href="/credits.html" target="_blank" rel="noreferrer">来源与声音 · ICCMR / Actias</a><span>{input.heldNotes.length} NOTES · {synthesis.synth.toUpperCase()}</span></footer>
            </main>
        </div>
    </div>;
}
