/**
 * A short `blob:` URL for an image that CSS uses through a custom property (ADR 0428). A data URL
 * there is parsed again at every restyle of every element using it, and opening a sheet restyles
 * the whole page. Null where blob URLs are missing (jsdom): the caller keeps its data URL.
 */
export function blobUrl(data: string | Uint8Array<ArrayBuffer>, type = 'image/svg+xml'): string | null {
  if (typeof Blob !== 'function' || typeof URL.createObjectURL !== 'function') return null;
  return URL.createObjectURL(new Blob([data], { type }));
}
