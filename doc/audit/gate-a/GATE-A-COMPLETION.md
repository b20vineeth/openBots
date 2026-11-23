# Gate A completion — the four previously unverified areas

Audit branch `docs/OB-gate-a-extension-audit`, worktree `.worktrees/OB-gate-a`, base `origin/main@25eda531` (the earlier
report was written at `645147e8`; the branch was fast-forwarded 16 commits, including WP-R03…R07). Captured 2026-11-23.

`GATE-A-REPORT.md` §10 listed five items it could not settle from source. This pass closes four of them and states the
fifth as an environmental blocker. **No implementation was performed.**

## 1. AUD-17 credential encryption internals — CLOSED

The earlier audit read only the credential service surface. The implementation is:

`packages/core/src/credential/envelope.ts`

| Property | Value | Line |
| --- | --- | --- |
| Algorithm | `aes-256-gcm` | `const ALGORITHM` |
| Envelope version | `1`, explicitly fail-closed ("bumping this makes every existing envelope unreadable, so old rows must be re-encrypted") | `const VERSION` |
| Nonce / tag | 12-byte random nonce, 16-byte auth tag, per seal | `NONCE_BYTES`, `TAG_BYTES` |
| Key size | 32 bytes | `KEY_BYTES` |
| Key identity | SHA-256 fingerprint, first 16 hex chars, stored in the envelope | `identify()` |
| Row binding | AAD = `${credentialID}|${integrationID}|v1`, so a ciphertext moved to another credential or integration fails authentication | `aad()` |
| Key comparison | length check + `timingSafeEqual` | `sameKey()` |
| Stored form | JSON envelope with `type: "encrypted"` so a legacy plaintext row is distinguishable without a second column | `Envelope`, `parse()` |
| Failure modes | `unsupported_version`, `key_identity_mismatch`, `authentication_failed`, `malformed_envelope`; messages never include any part of the value | `DecryptFailure`, `DecryptError` |

Consequences for Environment extraction (§12 of the work package): the vault is a real authenticated-encryption boundary with
per-row AAD binding and key identity, not an opaque service call. An extension can therefore be given *references* and
resolution can stay in core without weakening anything — which is exactly what `ENVIRONMENT-EXTRACTION-PLAN.md` requires.

**Test evidence** (see §4): `credential-encryption`, `credential-keystore` and `credential` suites — **33 pass, 0 fail**.

## 2. Marketplace repository contents — CLOSED (finding: design only)

`git ls-remote https://github.com/b20vineeth/openbots-marketplace` → `main @ 2f433e111b2ad80389371a3ca86468a6edc18c83`;
the repository is cloned locally at `D:/app/proj/openbots-marketplace` at that commit.

Actual tree (complete):

```
README.md                       1 line
MARKETPLACE-ARCHITECTURE.md    69 lines
MARKETPLACE-GAP-ANALYSIS.md    35 lines
MARKETPLACE-GATE-A-AUDIT.md    65 lines
MARKETPLACE-IMPLEMENTATION-PLAN.md  71 lines
MARKETPLACE-SECURITY-REVIEW.md 50 lines
```

There is **no `registry/`, no `schemas/`, no `extensions/`, `plugins/`, `skills/`, `mcp/`, `utcp/`, no `catalog/index.json`,
no manifest, no package, no workflow and no code**. The proposed layout in the work package §27 does not exist yet; the
repository currently contains only the design that describes it.

What the design specifies (and therefore what Gate B must build before extension installation can work):

- a signed `catalog/index.json` (ids, kind, publisher, versions, paths, compatibility range, digest, manifest path);
- per-entry manifests with `manifestVersion`, `kind`, `publisher`, `version`, `openbots: {minVersion,maxVersion}`,
  `runtime`, `auth.methods`, `config`, `permissions`, `verify`;
- an installation ledger (id, source, version, commit, digest, publisher key id, previous version, approval event, state);
- `MarketplaceSource` records with trust state; user sources untrusted until approved; built-ins never installable.

Impact on Gate A's `.obx` question: the extension package format remains **unfinalised by definition**, because the repository
that would distribute it has no schema. `EXTENSION-SDK-PROPOSAL.md` therefore stays a proposal, and Gate B's first
deliverable is the package/catalog schema, not an installer for a format nobody publishes.

## 3. Embeddings / semantic search — CLOSED (absence proven)

- `grep -rln "embedding\|sqlite-vec\|pgvector\|vectorStore" packages/core/src packages/schema/src` matches only
  `core/src/github-copilot/**` (the provider's own file-search tool) and `core/src/models-dev/snapshot.txt` (model catalogue
  text). There is **no embedding call, vector column or similarity index** in the domain.
- Knowledge storage is text: `packages/core/src/knowledge.ts`, `knowledge-base.ts`, `knowledge-text.ts`; the base implementation
  filters and matches entries in code (`knowledge-base.ts:93-118`) and returns extracted text (`knowledge-base.ts:239-241`),
  with no ranker and no distance function.

So Stage 1 of the §17 progression (keyword/metadata retrieval over existing storage) is the reuse point, and Stage 2 (semantic,
hybrid, incremental indexing) is **new work with a new dependency decision**, not a port of something hidden. The earlier
"absence is evidence" line is now backed by the grep and by the implementation files.

## 4. Suite execution — CLOSED (with one caveat)

The audit worktree has no `node_modules` (`ls -d node_modules packages/core/node_modules` → both absent), and running the
suites there fails at import time (`Cannot find package 'drizzle-orm'`, `'effect'`) — an environment error, not a test
failure. Installing a dependency tree into a read-only audit worktree was not done; the same suites were run in the installed
worktree at `14392ffa` (one commit behind `25eda531`, whose diff is documentation only).

Commands (from `packages/core` of `.worktrees/OB-packaged-startup`):

| Suite | Command | Exit | Result |
| --- | --- | --- | --- |
| Credential encryption, keystore, service | `bun test test/credential-encryption.test.ts test/credential-keystore.test.ts test/credential.test.ts` | 0 | **33 pass, 0 fail**, 8.30 s |
| Knowledge base and store | `bun test test/knowledge.test.ts test/knowledge-store.test.ts` | 0 | **23 pass, 0 fail**, 148 ms |

This converts the earlier "test presence reported as file counts" into two passing runs for the two areas this programme
touches first. It is not a full regression run: the wider core/app/desktop suites were not executed in Gate A.

## 5. macOS and Linux execution — REMAINS BLOCKED (environmental)

No macOS or Linux host, runner or VM is available. Nothing is claimed for either platform; `CROSS-PLATFORM-ANALYSIS.md`
continues to describe source-level branches only.

## 6. Updated Gate A status

| Report §10 item | Status after this pass |
| --- | --- |
| Credential encryption internals | **closed** — algorithm, AAD binding, key identity, failure modes, 33/33 tests |
| Marketplace repository contents | **closed** — cloned at `2f433e11`; docs-only, no catalog/registry/schema exists |
| Embeddings / vector search | **closed** — absence proven by grep and by the text-only knowledge implementation |
| Suites re-run | **closed for credential + knowledge** (56 tests, both exit 0); full regression not run |
| macOS and Linux | **blocked** — no host |

Gate A's architecture-evidence remit is therefore complete apart from cross-platform execution, which cannot be produced on
this host. The recommendation in `GATE-A-REPORT.md` §13 stands, with item (a) now satisfied and item (b) satisfied in the
sense that the repository has been reviewed and found to be design-only.
