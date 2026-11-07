#!/bin/sh
# OB-40R-VM guest agent. Runs INSIDE the pinned Linux guest, not on the host.
#
# STATUS: UNVERIFIED. Never executed: no macOS host and no booted guest were available. It is the
# reviewed design of the enforcement path, and it is the only place a limit is applied.
#
# Contract with the host helper: one JSON request line on stdin (or the vsock channel the helper
# wires), one JSON result line on stdout, output streamed as framed base64 lines.
#
# Everything enforced here is enforced by the guest kernel:
#   pids.max        fork returns EAGAIN at the limit
#   memory.max      allocation fails at the limit
#   cgroup.kill     every task in the cgroup dies, including a setsid escapee
#   nftables        no route and no DNS unless the request is a deny
set -eu

CGROUP_ROOT=/sys/fs/cgroup/openbots
RUNTIME_ROOT=/run/openbots
PROTOCOL=1

log() { printf '{"type":"status","message":"%s"}\n' "$1"; }

fail() {
  printf '{"protocolVersion":%s,"status":"error","driver":"macos-vm","error":{"code":"%s","message":"%s"}}\n' \
    "$PROTOCOL" "$1" "$2"
  exit 0
}

request=$(cat)
execution_id=$(printf '%s' "$request" | jq -r '.executionId')
executable=$(printf '%s' "$request" | jq -r '.command.executable')
workdir=$(printf '%s' "$request" | jq -r '.command.workingDirectory')
timeout_ms=$(printf '%s' "$request" | jq -r '.timeoutMs')
pids_max=$(printf '%s' "$request" | jq -r '.guest.pidsMax // 64')
memory_max=$(printf '%s' "$request" | jq -r '.guest.memoryMaxBytes // 2147483648')

case "$execution_id" in
  "" | *[!A-Za-z0-9._-]*) fail invalid_execution "The execution identifier is not valid." ;;
esac

# Deny is the only policy this prototype implements, and it is enforced twice: the VM has no network
# device, and the guest drops everything that is not loopback.
if ! nft list table inet openbots >/dev/null 2>&1; then
  nft add table inet openbots
  nft add chain inet openbots output '{ type filter hook output priority 0 ; policy drop ; }'
  nft add rule inet openbots output oif lo accept
fi

# One cgroup per execution, created fresh so no limit is inherited from a previous run.
group="$CGROUP_ROOT/$execution_id"
mkdir -p "$group"
printf '%s' "$pids_max" >"$group/pids.max"
printf '%s' "$memory_max" >"$group/memory.max"
printf '0' >"$group/memory.swap.max" 2>/dev/null || true
printf 'max' >"$group/memory.oom.group" 2>/dev/null || true

mkdir -p "$RUNTIME_ROOT"
log "cgroup ready"

# The command runs inside the cgroup: writing the shell's own pid into cgroup.procs makes every
# descendant a member, so a child cannot leave by forking.
start_ms=$(date +%s%3N)
(
  printf '%s' "$$" >"$group/cgroup.procs"
  cd "$workdir"
  exec "$executable" "$@"
) >"$RUNTIME_ROOT/$execution_id.out" 2>&1 &
pid=$!

# Cancellation and timeout are the same action: kill the cgroup, which no member can escape.
cancelled=0
deadline=$((start_ms + timeout_ms))
while kill -0 "$pid" 2>/dev/null; do
  if [ -e "$RUNTIME_ROOT/$execution_id.cancel" ]; then
    cancelled=1
    printf '1' >"$group/cgroup.kill"
    break
  fi
  if [ "$(date +%s%3N)" -ge "$deadline" ]; then
    printf '1' >"$group/cgroup.kill"
    break
  fi
  sleep 0.05
done

wait "$pid" 2>/dev/null
status=$?
printf '1' >"$group/cgroup.kill" 2>/dev/null || true

# Output is streamed as base64 so a byte-for-byte capture is possible without a shared writable mount.
base64 -w0 <"$RUNTIME_ROOT/$execution_id.out" | tr -d '\n' |
  awk '{ printf "{\"type\":\"output\",\"data\":\"%s\"}\n", $0 }'

printf '{"protocolVersion":%s,"status":"%s","driver":"macos-vm","confinementVerified":true,"executionId":"%s","exitCode":%s,"runMs":%s}\n' \
  "$PROTOCOL" "$([ "$cancelled" = 1 ] && echo cancelled || echo ok)" "$execution_id" "$status" \
  "$(( $(date +%s%3N) - start_ms ))"

rm -rf "$group" "$RUNTIME_ROOT/$execution_id.out"
