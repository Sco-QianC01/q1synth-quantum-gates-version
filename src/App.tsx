import React, { useEffect } from 'react';
import { useAppDispatch } from './app/hooks';
import { connectMidi } from './midi/midiSlice';
import { updateSamples } from './synthesis/synthesisSlice';
import './App.css';

const Workbench = React.lazy(() => import('./features/workbench/Workbench'));

function App() {
    const dispatch = useAppDispatch();

    useEffect(() => connectMidi(dispatch), [dispatch]);

    useEffect(() => {
        let active = true;
        fetch(origin + '/samples/samples.json')
            .then(response => {
                if (response.ok === false) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(data => {
                if (!Array.isArray(data)) throw new Error('Invalid sample manifest');
                if (active) dispatch(updateSamples(data.filter(url => typeof url === 'string')
                    .map(url => new URL(url.replace(/\\/g, '/'), origin).href)));
            })
            .catch(error => {
                if (active) console.warn('Sample manifest unavailable:', error);
            });
        return () => { active = false; };
    }, [dispatch]);

    return <div className="App App--quantum">
        <React.Suspense fallback={<div className="workbench-loading">量子合成器</div>}>
            <Workbench />
        </React.Suspense>
    </div>;
}

export default App;
