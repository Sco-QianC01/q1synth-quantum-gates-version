import { useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector } from '../app/hooks';
import { advanceMeasurement, cancelMeasurement, finishMeasurement } from './quantumSlice';

export function useMeasurement(onComplete: () => void) {
    const dispatch = useAppDispatch();
    const transition = useAppSelector(state => state.quantum.transition);
    const latest = useRef({ transition, onComplete });
    latest.current = { transition, onComplete };
    const id = transition?.id;
    useEffect(() => {
        const active = latest.current.transition;
        if (!active) return;
        let frame = 0;
        const start = performance.now() + active.delay * 1000;
        const tick = (now: number) => {
            if (latest.current.transition?.id !== active.id) return;
            const progress = Math.max(0, Math.min(1, (now - start) / (active.seconds * 1000)));
            dispatch(advanceMeasurement({ id: active.id, progress }));
            if (progress < 1) frame = requestAnimationFrame(tick);
            else {
                if (active.phase === 'resetting' || !active.reset) latest.current.onComplete();
                dispatch(finishMeasurement(active.id));
            }
        };
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            dispatch(cancelMeasurement(active.id));
        };
    }, [id, dispatch]);
}
