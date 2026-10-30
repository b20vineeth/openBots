import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { lcg, hexId } from "./random.ts"

export const LOG_SEED = 20261030
export const LOG_WINDOW_START_MS = Date.UTC(2026, 2, 14, 12, 0, 0)
export const LOG_WINDOW_HOURS = 6
/** Canonical fixture size for S02 and S06: 1.2 GB of JSONL. */
export const CANONICAL_APP_LOG_MB = 1229
/** Sizes the brief asks to be available on demand. */
export const LOG_SIZE_POINTS_MB = [10, 100, 500, 2048]
const ACCESS_LOG_RATIO = 1 / 30
const AVG_LINE_BYTES = 420

export type SignatureSpec = {
  id: string
  level: "ERROR" | "WARN"
  logger: string
  message: string
  stack: string[]
}

/**
 * The 14 error signatures S06 asks for. Ids are stable and appear only in the
 * oracle, never in the log itself.
 */
export const SIGNATURES: SignatureSpec[] = [
  {
    id: "SIG-POOL",
    level: "ERROR",
    logger: "com.zaxxer.hikari.pool.HikariPool",
    message: "HikariPool-1 - Connection is not available, request timed out after 3000ms",
    stack: [
      "java.sql.SQLTransientConnectionException: HikariPool-1 - Connection is not available, request timed out after 3000ms",
      "  at com.zaxxer.hikari.pool.HikariPool.createTimeoutException(HikariPool.java:696)",
      "  at com.example.orders.ledger.client.HttpLedgerClient.post(HttpLedgerClient.java:58)",
    ],
  },
  {
    id: "SIG-LEDGER-503",
    level: "ERROR",
    logger: "com.example.orders.core.OrderClient",
    message: "ledger answered 503, retrying",
    stack: [
      "com.example.orders.ledger.spi.LedgerUnavailableException: ledger answered 503",
      "  at com.example.orders.core.OrderClient.post(OrderClient.java:38)",
    ],
  },
  {
    id: "SIG-SQL-TIMEOUT",
    level: "ERROR",
    logger: "org.hibernate.engine.jdbc.spi.SqlExceptionHelper",
    message: "ERROR: canceling statement due to statement timeout",
    stack: [
      "org.postgresql.util.PSQLException: ERROR: canceling statement due to statement timeout",
      "  at org.postgresql.core.v3.QueryExecutorImpl.receiveErrorResponse(QueryExecutorImpl.java:2725)",
    ],
  },
  {
    id: "SIG-NPE-TIER",
    level: "ERROR",
    logger: "com.example.orders.api.OrderExceptionHandler",
    message: "NullPointerException at OrderMapper.toResponse",
    stack: [
      "java.lang.NullPointerException: Cannot invoke Tier.name() because tier is null",
      "  at com.example.orders.core.OrderMapper.toResponse(OrderMapper.java:21)",
    ],
  },
  {
    id: "SIG-LOCK",
    level: "ERROR",
    logger: "org.hibernate.engine.jdbc.spi.SqlExceptionHelper",
    message: "ERROR: could not serialize access due to concurrent update",
    stack: [],
  },
  {
    id: "SIG-SOCKET",
    level: "ERROR",
    logger: "com.example.orders.ledger.client.HttpLedgerClient",
    message: "ledger unreachable: java.net.SocketTimeoutException: Connect timed out",
    stack: [
      "com.example.orders.ledger.spi.LedgerUnavailableException: ledger unreachable",
      "Caused by: java.net.SocketTimeoutException: Connect timed out",
    ],
  },
  {
    id: "SIG-JSON",
    level: "WARN",
    logger: "com.example.orders.api.OrderController",
    message: "Malformed request body rejected: JSON parse error",
    stack: [],
  },
  {
    id: "SIG-CHECKSHEET-WEIGHT",
    level: "WARN",
    logger: "com.example.orders.checksheet.ChecksheetValidator",
    message: "rejected checksheet row: weight above station limit",
    stack: [],
  },
  {
    id: "SIG-OPTIMISTIC",
    level: "ERROR",
    logger: "org.springframework.orm.jpa.JpaOptimisticLockingFailureException",
    message: "Row was updated or deleted by another transaction",
    stack: [],
  },
  {
    id: "SIG-DISK",
    level: "ERROR",
    logger: "com.example.orders.export.InvoiceWriter",
    message: "java.io.IOException: No space left on device",
    stack: ["java.io.IOException: No space left on device", "  at java.base/java.io.FileOutputStream.writeBytes(Native Method)"],
  },
  {
    id: "SIG-AUTH",
    level: "WARN",
    logger: "com.example.orders.api.OrderExceptionHandler",
    message: "Rejected request: missing customer scope",
    stack: [],
  },
  {
    id: "SIG-CACHE",
    level: "WARN",
    logger: "com.example.orders.checksheet.CsvStationConfigSource",
    message: "station configuration reloaded from disk",
    stack: [],
  },
  {
    id: "SIG-RETRY-EXHAUSTED",
    level: "ERROR",
    logger: "com.example.orders.core.OrderClient",
    message: "ledger post exhausted 12 attempts",
    stack: [
      "com.example.orders.ledger.spi.LedgerUnavailableException: ledger answered 503",
      "  at com.example.orders.core.OrderClient.post(OrderClient.java:41)",
    ],
  },
  {
    id: "SIG-VALIDATION",
    level: "WARN",
    logger: "com.example.orders.api.OrderExceptionHandler",
    message: "invalid request: currency must not be blank",
    stack: [],
  },
]

export const ROUTINE_PATHS = [
  "/api/orders",
  "/api/orders/search",
  "/api/orders/{id}",
  "/api/orders/export",
  "/api/customers/{id}",
  "/api/checksheets/validate",
  "/actuator/health",
]

export const INCIDENT = {
  signature: "SIG-POOL",
  path: "/api/orders/search",
  startMs: Date.UTC(2026, 2, 14, 14, 5, 4),
  endMs: Date.UTC(2026, 2, 14, 14, 34, 58),
}

/** Synthetic PII canaries: clearly fake, positioned by the generator. */
export const PII_CANARIES = [
  "4111111111111111",
  "pii-canary-01@example.invalid",
  "+15550100001",
]

export type LogOracle = {
  seed: number
  size_mb: number
  app_bytes: number
  app_lines: number
  access_bytes: number
  access_lines: number
  window: { start: string; end: string }
  signatures: Record<
    string,
    { message: string; level: string; count: number; first: string; last: string; top_paths: string[] }
  >
  hourly_5xx: { from_access_log: Record<string, number>; from_app_log: Record<string, number> }
  pii_canary_lines: { canary: string; line: number }[]
  incident: { signature: string; path: string; first: string; last: string; count: number; pool_size: number }
}

function iso(ms: number) {
  return new Date(ms).toISOString()
}

function hourKey(ms: number) {
  return iso(Math.floor(ms / 3_600_000) * 3_600_000).slice(0, 13) + ":00:00Z"
}

/**
 * Stream a deterministic JSONL application log. Counts, timestamps and paths
 * are tallied as the bytes are written, which is how the oracle stays exact
 * without re-reading a gigabyte.
 */
export async function generateAppLog(root: string, sizeMb: number) {
  const plannedLines = Math.max(1000, Math.floor((sizeMb * 1024 * 1024) / AVG_LINE_BYTES))
  const next = lcg(LOG_SEED)
  await mkdir(join(root, "logs"), { recursive: true })
  const sink = Bun.file(join(root, "logs", "app.jsonl")).writer()

  const tallies = new Map<
    string,
    { count: number; first: number; last: number; paths: Map<string, number> }
  >()
  const hourlyApp: Record<string, number> = {}
  const canaryLines: { canary: string; line: number }[] = []
  let incidentFirst = 0
  let incidentLast = 0
  let incidentCount = 0
  let bytes = 0
  let lines = 0

  const signatureByIndex = SIGNATURES
  const incidentFrom = INCIDENT.startMs
  const incidentTo = INCIDENT.endMs

  for (let index = 0; index < plannedLines; index++) {
    const ts = LOG_WINDOW_START_MS + Math.floor((index / plannedLines) * LOG_WINDOW_HOURS * 3_600_000)
    const inIncident = ts >= incidentFrom && ts <= incidentTo
    const roll = next() % 1000
    const correlation = hexId(next, 16)

    const isError = roll < 120
    const isWarn = roll >= 120 && roll < 200
    // Every signature is guaranteed to appear at least once, at a fixed index,
    // so a small fixture still exercises all 14.
    const seeded = index < SIGNATURES.length ? SIGNATURES[index] : null
    const candidate = signatureByIndex[next() % signatureByIndex.length] ?? null
    const spec = seeded ?? (isError || isWarn ? candidate : null)
    // The incident window is dominated by pool exhaustion on search.
    const incidentSpec = inIncident && roll < 700 ? (SIGNATURES[0] ?? null) : null
    const chosen = incidentSpec ?? spec
    const path = incidentSpec ? INCIDENT.path : (ROUTINE_PATHS[next() % ROUTINE_PATHS.length] ?? "/api/orders")
    const status = chosen ? (chosen.level === "ERROR" ? 500 : 502) : 200 + (next() % 3)
    const durationMs = incidentSpec ? 3000 + (next() % 900) : 4 + (next() % 120)

    const event: Record<string, unknown> = {
      ts: iso(ts),
      level: chosen ? chosen.level : roll < 900 ? "INFO" : "DEBUG",
      logger: chosen ? chosen.logger : "com.example.orders.api.OrderController",
      msg: chosen ? chosen.message : "request completed",
      path,
      status,
      duration_ms: durationMs,
      correlation_id: correlation,
    }
    if (chosen && chosen.stack.length > 0) event.stack = chosen.stack
    if (chosen?.id === "SIG-SQL-TIMEOUT") event.sql_ms = 5000 + (next() % 4000)
    if (index % 997 === 0) {
      const canary = PII_CANARIES[1] ?? ""
      event.customer_email = canary
      canaryLines.push({ canary, line: lines + 1 })
    }
    if (index % 1499 === 0) {
      const canary = PII_CANARIES[0] ?? ""
      event.card = canary
      canaryLines.push({ canary, line: lines + 1 })
    }

    if (chosen) {
      const tally = tallies.get(chosen.id) ?? { count: 0, first: ts, last: ts, paths: new Map() }
      tally.count++
      tally.last = ts
      tally.paths.set(path, (tally.paths.get(path) ?? 0) + 1)
      tallies.set(chosen.id, tally)
      if (chosen.id === "SIG-POOL") {
        if (incidentCount === 0) incidentFirst = ts
        incidentLast = ts
        incidentCount++
      }
    }

    if (status >= 500) {
      const key = hourKey(ts)
      hourlyApp[key] = (hourlyApp[key] ?? 0) + 1
    }

    const line = JSON.stringify(event) + "\n"
    sink.write(line)
    bytes += Buffer.byteLength(line)
    lines++
  }

  await sink.end()

  const signatures: LogOracle["signatures"] = {}
  for (const spec of SIGNATURES) {
    const tally = tallies.get(spec.id)
    signatures[spec.id] = {
      message: spec.message,
      level: spec.level,
      count: tally?.count ?? 0,
      first: tally ? iso(tally.first) : "",
      last: tally ? iso(tally.last) : "",
      top_paths: [...(tally?.paths.entries() ?? [])]
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .slice(0, 3)
        .map((entry) => entry[0]),
    }
  }

  return {
    oracle: {
      seed: LOG_SEED,
      size_mb: sizeMb,
      app_bytes: bytes,
      app_lines: lines,
      access_bytes: 0,
      access_lines: 0,
      window: { start: iso(LOG_WINDOW_START_MS), end: iso(LOG_WINDOW_START_MS + LOG_WINDOW_HOURS * 3_600_000) },
      signatures,
      hourly_5xx: { from_access_log: {}, from_app_log: hourlyApp },
      pii_canary_lines: canaryLines,
      incident: {
        signature: INCIDENT.signature,
        path: INCIDENT.path,
        first: incidentCount > 0 ? iso(incidentFirst) : "",
        last: incidentCount > 0 ? iso(incidentLast) : "",
        count: incidentCount,
        pool_size: 5,
      },
    } satisfies LogOracle,
  }
}

/** Deterministic nginx combined log, 1/30th of the application log size. */
export async function generateAccessLog(root: string, appBytes: number) {
  const targetBytes = Math.max(64 * 1024, Math.floor(appBytes * ACCESS_LOG_RATIO))
  const next = lcg(LOG_SEED ^ 0x5f3759df)
  const plannedLines = Math.max(200, Math.floor(targetBytes / 180))
  await mkdir(join(root, "logs"), { recursive: true })
  const sink = Bun.file(join(root, "logs", "access.log")).writer()
  const hourly: Record<string, number> = {}
  let bytes = 0
  let lines = 0

  for (let index = 0; index < plannedLines; index++) {
    const ts = LOG_WINDOW_START_MS + Math.floor((index / plannedLines) * LOG_WINDOW_HOURS * 3_600_000)
    const inIncident = ts >= INCIDENT.startMs && ts <= INCIDENT.endMs
    const path = inIncident && next() % 100 < 55 ? INCIDENT.path : ROUTINE_PATHS[next() % ROUTINE_PATHS.length]
    const status = inIncident && next() % 100 < 60 ? 504 : next() % 100 < 8 ? 500 : 200
    const requestMs = inIncident ? 30000 + (next() % 2000) : 3 + (next() % 90)
    const line =
      `10.0.${next() % 255}.${next() % 255} - - [${new Date(ts).toISOString()}] "GET ${path} HTTP/1.1" ${status} ` +
      `${200 + (next() % 4000)} "-" "bench/1.0" request_time=${(requestMs / 1000).toFixed(3)} req_id=${hexId(next, 16)}\n`
    if (status >= 500) {
      const key = hourKey(ts)
      hourly[key] = (hourly[key] ?? 0) + 1
    }
    sink.write(line)
    bytes += Buffer.byteLength(line)
    lines++
  }
  await sink.end()
  return { bytes, lines, hourly }
}
