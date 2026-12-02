import { useEffect } from 'react';
import { useLocation } from "react-router-dom";
import { Controller } from './features/controller/Controller';
import { SidePanel } from './features/sidePanel/SidePanel';
import { Loading } from './features/loading/Loading';
import { connectMidi } from './midi/midiSlice';
import { 
    toggleIsFullScreen, 
    getIsFullScreen, 
    setData,
    getMode,
    setMode,
} from './data/dataSlice';
import { randomise, getQubit, updateSamples } from './synthesis/synthesisSlice';
import { setUseQasm, setQasmStatus, getIsMeasuring } from './qasm/qasmSlice';
import { useAppDispatch, useAppSelector } from './app/hooks';
import './App.css';
import { connectSocQasm } from './qasm/socket'
import { connectOsc, sendXyz } from './osc/socket'
import React from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faShuffle, faExpand, faCompress } from '@fortawesome/free-solid-svg-icons';
const Workbench = React.lazy(() => import('./features/workbench/Workbench'));

declare global {
    interface Window {
        qusynth:any;
    }
}

function App() {
    const mode = useAppSelector(getMode)
    const isFullScreen = useAppSelector(getIsFullScreen)
    const isMeasuring = useAppSelector(getIsMeasuring)
    const dispatch = useAppDispatch()
    const { x, y, z } = useAppSelector(getQubit)

    const search = useLocation().search;
    const useQasm = new URLSearchParams(search).get('qasm');
    const ensembleMode = new URLSearchParams(search).get('ensemble');
    const appId = new URLSearchParams(search).get('id') || '0';
    
    useEffect(() => connectMidi(dispatch), [dispatch])

    // dispatch state string if exists | connect to python server if exists | send xyz if in ensemble mode
    useEffect(() => {
        let active = true

        window.qusynth && dispatch(setData(window.qusynth));

        const handleQasmConnection = (id?: string) => {
            alert(`Connected to QASM server ${id ? id : ''}`)
            dispatch(setQasmStatus(true))
        }
        
        const legacy = mode !== 'quantum';
        dispatch(setUseQasm(legacy && Boolean(useQasm)));
        const disconnectQasm = legacy && useQasm ? connectSocQasm(handleQasmConnection, dispatch) : undefined;
        
        const disconnectOsc = legacy && ensembleMode ? connectOsc() : undefined;

        fetch(origin + '/samples/samples.json')
            .then(res => {
                if (res.ok === false) throw new Error(`HTTP ${res.status}`)
                return res.json()
            })
            .then(data => {
                if (!Array.isArray(data)) throw new Error('Invalid sample manifest')
                if (active) dispatch(updateSamples(data.filter(url => typeof url === 'string')
                    .map(url => new URL(url.replace(/\\/g, '/'), origin).href)))
            })
            .catch(error => {
                if (active) console.warn('Sample manifest unavailable:', error)
            })
        return () => {
            active = false
            disconnectQasm && disconnectQasm()
            disconnectOsc && disconnectOsc()
        }
    }, [dispatch, ensembleMode, useQasm, mode])

    // fullscreen handling
    useEffect(() => {
        const handleFullScreen = (e: KeyboardEvent) : void => {
            (mode === 'simple' || mode === 'advanced')
                && e.key === 'f' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey
                && !(e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')
                && dispatch(toggleIsFullScreen())
        };

        window.addEventListener('keydown', handleFullScreen)

        return () => {
            window.removeEventListener('keydown', handleFullScreen)
        }
    }, [dispatch, mode]);

    useEffect(() => {
        if (mode !== 'quantum') sendXyz(x,y,z,appId)
    }, [x, y, z, appId, mode])

    if (mode === 'quantum') return <div className="App App--quantum">
        <React.Suspense fallback={<div className="workbench-loading">量子合成器</div>}><Workbench /></React.Suspense>
    </div>;
    return (
        <div className={`App App--classic ${isFullScreen ? 'App--focus' : ''}`}>
            {!isFullScreen && <header className="classic-header">
                <div className="classic-brand"><h1>量子合成器</h1><span>Q1Synth · 单量子版</span></div>
                <div className="classic-toolbar">
                    <button className="classic-back" onClick={() => dispatch(setMode('quantum'))}><FontAwesomeIcon icon={faArrowLeft} /> 多量子工作台</button>
                    <div className="classic-modes" aria-label="单量子模式">
                        <button aria-pressed={mode === 'simple'} onClick={() => dispatch(setMode('simple'))}>简单模式</button>
                        <button aria-pressed={mode === 'advanced'} onClick={() => dispatch(setMode('advanced'))}>高级模式</button>
                    </div>
                    <button className="classic-randomise" onClick={() => dispatch(randomise())}><FontAwesomeIcon icon={faShuffle} /><span>随机设置</span></button>
                    <button title="专注视图" aria-label="专注视图" onClick={() => dispatch(toggleIsFullScreen())}><FontAwesomeIcon icon={faExpand} /></button>
                </div>
            </header>}
            {isFullScreen && <button className="classic-exit-focus" title="退出专注视图" aria-label="退出专注视图" onClick={() => dispatch(toggleIsFullScreen())}><FontAwesomeIcon icon={faCompress} /></button>}
            <div className="classic-layout">
                <main className="main"><Controller /></main>
                {!isFullScreen && <SidePanel />}
            </div>
            { isMeasuring && <Loading /> }
        </div>
    );
}

export default App;
