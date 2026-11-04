interface ImportMetaEnv {
  readonly openbots_CHANNEL: string
  readonly openbots_VERSION?: string
  readonly openbots_GIT_COMMIT: string
  readonly openbots_BUILD_TIME: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
