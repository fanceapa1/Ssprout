/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The API server's origin (ADR 0408). Empty or unset: the account layer is not built. */
  readonly VITE_API_URL?: string;
}
