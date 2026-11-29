import type { BlochVector, Rotation } from './model';

export const identityRotation: Rotation = [0, 0, 0, 1];
export const blochCameraPosition = [2.2, 1.2, 3.8] as const;

const [cameraX, cameraY, cameraZ] = blochCameraPosition;
const cameraLength = Math.hypot(...blochCameraPosition);
const horizontalLength = Math.hypot(cameraX, cameraZ);

export function projectedBallMotion([x, y, z, w]: Rotation) {
    // World-space quaternion expressed in the same right/up/forward basis as the sphere camera.
    const right = (cameraZ * x + cameraX * y) / horizontalLength;
    const forward = (cameraX * x - cameraZ * y + cameraY * z) / cameraLength;
    const up = (horizontalLength * z - cameraY * (cameraX * x - cameraZ * y) / horizontalLength) / cameraLength;
    return {
        horizontal: Math.max(-1, Math.min(1, 2 * (right * forward + up * w))),
        vertical: Math.max(-1, Math.min(1, 2 * (up * forward - right * w))),
    };
}

export function normalizeRotation(value: unknown): Rotation | undefined {
    if (!Array.isArray(value) || value.length !== 4 || !Array.from(value).every(Number.isFinite)) return;
    const length = Math.hypot(...value);
    if (length < 0.000000001) return;
    return value.map(component => component / length) as Rotation;
}

export function multiplyRotations(a: Rotation, b: Rotation): Rotation {
    const [x, y, z, w] = a;
    const [bx, by, bz, bw] = b;
    return normalizeRotation([
        w * bx + x * bw + y * bz - z * by,
        w * by - x * bz + y * bw + z * bx,
        w * bz + x * by - y * bx + z * bw,
        w * bw - x * bx - y * by - z * bz,
    ])!;
}

export function relativeRotation(rotation: Rotation, origin: Rotation): Rotation {
    return multiplyRotations(rotation, [-origin[0], -origin[1], -origin[2], origin[3]]);
}

export function rotationBetween(from: BlochVector, to: BlochVector): Rotation {
    if (from.radius < 0.00000001 || to.radius < 0.00000001) return identityRotation;
    const a = [from.x, from.y, from.z].map(value => value / from.radius);
    const b = [to.x, to.y, to.z].map(value => value / to.radius);
    const dot = Math.max(-1, Math.min(1, a.reduce((sum, value, i) => sum + value * b[i], 0)));
    if (dot < -0.99999999) {
        return normalizeRotation(Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1], 0] : [-a[1], a[0], 0, 0])!;
    }
    return normalizeRotation([
        a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + dot,
    ])!;
}

export function interpolateRotation(from: Rotation, to: Rotation, progress: number): Rotation {
    if (progress <= 0) return from;
    if (progress >= 1) return to;
    let dot = from.reduce((sum, value, i) => sum + value * to[i], 0);
    const target = dot < 0 ? to.map(value => -value) : to;
    dot = Math.min(Math.abs(dot), 1);
    const angle = Math.acos(dot);
    const blend = dot > 0.9999
        ? from.map((value, i) => value + (target[i] - value) * progress)
        : from.map((value, i) => (value * Math.sin((1 - progress) * angle) +
            target[i] * Math.sin(progress * angle)) / Math.sin(angle));
    return normalizeRotation(blend)!;
}

export function rotationToU3([x, y, z, w]: Rotation) {
    // U = w I - i(x X + y Y + z Z), up to an irrelevant global phase.
    const phase = Math.atan2(-z, w);
    return {
        theta: 2 * Math.atan2(Math.hypot(x, y), Math.hypot(w, z)),
        phi: Math.atan2(-x, y) - phase,
        lambda: Math.atan2(x, y) - phase,
    };
}

export function interpolateBloch(from: BlochVector, to: BlochVector, progress: number): BlochVector {
    if (progress <= 0) return { ...from };
    if (progress >= 1) return { ...to };
    const radius = from.radius + (to.radius - from.radius) * progress;
    const a = from.radius > 0.00000001 ? [from.x, from.y, from.z].map(v => v / from.radius) : null;
    const b = to.radius > 0.00000001 ? [to.x, to.y, to.z].map(v => v / to.radius) : null;
    if (!a && !b) return { x: 0, y: 0, z: 0, radius: 0 };
    if (!a || !b) {
        const direction = (a || b)!;
        return { x: direction[0] * radius, y: direction[1] * radius, z: direction[2] * radius, radius };
    }
    const dot = Math.max(-1, Math.min(1, a.reduce((sum, value, i) => sum + value * b[i], 0)));
    let direction: number[];
    if (dot < -0.999999) {
        const perpendicular = Math.abs(a[0]) < 0.9 ? [0, a[2], -a[1]] : [-a[2], 0, a[0]];
        const length = Math.hypot(...perpendicular);
        direction = a.map((value, i) => value * Math.cos(Math.PI * progress) +
            perpendicular[i] / length * Math.sin(Math.PI * progress));
    } else if (dot > 0.999999) {
        direction = a;
    } else {
        const angle = Math.acos(dot);
        direction = a.map((value, i) => (value * Math.sin((1 - progress) * angle) +
            b[i] * Math.sin(progress * angle)) / Math.sin(angle));
    }
    return { x: direction[0] * radius, y: direction[1] * radius, z: direction[2] * radius, radius };
}
