/**
 * The context an installed main bundle receives from the isolated runtime.
 *
 * The bundle runs in its own AppContainer process, not in Electron and not in this renderer. Every
 * property here is a proxy over the typed mailbox protocol; nothing is a privileged host object.
 * A bundle is plain CommonJS with a default setup export:
 *
 * ```js
 * module.exports.default = (ctx) => {
 *   ctx.register("read", (input, current) => current.filesystem.read(input.path))
 * }
 * ```
 */

/** One entry returned by a directory listing. */
export interface IsolatedEntry {
  /** The entry name within its directory. */
  name: string
  /** Whether the entry is a directory. */
  directory: boolean
  /** Whether the entry is a symbolic link or junction. */
  link: boolean
}

/** The backend-confirmed identity of the invocation's project. */
export interface IsolatedProjectInfo {
  /** The backend's project id. */
  id: string
  /** The project's canonical root on disk. */
  root: string
}

/** One structured log line in the desktop log. */
export interface IsolatedLog {
  /**
   * Writes a fixed message; variable parts belong in `data`.
   *
   * @param level the log level
   * @param message the fixed message
   * @param data structured values attached to the line
   */
  write(
    level: "debug" | "info" | "warning" | "error",
    message: string,
    data?: Record<string, unknown>,
  ): Promise<boolean>
}

/** The extension's application storage, under `extension.<id>`. */
export interface IsolatedStorage {
  /**
   * The stored JSON, or null when the key holds nothing.
   *
   * @param key the storage key
   */
  get(key: string): Promise<unknown>
  /**
   * Stores JSON up to 1 MiB.
   *
   * @param key the storage key
   * @param value the JSON value to store
   */
  set(key: string, value: unknown): Promise<boolean>
  /**
   * Deletes one key.
   *
   * @param key the storage key
   */
  remove(key: string): Promise<boolean>
}

/**
 * Project files. Paths are relative to the trusted project root the invocation was authorized for;
 * `..`, absolute paths, UNC paths and reparse points are refused by the host.
 */
export interface IsolatedFilesystem {
  /**
   * Reads a UTF-8 file up to 4 MiB.
   *
   * @param path the project-relative file path
   */
  read(path: string): Promise<string>
  /**
   * Replaces a UTF-8 file up to 4 MiB.
   *
   * @param path the project-relative file path
   * @param content the complete new contents
   */
  write(path: string, content: string): Promise<boolean>
  /**
   * Deletes one file.
   *
   * @param path the project-relative file path
   */
  delete(path: string): Promise<boolean>
  /**
   * Lists one directory.
   *
   * @param path the project-relative directory path
   */
  list(path: string): Promise<ReadonlyArray<IsolatedEntry>>
}

/** The backend-confirmed project this invocation is authorized for. */
export interface IsolatedProject {
  /** Reads the project identity derived by the trusted host. */
  info(): Promise<IsolatedProjectInfo>
}

/** The isolated main setup context. */
export interface IsolatedContext {
  /** The installed extension id. */
  readonly id: string
  /** The installed version. */
  readonly version: string
  /** Structured log lines in the desktop log. */
  readonly log: IsolatedLog
  /** Application storage scoped to this extension. */
  readonly storage: IsolatedStorage
  /** Project files mediated by the trusted host. */
  readonly filesystem: IsolatedFilesystem
  /** The backend-confirmed project for this invocation. */
  readonly project: IsolatedProject
  /**
   * Registers an operation the trusted host may invoke.
   *
   * @param name the operation name exposed to the host
   * @param handler the operation body, receiving validated input and this context
   */
  register(name: string, handler: (input: unknown, context: IsolatedContext) => unknown | Promise<unknown>): void
  /**
   * Registers teardown for disable, update and uninstall.
   *
   * @param handler runs once before the isolated process stops
   */
  onDeactivate(handler: () => void | Promise<void>): void
}
