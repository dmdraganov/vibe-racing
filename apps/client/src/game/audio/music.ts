// Four bars at 100 BPM. Render the instrumental loop once, off the frame path.
export function soundtrack(context: BaseAudioContext) {
  const rate = 22050;
  const beat = 0.6;
  const buffer = context.createBuffer(1, rate * 16 * beat, rate);
  const samples = buffer.getChannelData(0);
  function note(
    at: number,
    length: number,
    midi: number,
    level: number,
    decay: number
  ) {
    const start = Math.round(at * beat * rate);
    const duration = length * beat;
    const omega = Math.PI * 2 * 440 * 2 ** ((midi - 69) / 12);
    for (let i = 0; i < duration * rate; i++) {
      const t = i / rate;
      const envelope =
        Math.min(1, t * 80, (duration - t) * 12) * Math.exp(-decay * t);
      const phase = omega * t;
      const tone =
        Math.sin(phase + 0.42 * Math.sin(phase * 2)) +
        0.18 * Math.sin(phase * 1.005);
      const index = (start + i) % samples.length;
      samples[index] = samples[index]! + level * envelope * tone;
    }
  }
  for (const [bar, chord] of [
    [38, 57, 60, 65, 76],
    [34, 57, 62, 65, 72],
    [41, 57, 60, 64, 69],
    [36, 55, 62, 64, 67],
  ].entries()) {
    for (const offset of [0, 1.5, 2, 3.5])
      note(bar * 4 + offset, 0.48, chord[0]!, 0.26, 4);
    for (const pitch of chord.slice(1)) note(bar * 4, 4.2, pitch, 0.043, 0.5);
    for (const [i, voice] of [1, 2, 4, 3, 2, 3, 1, 2].entries()) {
      note(bar * 4 + i / 2, 1.5, chord[voice]! + 12, 0.065, 6);
    }
  }
  return buffer;
}
