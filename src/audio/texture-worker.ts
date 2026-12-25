import { makeTexture, type TextureId } from './textures';

/** Builds sound textures away from the page (ADR 0451): one request in, one texture out, its samples moved, not copied. */
export interface TextureRequest { id: TextureId; seed: number | string; sampleRate: number }

const scope = self as unknown as { onmessage: ((e: MessageEvent<TextureRequest>) => void) | null; postMessage(message: unknown, transfer: Transferable[]): void };
scope.onmessage = ({ data }) => {
  const texture = makeTexture(data.id, data.seed, data.sampleRate);
  scope.postMessage({ id: data.id, texture }, texture.clips.flat().map((c) => c.buffer as ArrayBuffer));
};
