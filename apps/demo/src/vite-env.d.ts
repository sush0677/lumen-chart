interface ImportMetaEnv {
  readonly LUMEN_HAS_KEY: boolean;
  readonly LUMEN_STATIC: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
