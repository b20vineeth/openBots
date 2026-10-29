import { Schema } from "effect"
import { Memory } from "@openbots/schema/memory"
import { MemoryReport } from "@openbots/schema/memory-report"
import { Ipc } from "../sdk"

const LiveTotals = MemoryReport.Totals.annotate({
  identifier: "DebugMemory.Totals",
  description: "`Memory.reconcile`'s output for this snapshot: the only accounting rule either artifact uses.",
})

/**
 * A read-only memory snapshot for the debug panel (WP-04 P2.01).
 *
 * It takes no input: a renderer cannot name a pid, ask for another process, or start anything. The rows are the
 * app's own processes, and each row carries only identity, category, source, timestamps and byte counts — no
 * executable paths, command lines, environment or window contents. Requesting one is the only operation; there
 * is no control call, no polling timer and no way to stop a process.
 */
export const MemorySnapshot = Ipc.define({
  id: "debug.memory",
  methods: {
    /** Collects one snapshot at the moment of the call. Overlapping calls share the snapshot in flight. */
    read: {
      output: Schema.Struct({
        /** When collection started, in epoch milliseconds. */
        at: Memory.Timestamp,
        /** Measured process rows, including the ones that are unavailable or failed. */
        rows: Schema.Array(Memory.Row),
        /** Measured total plus every excluded row, the tree cross-check and `completeness`. */
        totals: LiveTotals,
        /** Anything a reader should know that is not tied to one row, e.g. a provider timeout. */
        warnings: Schema.Array(Schema.String),
        /** How long collection took, in milliseconds. */
        durationMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      }),
    },
  },
})

/**
 * Captures memory for debugging leaks. Heap snapshots of the main process and every app window can only be taken
 * from main, and the desktop server's snapshot is moved next to them, so one folder holds the whole app.
 */
export const HeapSnapshots = Ipc.define({
  id: "debug.heap",
  methods: {
    /**
     * Writes heap snapshots of the desktop's own server, every app window and the main process into a new folder,
     * with a `manifest.json` written last. One capture runs at a time; a second call waits for the first. A snapshot
     * that fails is recorded in the manifest and the others are still written.
     */
    write: {
      output: Schema.Struct({
        /** The new folder. */
        directory: Schema.String,
        /** Whether every snapshot was written. */
        complete: Schema.Boolean,
      }),
    },
  },
})
