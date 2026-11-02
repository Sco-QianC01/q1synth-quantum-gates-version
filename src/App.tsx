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
                && e.key === 'f' 
                && (e.target as HTMLElement).nodeName.toLowerCase() !== 'input'
                && dispatch(toggleIsFullScreen())
        };
        const handleResize = () => window.innerWidth < 600 && mode === 'advanced' && dispatch(setMode('simple'))

        window.addEventListener('keydown', handleFullScreen)
        window.addEventListener('resize', handleResize)

        return () => {
            window.removeEventListener('keydown', handleFullScreen)
            window.removeEventListener('resize', handleResize)
        }
    }, [dispatch, mode]);

    useEffect(() => {
        if (mode !== 'quantum') sendXyz(x,y,z,appId)
    }, [x, y, z, appId, mode])

    if (mode === 'quantum') return <div className="App App--quantum">
        <React.Suspense fallback={<div className="workbench-loading">量子合成器</div>}><Workbench /></React.Suspense>
    </div>;
    return (
        <div className="App">
            <div className="main">
                {!isFullScreen &&
                    <div className="info">
                        <h1>量子合成器</h1>
                        <div className="modes">
                            <button className="btn-mode" onClick={() => dispatch(setMode('quantum'))}>多量子工作台</button> |{' '}
                            <button 
                                className={`btn-mode ${mode === 'simple' && 'btn-mode--active'}`}
                                onClick={() => dispatch(setMode('simple'))}
                            >简单模式</button> | <button
                                className={`btn-mode ${mode === 'advanced' && 'btn-mode--active'}`}
                                onClick={() => dispatch(setMode('advanced'))}
                            >高级模式</button> | <button
                            className={`btn-mode`}
                            onClick={() => dispatch(randomise())}
                            >随机设置</button>
                        </div>
                    </div>
                }
                <Controller />
            </div>
            {!isFullScreen && <SidePanel /> }
            { isMeasuring && <Loading /> }
        </div>
    );
}

export default App;
