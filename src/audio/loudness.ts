/**
 * Loudness after ITU-R BS.1770 (K-weighting, ungated), so every bed is levelled by how loud it
 * sounds rather than by its RMS. Pure; docs/systems/audio.md › Levels.
 */

function kFilter(rate: number): (x: number) => number {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  const a0 = 1 + k / q + k * k;
  const b0 = (vh + (vb * k) / q + k * k) / a0, b1 = (2 * (k * k - vh)) / a0, b2 = (vh - (vb * k) / q + k * k) / a0;
  const a1 = (2 * (k * k - 1)) / a0, a2 = (1 - k / q + k * k) / a0;
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  const c0 = 1 + k / q + k * k, c1 = (2 * (k * k - 1)) / c0, c2 = (1 - k / q + k * k) / c0;
  let s1 = 0, s2 = 0, t1 = 0, t2 = 0;
  return (x) => {
    const y = b0 * x + s1;
    s1 = b1 * x - a1 * y + s2;
    s2 = b2 * x - a2 * y;
    const z = y + t1;
    t1 = -2 * y - c1 * z + t2;
    t2 = y - c2 * z;
    return z;
  };
}

/** Loudness of the channels together, in LUFS (no gating: these are steady textures). */
export function loudness(channels: readonly Float32Array[], rate: number): number {
  let power = 0;
  for (const data of channels) {
    const f = kFilter(rate);
    let s = 0;
    for (let i = 0; i < data.length; i++) { const y = f(data[i]!); s += y * y; }
    power += s / Math.max(1, data.length);
  }
  return -0.691 + 10 * Math.log10(power + 1e-20);
}

/** Every texture is scaled to this loudness; a bed's gain is then its level in the mix. */
export const TEXTURE_LUFS = -20;

/** Scale the channels together to `target` LUFS. */
export function level<T extends readonly Float32Array[]>(channels: T, rate: number, target = TEXTURE_LUFS): T {
  const k = 10 ** ((target - loudness(channels, rate)) / 20);
  for (const d of channels) for (let i = 0; i < d.length; i++) d[i] = d[i]! * k;
  return channels;
}
