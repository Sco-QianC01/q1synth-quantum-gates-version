// Resolve optional pitch controls once, after MIDI offsets and granular bend.
export function instrumentValues(params) {
    const { semitone, op2ratio, ...values } = params
    if (values.n !== undefined && semitone) values.n += semitone
    if (op2ratio > 0) values.harm = op2ratio
    return values
}
