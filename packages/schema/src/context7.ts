/**
 * The tool names a Context7 MCP server advertises.
 *
 * Retrieval runs through the MCP client, so the identities belong to the shared contract rather than to a
 * runtime: the server, Core's plugin and the CLI's display mapping all read the same names instead of
 * spelling them again at every call site.
 */
export const tools = {
  /** Resolve a human library name to the identifier the documentation call expects. */
  resolve: "context7_resolve_library_id",
  /** Retrieve documentation for a resolved library. */
  docs: "context7_get_library_docs",
} as const
