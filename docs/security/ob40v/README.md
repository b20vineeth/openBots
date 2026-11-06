# OB-40V: cross-platform network isolation and access control

Status: **PARTIAL.** Windows denies network access at the OS and that denial is measured; no
destination allowlisting exists; macOS **BLOCKED / NOT RUN**. Nothing merged.

Branch: `feature/OB-40V-network-isolation`, cut from `origin/main` = `5a8bdd20`.

## 1. Git baseline

| Check | Result |
|---|---|
| `main` / `origin/main` | `5a8bdd20` — identical before and after |
| Branch | from `origin/main` |
| Unmerged predecessors | OB-40S-03 `708278de`, OB-40R-VM `f0694716`, OB-40T `6563c2ec`, OB-40U `e169b2a3` — none merged; `SandboxGateway` (OB-40T/U) is **not** on this branch, so network admission is a separate module here |
| Untracked work preserved | the four planning docs, untouched |
| Reset / clean / rebase / force-push | none |

## 2. Network threat model

Assets: project files, credentials, other projects, the user's LAN, and the host's cloud metadata. A
sandboxed agent workload that reaches the network can exfiltrate whatever it can read and can reach
metadata services, the loopback admin APIs of local tools, and peers on the LAN. Two failure modes
matter more than "no internet": **DNS as a covert channel** (resolution succeeds while TCP is
blocked) and **loopback/private ranges**, which a naive "block the internet" rule leaves open.

Bypass paths that exist in this build, documented rather than assumed away:

1. **Any unconfined launcher** — PTY, MCP stdio, plugin processes, custom CLI, background jobs, WSL
   transports. Those run as ordinary host processes and inherit the host's network (OB-40T/OB-40U).
2. **Application-managed HTTP** — provider SDKs, MCP HTTP clients, browser automation. They are not in
   a sandbox and are governed only by application policy, not by an OS mechanism.
3. **Proxy settings are not enforcement** — a configured proxy only redirects cooperating clients.
4. **Direct IP and redirects** — a hostname allowlist is not a control; this build has no allowlist.
5. **DNS** — the container's resolver failure is real denial here, but a driver that allowed DNS while
   blocking TCP would leak data through queries.

## 3. Windows enforcement architecture

The verified AppContainer launcher creates a profile with `CapabilityCount = 0`, so the token carries
no `internetClient`, no `privateNetworkClientServer`, and no `enterpriseAuthentication` capability.
Denial is therefore structural: there is no WFP rule to install, no firewall change, no elevation and
nothing to clean up when the workload exits. `FilesystemIsolation.Capabilities` now reports this
explicitly as `networkDeny: true`; it reports `networkDestination: false` because a capability-free
container blocks everything and has no per-destination mechanism.

Destination-level policy would need a Windows Filtering Platform provider keyed to the container's
identity (or a per-execution firewall rule with a privileged installer). That is **not implemented**
and is not claimed: it needs an elevated component, an installation/lifecycle design and its own
tests.

## 4. macOS enforcement architecture

**BLOCKED.** There is no verified macOS driver: the OB-40R-VM helper was never compiled or run, so
`probe()` reports `enforced: false` and nothing can be admitted. The designed enforcement for the
Linux-guest tier is structural too — no network device on the VM plus `nftables` `policy drop` in the
guest — but it is **unverified and unmeasured**. Native macOS execution has no approved mechanism.

## 5. Policy contract

`packages/schema/src/network.ts` defines the raw contract shared by every platform:

| Mode | Meaning |
|---|---|
| `deny-all` (default) | no network at all: not loopback, not private ranges, not DNS |
| `allow-approved` | only the listed destinations, by host, optional resolved address, port, protocol |
| `unavailable` | the selected driver cannot enforce what was asked |

A `Destination` records the host **and** the address it resolved to, because a hostname alone is not
enforceable against DNS changes, redirects or direct-IP connections. A project that never configured
network gets `PolicyDefault` — `deny-all` with no destinations.

`packages/core/src/sandbox/network.ts` admits or refuses one workload:

- `deny-all` → admitted only when the driver reports `networkDeny`;
- `allow-approved` → admitted only when the driver reports `networkDestination` **and** the list is
  non-empty; no driver does, so it is refused with `network_destination_unsupported`;
- `unavailable` → refused, never read as `deny-all`.

## 6. Files changed

| File | Change |
|---|---|
| `packages/schema/src/network.ts` | New: `Mode`, `Protocol`, `Destination`, `Policy`, `PolicyDefault` |
| `packages/core/src/sandbox/network.ts` | New: `admit({ policy, status })` — fails closed per mode |
| `packages/core/src/filesystem/isolation.ts` | `Capabilities` gains `networkDeny` |
| `packages/core/src/filesystem/windows-driver.ts` | Reports `networkDeny: true`, `networkDestination: false` |
| `packages/core/test/sandbox-network.test.ts` | 6 cases: every mode, verified and unverified drivers |
| `packages/core/script/windows-network-probe.ts` | Real AppContainer probe recording OS-level answers |

## 7. OS-level security test results

Run on Windows 11 x64 through the packaged launcher (v0.7.0, protocol 2) with a capability-free
AppContainer, one request per case, captured exit code and OS error:

| Case | Exit | OS answer |
|---|---|---|
| Public TCP, direct IPv4 `https://1.1.1.1/` | 7 | `Failed to connect to 1.1.1.1:443 after 1 ms: Could not connect to server` |
| DNS name resolution `http://example.com/` | 6 | `Could not resolve host: example.com` |
| Loopback TCP to a live host listener `127.0.0.1:<port>` | 28 | `Failed to connect … after 1004 ms` |
| Loopback by name `http://localhost:<port>/` | 28 | `Failed to connect … after 1014 ms` |
| Private LAN `http://192.168.1.1/` | 7 | `Failed to connect to 192.168.1.1:80 after 1 ms` |
| IPv6 direct IP `https://[2606:4700:4700::1111]/` | 7 | `Failed to connect … after 0 ms` |
| DNS over UDP (`nslookup example.com 1.1.1.1`) | 0 | `DNS request timed out. timeout was 2 seconds` (4 attempts, ~10.4 s) |
| UDP datagram path (same resolver case) | 0 | same timeout; no reply |

**Loopback proof, not just an error string:** the host kept a TCP listener open on
`127.0.0.1:<port>` for the whole run and observed **0 connections**, while the container's `curl`
reported a failed connection — the denial is at the container boundary, not a missing service.

Not tested, and not claimed: authorized-destination access (no mechanism exists), redirect handling,
DNS rebinding, and revocation of an established connection (the container has no connections to
revoke).

## 8. MCP / UTCP / plugin integration results

**Not integrated.** MCP stdio, plugins, UTCP local adapters and custom CLI tools are unconfined host
processes (OB-40U audit), so their network access is the host's network. Remote MCP/UTCP HTTP
integrations are application-managed and are not governed by this contract yet. No plugin is
prevented from using its own HTTP client, and this document does not claim otherwise.

## 9. Credential isolation results

Unchanged and **not coupled** to network: the sandbox environment is allowlisted and secret-shaped
names are dropped (`SandboxRequest.environment`), no SSH agent socket or cloud credential is passed
into the container, and there is no metadata-service access because there is no network at all. No
network grant exists that could imply a credential grant, because no grant mechanism exists yet —
credential authorisation remains a separate, unimplemented capability.

## 10. Performance measurements

Network admission is a pure function evaluated once per launch; the probe's observed launch cost is
**372–1451 ms** per case including container setup, consistent with the recorded 392–447 ms
trivial-command baseline. The loopback cases are slower (≈1.4 s) because `curl` waits its full
connect timeout; that is the denial latency, not overhead. No rule installation exists to measure,
and no optimization was made by weakening a restriction.

## 11. Remaining blockers

1. **Destination allowlisting** — needs a privileged Windows component (WFP or per-execution rules)
   with installation, signing, lifecycle and cleanup, plus real tests. Refused today, not implemented.
2. **All other execution surfaces are unconfined** — MCP, plugins, CLI and background jobs have the
   host's network, so network isolation covers the shell path only.
3. **Revocation** — nothing to revoke while denial is structural; per-destination policies will need
   explicit revocation of established connections or workload termination.
4. **macOS** — no verified driver; nothing can be admitted or measured.
5. **DNS is all-or-nothing** — a future allowlist driver must prevent DNS exfiltration, not just TCP.

## 12. Commit hashes

One commit on this branch (see §13).

## 13. PR and merge status

Pushed to `origin/feature/OB-40V-network-isolation`. **Not merged**: the completion rule requires
mandatory network policies enforced and tested on both platforms with every agent path covered. No PR
opened — `gh` is unavailable here; the compare link is in the push output.

## 14. OB-40V completion assessment

**INCOMPLETE.** Windows default denial is real and measured; nothing else in the matrix is complete:
no destination allowlisting anywhere, no macOS evidence, and external surfaces are outside the
sandbox. OB-40 and Phase 1 remain incomplete.
