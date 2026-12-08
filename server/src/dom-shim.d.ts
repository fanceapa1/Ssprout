// Browser names that src/core reaches through type-only imports (docs/devlog/244).
// Loose on purpose; delete this file once core's type imports stop leading to src/paint.
declare const document: any;
declare const location: any;
declare const indexedDB: { open(...args: any[]): IDBRequest<any> };
declare function requestIdleCallback(...args: any[]): any;
declare function requestAnimationFrame(...args: any[]): any;
declare function createImageBitmap(...args: any[]): any;
declare class Path2D {
  constructor(d?: any);
  [key: string]: any;
}
declare class OffscreenCanvas {
  constructor(width: number, height: number);
  width: number;
  height: number;
  getContext(kind: string, options?: any): any;
  convertToBlob(options?: any): Promise<any>;
}
type CanvasRenderingContext2D = any;
type CanvasRenderingContext2DSettings = any;
type OffscreenCanvasRenderingContext2D = any;
type CanvasImageSource = any;
type GlobalCompositeOperation = any;
interface HTMLCanvasElement {
  toBlob(callback: (blob: any) => void, type?: string): void;
  [key: string]: any;
}
type ImageBitmap = any;
interface IDBRequest<T = any> {
  result: T;
  [key: string]: any;
}
type IDBTransaction = any;
type IDBTransactionMode = any;
