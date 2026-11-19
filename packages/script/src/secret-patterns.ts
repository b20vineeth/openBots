// The credential shapes this repository recognises. One list serves two jobs: the security runner masks
// these in captured output, and the evidence scan refuses to let them reach a committed report. Keeping a
// single list is what stops the two from drifting apart.
//
// Matching text is never logged by either consumer: a redaction replaces it, and a finding records only the
// rule id and its position.

export type SecretRule = {
  readonly id: string
  /** Global, so every occurrence is found and replaced rather than the first one. */
  readonly pattern: RegExp
  /** Replacement for redaction. `$1` keeps a key such as `token=` in front of the mask. */
  readonly mask: string
}

export const SECRET_RULES: readonly SecretRule[] = [
  { id: "openai-key", pattern: /\b(?:sk|rk)-[A-Za-z0-9_-]{8,}/g, mask: "[redacted]" },
  { id: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{8,}/g, mask: "[redacted]" },
  { id: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{8,}/g, mask: "[redacted]" },
  { id: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, mask: "[redacted]" },
  {
    id: "assigned-secret",
    pattern: /((?:access_token|auth_token|api[_-]?key|password|token|secret)=)[^\s&"']+/gi,
    mask: "$1[redacted]",
  },
  { id: "private-key", pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g, mask: "[redacted]" },
  { id: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/g, mask: "[redacted]" },
  { id: "npm-token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g, mask: "[redacted]" },
]

/** Replaces every recognised credential shape in `text`. */
export function maskSecrets(text: string) {
  return SECRET_RULES.reduce((result, rule) => result.replace(rule.pattern, rule.mask), text)
}

/**
 * Whether a match is already the mask rather than a credential. Evidence keeps its redacted text, so a scan
 * must not flag `token=[redacted]` as a leak it then asks someone to fix.
 */
export function isMasked(match: string) {
  return match.endsWith("[redacted]")
}
