/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AGENTOS_FIXTURE_MODE?: "factory_shadow" | "work_map_budget"
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
