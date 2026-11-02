import type { Coordinates, GateOperation } from './synthesisSlice';

// Legacy control-coordinate approximation; replace with the circuit engine in phase two.
export function applyLegacyGates(qubit: Coordinates, gates: GateOperation[]): Coordinates {
    const result = { ...qubit };
    gates.forEach(({gate, value}) => {
        switch (gate) {
            case 'X': result.x = 1 - result.x; break;
            case 'Y': result.x = 1 - result.x; result.y = (1 + result.y) % 2; break;
            case 'Z': result.y = (1 + result.y) % 2; break;
            case 'Rx': result.x = (result.x + value) % 1; break;
            case 'Ry': result.x = (result.x + value) % 1; result.y = (result.y + value) % 2; break;
            case 'Rz': result.y = (result.y + value) % 2; break;
            case 'H': result.x = 0.5; result.y = (1 + result.y) % 2; break;
            case 'T': result.y = (0.25 + result.y) % 2; break;
            case 'S': result.y = (0.5 + result.y) % 2; break;
        }
    });
    return result;
}
