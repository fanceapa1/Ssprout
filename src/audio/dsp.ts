/** Filters shared by the sound textures (pure; docs/systems/audio.md › Textures). */

/** The sample rate for textures with nothing above ~7 kHz: a third of the context's, at least 8 kHz (Web Audio's floor). */
export const thirdRate = (sampleRate: number) => Math.max(8000, Math.round(sampleRate / 3));
/** Brighter textures render at half the context's rate (the buffer source resamples them). */
export const halfRate = (sampleRate: number) => Math.max(8000, Math.round(sampleRate / 2));

export type Filter = (x: number) => number;

/** An RBJ biquad (transposed direct form II); the band-pass has a 0 dB peak. */
export function biquad(type: 'lowpass' | 'highpass' | 'bandpass', hz: number, q: number, sr: number): Filter {
  const w = (2 * Math.PI * Math.min(hz, sr * 0.45)) / sr;
  const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === 'lowpass') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === 'highpass') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha];
  const a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  b0 /= a0; b1 /= a0; b2 /= a0;
  const k1 = a1 / a0, k2 = a2 / a0;
  let z1 = 0, z2 = 0;
  return (x) => {
    const y = b0 * x + z1;
    z1 = b1 * x - k1 * y + z2;
    z2 = b2 * x - k2 * y;
    return y;
  };
}

export function chain(a: Filter, b: Filter, c?: Filter): Filter {
  return c ? (x) => c(b(a(x))) : (x) => b(a(x));
}
