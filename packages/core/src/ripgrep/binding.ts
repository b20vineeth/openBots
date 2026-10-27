/**
 * Bundle-time binding for the ripgrep executable. The compiler replaces this module with the file
 * embedded for the build target; a source checkout keeps `undefined` and resolves ripgrep at runtime
 * from an explicit path, PATH, or a verified cache entry.
 */
export type Binding = {
  readonly path: string
  readonly version: string
  readonly sha256: string
}

const binding: Binding | undefined = undefined

export default binding
