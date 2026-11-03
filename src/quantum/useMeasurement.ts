import { useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector } from '../app/hooks';
import { advanceMeasurement, cancelMeasurement, finishMeasurement } from './quantumSlice';

export function useMeasurement() {
    const dispatch = useAppDispatch();
    const transition = useAppSelector(state => state.quantum.transition);
    const latest = useRef(transition);
    latest.current = transition;
    const id = transition?.id;
    useEffect(() => {
        const active = latest.current;
        if (!active) return;
        let frame = 0;
        const start = performance.now() + active.delay * 1000;
        const tick = (now: number) => {
            if (latest.current?.id !== active.id) return;
            const progress = Math.max(0, Math.min(1, (now - start) / (active.seconds * 1000)));
            dispatch(advanceMeasurement({ id: active.id, progress }));
            if (progress < 1) frame = requestAnimationFrame(tick);
            else dispatch(finishMeasurement(active.id));
        };
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            dispatch(cancelMeasurement(active.id));
        };
    }, [id, dispatch]);
}
