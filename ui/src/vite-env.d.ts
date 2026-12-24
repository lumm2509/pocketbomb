/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly PB_VERSION: string
  /** Optional backend url (the parent path of the dashboard by default). */
  readonly PB_BACKEND_URL?: string
}

declare module "@fontsource-variable/inter"
