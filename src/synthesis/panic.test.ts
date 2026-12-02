jest.mock('tone', () => ({
    immediate: () => 0,
    ToneAudioBuffer: jest.fn(() => ({ loaded: true })),
}));
jest.mock('./global', () => ({
    delay: { input: {}, setColour: jest.fn(), feedback: { rampTo: jest.fn() }, wet: { rampTo: jest.fn() }, delayTime: { rampTo: jest.fn() } },
    chorus: { wet: { rampTo: jest.fn() }, effect: { depth: 0.5 } },
    distortion: { wet: { rampTo: jest.fn() } },
    reverb: { wet: { rampTo: jest.fn() }, size: { rampTo: jest.fn() } }, resetEffects: jest.fn(),
}));
jest.mock('./utils', () => ({
    formatMutationParams: (params: unknown) => params,
    getSynthByType: jest.fn(() => ({
        connect: jest.fn(), on: jest.fn(), off: jest.fn(), kill: jest.fn(),
        mutate: jest.fn(), setParams: jest.fn(),
    })),
}));
import sound from './sound';
import { getSynthByType } from './utils';
import { resetEffects } from './global';

test('panic cuts released and held voices, resets tails, and permits the next note', () => {
    (getSynthByType as jest.Mock).mockImplementation(() => ({
        connect: jest.fn(), on: jest.fn(), off: jest.fn(), kill: jest.fn(),
        mutate: jest.fn(), setParams: jest.fn(),
    }));
    sound.mutate({ n: 36, amp: 1, delay: 1, reverb: 1 });
    sound.noteOn('one', 60, 1);
    const first = (getSynthByType as jest.Mock).mock.results[0].value;
    sound.noteOff('one');
    sound.noteOn('two', 64, 1);
    const second = (getSynthByType as jest.Mock).mock.results[1].value;
    sound.allNotesOff();
    expect(first.kill).toHaveBeenCalledTimes(1);
    expect(second.kill).toHaveBeenCalledTimes(1);
    expect(resetEffects).toHaveBeenCalledTimes(1);
    expect(sound.noteOff('two')).toBe(false);
    expect(sound.noteOn('three', 67, 1)).toBe(true);
});
