jest.mock('tone', () => ({
    Gain: class {
        constructor(value) { this.gain = { value, linearRampTo: jest.fn() } }
        connect = jest.fn(() => this)
        fan = jest.fn()
        dispose = jest.fn()
    },
}))

import { Gain } from 'tone'
import { makeInsert } from './sharedEffects'

test('turning an insert off restores a unity dry path and exactly zero processed signal', () => {
    const effect = new Gain(1)
    const destination = new Gain(1)
    const insert = makeInsert(effect, destination)
    const [dry, processor] = insert.input.fan.mock.calls[0]
    const wet = effect.connect.mock.calls[0][0]
    expect(processor).toBe(effect)
    expect(dry.connect).toHaveBeenCalledWith(destination)
    expect(wet.connect).toHaveBeenCalledWith(destination)
    expect([dry.gain.value, wet.gain.value]).toEqual([1, 0])
    insert.wet.rampTo(1, 0.1, 2)
    expect(dry.gain.linearRampTo).toHaveBeenLastCalledWith(0, 0.1, 2)
    expect(wet.gain.linearRampTo).toHaveBeenLastCalledWith(1, 0.1, 2)
    insert.wet.rampTo(0, 0.2, 3)
    expect(dry.gain.linearRampTo).toHaveBeenLastCalledWith(1, 0.2, 3)
    expect(wet.gain.linearRampTo).toHaveBeenLastCalledWith(0, 0.2, 3)
})
