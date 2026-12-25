/// <reference types="vite/client" />

/** The build's addresses (vite.config.ts, docs/systems/site.md). */
declare const __TAKES_GARDENS__: boolean;
declare const __NEW_URL__: string;
declare const __OLD_URL__: string;
declare const __MOVED__: boolean;
/** privacy.html and terms.html have no blank left and are in this build */
declare const __LEGAL_PAGES__: boolean;

interface ImportMetaEnv {
  /** The API server's origin (ADR 0408). Empty or unset: the account layer is not built. */
  readonly VITE_API_URL?: string;
}
