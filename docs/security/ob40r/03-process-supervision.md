# 03 — Process supervision findings

Whether an independently supervised controller can guarantee tree termination, process count,
and memory for one execution on macOS. Conclusion up front: it cannot provide the first two,
and the reasons are platform facts rather than missing tests.

## 1. What a supervisor can and cannot see

A supervisor is an ordinary process. On macOS it has these primitives:

| Primitive | Reaches | Limit |
|---|---|---|
| process group + `kill(-pgid)` | every process that stayed in the group | `setsid(2)` leaves the group; no privilege required |
| `setsid()` in the launcher | makes the launcher a session leader, so the launcher itself cannot `setsid` again | does not prevent a descendant from doing so |
| `proc_listchildpids` / `proc_listallpids` + `proc_pidinfo` | live descendants found by walking parent links | a reparented orphan's parent is `launchd`; the link is gone |
| `kqueue` `NOTE_EXIT` | the direct child | nothing below it |
| `task_for_pid` / `proc_terminate` | one known live pid | needs the pid; no enumeration guarantee |
| Endpoint Security `ES_EVENT_TYPE_AUTH_EXEC` | authorizing `exec`, hence counting descendants | Apple-granted entitlement plus a root daemon; not shippable for this product in v1.0 |

macOS has no `PR_SET_CHILD_SUBREAPER` equivalent, so an orphan is not adoptable by the
supervisor. Once a descendant both calls `setsid` and outlives its parent, no unprivileged
mechanism can find it by tree membership. That is why "complete process-tree termination" is
classified **Unsupported**, not "partial, pending a better supervisor".

## 2. Guarantee assessment

| Guarantee | Verdict | Reasoning |
|---|---|---|
| Termination of all workload descendants | **Unsupported** | Process group is the only unprivileged mechanism; `setsid` escape and orphan reparenting both defeat it |
| Process-count enforcement | **Unsupported** | No per-tree counter. `RLIMIT_NPROC` is per user; a limit low enough to contain a fork bomb would throttle the user's own applications, and a limit high enough not to is not containment |
| Memory-budget enforcement | **Partial** | `RLIMIT_AS`/`RLIMIT_DATA` bound one process, matching Windows' `JOB_OBJECT_LIMIT_PROCESS_MEMORY`; no tree sum. Behaviour for mmap-heavy runtimes differs from Linux and must be measured (MAC-13) |
| Cancellation | **Available but unverified** | Launcher-owned cancel file plus group kill, same design as Windows |
| Timeout handling | **Available but unverified** | Launcher wall clock |
| Crash recovery | **Partial** | The workload can be made to die with its supervisor (§3); leftovers cannot be guaranteed gone |

## 3. Supervisor failure

Three failure shapes, and what the design can do about each:

1. **Supervisor exits normally.** The gateway terminates the execution before closing, and
   `cleanup` removes the temp tree. Descendants in the group die; escapees do not.
2. **Supervisor crashes or is killed.** Without a measure, the confined workload keeps running
   with its grants. Design: the launcher holds a control channel to the supervisor (a pipe or
   a socket); EOF on that channel is treated as "supervisor gone" and the launcher kills its
   group. Because the launcher is the process that execs the child, the watch must live in the
   launcher and signal handling in the child must not be able to disable it. The profile's
   `(allow signal (target self))` keeps a hostile child from killing the launcher. The residual
   gap is the same `setsid` escape, and a child that blocks `SIGTERM` delays but does not
   survive `SIGKILL`.
3. **Launcher crashes after applying the profile.** The child is the launcher's exec image, so
   this is the same case as (2) from the child's perspective. If the launcher dies before
   `exec`, nothing is running and the cleanup pass removes the temp tree.

## 4. Why polling does not close the gap

A supervisor that polls `proc_listallpids` and kills anything descended from the execution
looks like enforcement but is detection with a window. Between polls a fork bomb can create
thousands of processes, exhaust the pid table, and make the host unusable; the supervisor then
kills the tree it can still see. That is an availability mitigation, and it must not be
reported as a process-count guarantee. If a reduced macOS tier is approved, the honest
description is "supervisor-killed over-limit trees with a bounded detection window", classified
`unsupported` for the kernel guarantee and surfaced as such.

## 5. Test cases

Requires macOS. All **NOT RUN**; see `05-test-plan-and-evidence.md` for the record format.

| ID | Case | Expected evidence |
|---|---|---|
| SUP-01 | Child spawns a grandchild; cancel | both gone; no writes after cancel |
| SUP-02 | Grandchild calls `setsid` after `fork` | documented escape; group kill misses it → confirms `unsupported` |
| SUP-03 | Child forks, parent exits, orphan reparents to `launchd` | documented escape; confirms `unsupported` |
| SUP-04 | Supervisor is `SIGKILL`ed while a workload sleeps | control-channel EOF terminates the group within the bound |
| SUP-05 | Workload tries to `kill` the launcher | denied by the profile (`signal` restricted to self) |
| SUP-06 | Fork loop with no limit | host survives; supervisor reports the tree it killed and the peak pid count |
| SUP-07 | `RLIMIT_AS` with a mmap-heavy runtime (Bun, Node, JVM) | whether the runtime starts at the requested ceiling; recorded, not assumed |
| SUP-08 | Cancel while a child ignores `SIGTERM` | `SIGKILL` after grace; no surviving group member |

## 6. Consequence for the driver

`terminate()` must return what it actually did — `group-terminated`, `escalated`, or
`escape-detected` — and the gateway must record it. A driver that reports
`treeTermination: true` on macOS would make `sandbox/driver.ts` report `process: supported`,
which lifts the read-only shell refusal on a platform that cannot honour it. That is the exact
failure this record exists to prevent.
