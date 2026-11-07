# macOS VM confinement artifacts (OB-40R-VM)

**Nothing in this directory has been built, signed, or run.** No macOS host was available for this
package, so these files are the reviewed design of the helper and the guest agent, not working
software. `packages/core/src/filesystem/macos-vm.ts` is the only part of the VM tier with executed
tests, and those tests are policy translation and manifest pinning, not confinement.

```
host/openbots-vm-helper.swift   Virtualization.framework host helper: boots the pinned guest, shares
                                only the project, relays the command over vsock, stops the VM on exit
guest/agent.sh                  guest-side enforcement: cgroups v2 (pids.max, memory.max,
                                cgroup.kill), nftables egress drop, output framing
bin/                            build output (gitignored): helper, guest image, manifest
```

## Build (on macOS, unverified procedure)

```sh
swiftc -O -framework Virtualization host/openbots-vm-helper.swift -o bin/openbots-vm-helper
codesign --force --options runtime --timestamp --sign "Developer ID Application: …" bin/openbots-vm-helper
```

The helper needs the virtualization entitlement in its own signature; the driver refuses an unsigned
helper only indirectly, by hash, so a build that is not notarized is not a release build. Nothing
here grants a host process any capability: the helper is the sandbox, and it runs no user command on
the host.

## Guest image

The image is a privileged artifact and must be pinned the same way the helper is:

1. Build a minimal Linux guest containing the agent, `jq`, `nftables`, `busybox` and the runtimes
   listed in `imageRuntimes` (`bun`, `node`, `npm`, `git`, `python3`, `zsh`, `bash`).
2. Record the overlay digest as `guestImageSha256` in `bin/openbots-vm-helper.manifest.json` next to
   `sha256` (the helper's own digest), `version` and `protocolVersion: 1`.
3. The driver refuses an unpinned image (`guest_image_unpinned`), and the helper refuses to boot an
   image whose digest does not match the manifest (`guest_image_mismatch`).

There is deliberately no download path: the driver never fetches an image, and the helper only reads
`bin/openbots-guest/`. An image update is a reviewed change to the manifest, not an automatic
fetch.

## Manifest shape

```json
{
  "version": "0.1.0",
  "protocolVersion": 1,
  "sha256": "<helper digest>",
  "guestImageSha256": "<overlay digest>"
}
```

## What is missing before this can run

- `openbots-vm-helper.swift` does not compile as written: `GuestSession`, `sha256` and the agent
  framing loop are referenced but not implemented here.
- `agent.sh` has never been executed; its `cgroup.kill`, `pids.max` and framing behaviour is
  unverified, and a `sh` implementation cannot report `memory.peak` reliably.
- No Xcode build, no signing identity, no notarization, no hardware test (MAC-01…MAC-15).
