import type { Coordinates, Param } from './synthesisSlice';
import { blendBetweenValues, mapToRange, roundToNearestX } from '../functions/utils';

function calculateParamValue(param: Param, angle: number) {
    const interpolated = blendBetweenValues(angle, param.values, [0, 180]);
    return { id: param.id, value: scaleParamValue(param, interpolated) };
}

export function scaleParamValue(param: Param, normalized: number): number {
    const scaled = mapToRange(Math.max(0, Math.min(1, normalized)), 0, 1, param.min, param.max);
    const rounded = param.step ? roundToNearestX(scaled, param.step) : Math.round(scaled * 100) / 100;
    return param.id === 'n' ? [0, 2, 3, 5, 7, 9, 10, 12][Math.floor(rounded)] + 36 : rounded;
}

export function formatSynthParams(params: {[key: string]: Param[]}, qubit: Coordinates) {
    const x = mapToRange(qubit.x, -1, 1, 0, 360);
    const y = mapToRange(qubit.y, -1, 1, 0, 360);
    const z = mapToRange(qubit.z, -1, 1, 0, 360);
    const flattened = [
        ...params.xParams.map(param => calculateParamValue(param, x)),
        ...params.yParams.map(param => calculateParamValue(param, y)),
        ...params.zParams.map(param => calculateParamValue(param, z)),
        ...params.envParams.map(param => ({ id: param.id, value: param.values[0] })),
        ...params.modEnvParams.map(param => ({ id: param.id, value: param.values[0] })),
    ];
    const values = flattened.reduce<Record<string, number>>((result, {id, value}) => ({ ...result, [id]: value }), {});
    if ('bend' in values) values.n += values.bend;
    return values;
}
