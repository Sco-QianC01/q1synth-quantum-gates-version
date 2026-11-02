import type { Coordinates, Param } from './synthesisSlice';
import { blendBetweenValues, mapToRange, roundToNearestX } from '../functions/utils';

function calculateParamValue(param: Param, angle: number) {
    const interpolated = blendBetweenValues(angle, param.values, [0, 180]);
    const scaled = mapToRange(interpolated, 0, 1, param.min, param.max);
    const rounded = param.step ? roundToNearestX(scaled, param.step) : Math.round(scaled * 100) / 100;
    const value = param.type === '音符' ? [0, 2, 3, 5, 7, 9, 10, 12][Math.floor(rounded)] + 36 : rounded;
    return { id: param.id, value };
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
    return flattened.reduce((result, {id, value}) => ({ ...result, [id]: value }), {});
}
