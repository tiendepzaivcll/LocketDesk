/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly LOCKET_FIREBASE_API_KEY?: string;
  readonly VITE_LOCKET_FIREBASE_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
