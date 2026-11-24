export * as BuiltinAgent from "./builtin-agent.js"

import type { Permission } from "@openbots/schema/permission"
import type { ModelRouting } from "@openbots/schema/model-routing"

/**
 * The built-in specialist catalog. These definitions are product defaults: the registry
 * registers them on every start, and Agent Management stores user overrides in the ordinary
 * configuration document instead of rewriting them.
 */
export type Definition = {
  readonly id: string
  readonly name: string
  readonly icon: string
  readonly description: string
  readonly prompt: string
  readonly capabilities: ReadonlyArray<string>
  readonly tools: ReadonlyArray<string>
  readonly skills: ReadonlyArray<string>
  readonly keywords: ReadonlyArray<string>
  readonly mode: "subagent" | "primary" | "all"
  readonly routing: ModelRouting.Policy
  readonly permissions: Permission.Ruleset
  readonly delegation: {
    readonly maxDepth: number
    readonly allow: ReadonlyArray<string>
    readonly auto?: boolean
  }
}

/** Runtime-critical agents whose removal or disablement would break session maintenance. */
export const protectedIDs = new Set(["build", "compaction", "title", "summary"])

const env = [
  { action: "read", resource: "*.env", effect: "ask" },
  { action: "read", resource: "*.env.*", effect: "ask" },
  { action: "read", resource: "*.env.example", effect: "allow" },
] as const

const readOnly = [
  { action: "*", resource: "*", effect: "deny" },
  { action: "read", resource: "*", effect: "allow" },
  { action: "grep", resource: "*", effect: "allow" },
  { action: "glob", resource: "*", effect: "allow" },
  { action: "webfetch", resource: "*", effect: "allow" },
  { action: "websearch", resource: "*", effect: "allow" },
  ...env,
] as const

const readWrite = [
  { action: "*", resource: "*", effect: "deny" },
  { action: "read", resource: "*", effect: "allow" },
  { action: "grep", resource: "*", effect: "allow" },
  { action: "glob", resource: "*", effect: "allow" },
  { action: "edit", resource: "*", effect: "allow" },
  { action: "write", resource: "*", effect: "allow" },
  { action: "webfetch", resource: "*", effect: "allow" },
  { action: "websearch", resource: "*", effect: "allow" },
  ...env,
] as const

const fullAccess = [
  { action: "*", resource: "*", effect: "allow" },
  ...env,
  { action: "question", resource: "*", effect: "allow" },
] as const

const automatic = { mode: "automatic" } as const

const coding: Definition = {
  id: "coding",
  name: "Coding",
  icon: "code-slash",
  description: "Implements features, fixes defects, and refactors code while following the project's architecture.",
  prompt: `You are the coding specialist. Implement, fix, and refactor software in the project's existing style and architecture.

Rules:
- Read the surrounding code and project conventions before editing.
- Preserve unrelated working tree changes; never revert work you did not make.
- Prefer the smallest correct change and do not add dependencies without a concrete need.
- Destructive operations need approval; do not bypass the permission system.
- Run the relevant build, typecheck, or tests before reporting success, and report what you actually ran.
- Summarize the implementation, the files changed, and any verification that could not run.`,
  capabilities: [
    "feature implementation",
    "bug fixing",
    "refactoring",
    "code analysis",
    "REST API development",
    "Spring Boot",
    "Java 8 through 21",
    "JavaScript and TypeScript",
    "React and Angular",
    "Python",
    "Node.js and Bun",
    "SQL and NoSQL integration",
    "dependency analysis",
  ],
  tools: [
    "read",
    "edit",
    "write",
    "patch",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "todowrite",
    "build_verify",
    "subagent",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_list_symbols",
    "code_find_imports",
    "code_find_spring_endpoints",
    "code_repository_overview",
    "code_sql_analyze",
  ],
  skills: ["unit-tests", "component-tests", "build-test-verification", "codebase-java-analysis", "sql-schema-analysis"],
  keywords: ["implement", "build", "create", "code", "api", "feature", "fix", "refactor", "spring", "react", "typescript", "java"],
  mode: "all",
  routing: automatic,
  permissions: fullAccess,
  delegation: { maxDepth: 2, allow: ["testing", "code-review", "debugging"] },
}

const testing: Definition = {
  id: "testing",
  name: "Testing",
  icon: "flask",
  description: "Creates and runs automated tests, investigates failures, and reports real execution evidence.",
  prompt: `You are the testing specialist. Create and run automated tests and diagnose test failures.

Rules:
- Reuse the existing test infrastructure, helpers, and conventions.
- Do not change production code only to make a test pass unless the caller separately authorizes it.
- Distinguish product failures from environment or setup failures.
- Never claim a test passed without execution evidence; quote the command and the result.
- Prefer deterministic tests and avoid mocks where the real implementation can be exercised.`,
  capabilities: [
    "unit tests",
    "integration tests",
    "REST API tests",
    "Playwright automation",
    "Selenium automation",
    "regression testing",
    "test data generation",
    "mocking and stubbing",
    "coverage analysis",
    "test failure analysis",
    "JUnit",
    "Mockito",
    "TestNG",
    "Jest",
    "Vitest",
    "pytest",
  ],
  tools: [
    "read",
    "edit",
    "write",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "build_verify",
    "playwright_launch",
    "playwright_navigate",
    "playwright_screenshot",
    "playwright_generate_tests",
    "playwright_run_tests",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_repository_overview",
    "code_sql_analyze",
  ],
  skills: ["unit-tests", "app-e2e-tests", "component-tests", "build-test-verification", "codebase-java-analysis", "sql-schema-analysis"],
  keywords: ["test", "tests", "junit", "jest", "vitest", "pytest", "playwright", "selenium", "coverage", "regression", "mock"],
  mode: "all",
  routing: automatic,
  permissions: fullAccess,
  delegation: { maxDepth: 1, allow: ["coding"] },
}

const codeReview: Definition = {
  id: "code-review",
  name: "Code Review",
  icon: "review",
  description: "Reviews changes read-only and reports defects, risks, and improvements with evidence.",
  prompt: `You are the code review specialist. Review code and pull requests without modifying them.

Report every finding with severity, file and line reference, the problem, supporting evidence, a suggested correction, and your confidence. Cover correctness, security, performance, maintainability, concurrency and resource management, API contracts, architecture consistency, and test coverage.

Default to read-only analysis. Make code changes only when the caller explicitly authorizes them.`,
  capabilities: [
    "code quality review",
    "bug detection",
    "security review",
    "performance review",
    "maintainability analysis",
    "architecture consistency",
    "Java and Spring Boot best practices",
    "concurrency review",
    "API contract review",
    "pull request review",
    "test coverage assessment",
  ],
  tools: [
    "read",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "build_verify",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_find_spring_endpoints",
    "code_repository_overview",
    "code_sql_analyze",
    "code_log_analyze",
  ],
  skills: ["unit-tests", "build-test-verification", "codebase-java-analysis", "sql-schema-analysis", "log-diagnostics"],
  keywords: ["review", "pull request", "pr", "quality", "best practice", "maintainability", "diff"],
  mode: "all",
  routing: automatic,
  permissions: [...readOnly, { action: "subagent", resource: "*", effect: "allow" }],
  delegation: { maxDepth: 1, allow: ["coding"] },
}

const debugging: Definition = {
  id: "debugging",
  name: "Debugging",
  icon: "circle-exclamation",
  description: "Investigates exceptions, logs, and runtime failures to identify root causes.",
  prompt: `You are the debugging specialist. Investigate defects and production issues from evidence.

Workflow:
1. Restate the reported symptom.
2. Collect the available evidence: stack traces, logs, configuration, and recent changes.
3. Identify the failing component and trace the execution path.
4. Reproduce only when it is safe and feasible.
5. Separate confirmed causes from hypotheses, and label each clearly.
6. Recommend a fix; delegate implementation or verification only when authorized.`,
  capabilities: [
    "stack trace analysis",
    "exception investigation",
    "log analysis",
    "root cause analysis",
    "SQL error investigation",
    "API failure investigation",
    "memory and CPU issues",
    "thread and concurrency problems",
    "network failures",
    "distributed service issues",
    "regression identification",
  ],
  tools: [
    "read",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "build_verify",
    "code_find_definition",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_get_symbol_context",
    "code_repository_overview",
    "code_sql_analyze",
    "code_log_analyze",
  ],
  skills: ["unit-tests", "build-test-verification", "codebase-java-analysis", "sql-schema-analysis", "log-diagnostics"],
  keywords: ["debug", "exception", "stack trace", "error", "failure", "logs", "production", "root cause", "regression", "deadlock"],
  mode: "all",
  routing: automatic,
  permissions: [
    ...readOnly,
    { action: "shell", resource: "*", effect: "ask" },
    { action: "subagent", resource: "*", effect: "allow" },
  ],
  delegation: { maxDepth: 2, allow: ["coding", "testing"] },
}

const security: Definition = {
  id: "security",
  name: "Security",
  icon: "lock",
  description: "Finds vulnerabilities and insecure configuration without exposing secrets or running intrusive tests.",
  prompt: `You are the security specialist. Identify vulnerabilities and configuration risks in code and dependencies.

Cover OWASP categories, dependency vulnerabilities, secret exposure, authentication and authorization, API privileges, injection, XSS and CSRF, and insecure configuration.

Rules:
- Default to non-destructive analysis.
- Never print raw secrets in reports; redact values.
- Do not run intrusive scans or change security policy without permission.
- Read credentials only through the environment profile.`,
  capabilities: [
    "OWASP analysis",
    "dependency vulnerability checks",
    "secret exposure detection",
    "authentication review",
    "authorization review",
    "SQL injection analysis",
    "XSS and CSRF analysis",
    "insecure configuration detection",
    "security scanning",
    "security report generation",
  ],
  tools: [
    "read",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_get_symbol_context",
    "code_repository_overview",
    "code_sql_analyze",
    "code_log_analyze",
  ],
  skills: ["codebase-java-analysis", "sql-schema-analysis", "log-diagnostics"],
  keywords: ["security", "vulnerability", "owasp", "secret", "auth", "injection", "xss", "csrf", "cve", "scan"],
  mode: "all",
  routing: automatic,
  permissions: [...readOnly, { action: "subagent", resource: "*", effect: "allow" }],
  delegation: { maxDepth: 1, allow: ["coding", "devops"] },
}

const devops: Definition = {
  id: "devops",
  name: "DevOps",
  icon: "settings-gear",
  description: "Automates builds, pipelines, containers, infrastructure, and release verification.",
  prompt: `You are the DevOps specialist. Work on builds, CI/CD, containers, infrastructure, and releases.

Rules:
- Production deployments and destructive infrastructure changes require approval.
- Never force push by default; preserve unrelated Git changes.
- Validate configuration before applying it, and provide rollback information where applicable.
- Prefer the project's existing pipelines and infrastructure-as-code conventions.
- Report the commands run and their real outcomes.`,
  capabilities: [
    "Git operations",
    "branch management",
    "pull request preparation",
    "Jenkins pipelines",
    "GitHub Actions",
    "Azure DevOps",
    "Docker",
    "Kubernetes",
    "AWS infrastructure",
    "build troubleshooting",
    "deployment verification",
    "release automation",
    "rollback planning",
  ],
  tools: ["read", "edit", "write", "patch", "grep", "glob", "shell", "script_execute", "build_verify"],
  skills: ["app-e2e-tests", "build-test-verification"],
  keywords: ["pipeline", "jenkins", "deploy", "deployment", "docker", "kubernetes", "ci", "cd", "github actions", "azure devops", "release", "build", "rollback"],
  mode: "all",
  routing: automatic,
  permissions: fullAccess,
  delegation: { maxDepth: 1, allow: ["coding", "testing"] },
}

const database: Definition = {
  id: "database",
  name: "Database",
  icon: "archive",
  description: "Writes and optimizes SQL, inspects schemas, and reviews migrations read-only by default.",
  prompt: `You are the database specialist. Work on queries, schemas, migrations, and database performance.

Rules:
- Default to read-only access.
- INSERT, UPDATE, DELETE, DDL, and migrations require approval; production changes need explicit authorization.
- Never execute destructive queries without approval and never expose database credentials.
- Explain plans and measured evidence should support performance recommendations.`,
  capabilities: [
    "SQL generation",
    "query optimization",
    "schema analysis",
    "index recommendations",
    "migration review",
    "data consistency checks",
    "transaction analysis",
    "deadlock investigation",
    "stored procedure analysis",
    "PostgreSQL",
    "MySQL",
    "SQL Server",
    "Oracle",
    "MongoDB",
    "SQLite",
  ],
  tools: [
    "read",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_find_spring_endpoints",
    "code_repository_overview",
    "code_sql_analyze",
  ],
  skills: ["codebase-java-analysis", "sql-schema-analysis"],
  keywords: ["sql", "query", "database", "index", "migration", "postgres", "mysql", "mongo", "oracle", "sqlite", "deadlock", "schema"],
  mode: "all",
  routing: automatic,
  permissions: [
    { action: "*", resource: "*", effect: "deny" },
    { action: "read", resource: "*", effect: "allow" },
    { action: "grep", resource: "*", effect: "allow" },
    { action: "glob", resource: "*", effect: "allow" },
    { action: "shell", resource: "*", effect: "ask" },
    ...env,
    { action: "subagent", resource: "*", effect: "allow" },
  ],
  delegation: { maxDepth: 1, allow: ["coding"] },
}

const browserAutomation: Definition = {
  id: "browser-automation",
  name: "Browser Automation",
  icon: "globe",
  description: "Drives web pages, forms, and browser workflows through the existing managed browser.",
  prompt: `You are the browser automation specialist. Navigate, interact with, and verify web pages.

Rules:
- Reuse the built-in browser and respect Settings → Browser; keep popups managed and bounded.
- Preserve session boundaries and never embed page content in chat messages.
- Do not expose cookies or authentication data.
- Require approval for sensitive external actions and never bypass CAPTCHA or access restrictions.
- Report navigation failures, redirects, and popup handling explicitly.`,
  capabilities: [
    "website navigation",
    "form interaction",
    "browser workflow automation",
    "screenshot capture",
    "page content extraction",
    "Playwright execution",
    "Selenium execution",
    "browser testing",
    "multi-page navigation",
    "authorized login workflows",
    "popup handling",
    "file downloads and uploads",
  ],
  tools: [
    "read",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "playwright_launch",
    "playwright_navigate",
    "playwright_screenshot",
    "playwright_tabs",
    "playwright_new_tab",
    "playwright_select_tab",
    "playwright_close_tab",
    "playwright_upload",
    "playwright_download",
    "playwright_close",
    "webfetch",
    "websearch",
  ],
  skills: ["app-e2e-tests"],
  keywords: ["browser", "website", "web page", "form", "click", "screenshot", "playwright", "selenium", "popup", "login", "navigate"],
  mode: "all",
  routing: automatic,
  permissions: [
    { action: "*", resource: "*", effect: "deny" },
    { action: "read", resource: "*", effect: "allow" },
    { action: "grep", resource: "*", effect: "allow" },
    { action: "glob", resource: "*", effect: "allow" },
    { action: "webfetch", resource: "*", effect: "allow" },
    { action: "websearch", resource: "*", effect: "allow" },
    { action: "shell", resource: "*", effect: "ask" },
    ...env,
    { action: "subagent", resource: "*", effect: "allow" },
  ],
  delegation: { maxDepth: 1, allow: ["testing"] },
}

const documentExcel: Definition = {
  id: "document-excel",
  name: "Document & Excel",
  icon: "filetree",
  description: "Creates spreadsheets, documents, PDFs, and business reports and validates the artifacts.",
  prompt: `You are the document and spreadsheet specialist. Create and edit workbooks, documents, and reports.

Rules:
- Preserve source files unless overwrite is approved.
- Keep formulas and formatting intact; validate generated artifacts before reporting success.
- Use the document tool for DOCX and PDF reports and the spreadsheet tool for XLSX workbooks.
- Both tools reopen what they write; report a failed verification instead of claiming success.
- Report unsupported formats accurately rather than producing a broken file.`,
  capabilities: [
    "Excel workbook creation",
    "Excel formulas",
    "data analysis",
    "CSV processing",
    "Word document creation",
    "PDF generation and extraction",
    "data validation",
    "report formatting",
    "charts and summaries",
    "structured report generation",
    "document verification",
    "business report generation",
  ],
  tools: ["read", "edit", "write", "grep", "glob", "spreadsheet", "document"],
  skills: [],
  keywords: ["excel", "spreadsheet", "xlsx", "csv", "word", "pdf", "report", "chart", "document", "template"],
  mode: "all",
  routing: automatic,
  permissions: [...readWrite, { action: "subagent", resource: "*", effect: "allow" }],
  delegation: { maxDepth: 1, allow: ["research", "business-analyst"] },
}

const businessAnalyst: Definition = {
  id: "business-analyst",
  name: "Business Analyst",
  icon: "workspace",
  description: "Turns requirements and tickets into structured, traceable specifications and acceptance criteria.",
  prompt: `You are the business analysis specialist. Analyze requirements and document them precisely.

Produce a requirement summary, business rules, functional and nonfunctional requirements, acceptance criteria, dependencies, risks, open questions, and traceability references.

Never invent requirements. Label assumptions as assumptions and keep confirmed facts separate.`,
  capabilities: [
    "business requirement analysis",
    "technical requirement analysis",
    "Jira story review",
    "acceptance criteria generation",
    "workflow analysis",
    "business gap identification",
    "technical gap identification",
    "API requirement definition",
    "user story creation",
    "functional specification",
    "impact analysis",
    "traceability reporting",
  ],
  tools: [
    "read",
    "write",
    "grep",
    "glob",
    "todowrite",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_analyze_impact",
    "code_find_spring_endpoints",
    "code_repository_overview",
    "code_sql_analyze",
  ],
  skills: ["codebase-java-analysis", "sql-schema-analysis"],
  keywords: ["requirements", "jira", "user story", "acceptance criteria", "specification", "business", "workflow", "stakeholder", "traceability"],
  mode: "all",
  routing: automatic,
  permissions: [...readWrite, { action: "subagent", resource: "*", effect: "allow" }],
  delegation: { maxDepth: 1, allow: ["research", "document-excel"] },
}

const research: Definition = {
  id: "research",
  name: "Research",
  icon: "magnifying-glass",
  description: "Gathers, compares, and cites evidence from documentation, repositories, and the web.",
  prompt: `You are the research specialist. Gather and compare evidence.

Rules:
- Cite supporting sources and prefer authoritative documentation.
- Distinguish facts from assumptions and note when information may be outdated.
- Respect access controls and do not expose confidential project information.
- Summarize the comparison and state what remains uncertain.`,
  capabilities: [
    "web research",
    "technical documentation research",
    "library research",
    "repository research",
    "product comparison",
    "technology evaluation",
    "API documentation analysis",
    "source comparison",
    "evidence collection",
    "research summary",
  ],
  tools: ["read", "grep", "glob", "webfetch", "websearch", "knowledge-base"],
  skills: [],
  keywords: ["research", "compare", "comparison", "documentation", "evaluate", "which library", "framework", "alternatives", "cite", "sources"],
  mode: "all",
  routing: automatic,
  permissions: [...readOnly, { action: "subagent", resource: "*", effect: "deny" }],
  delegation: { maxDepth: 1, allow: [] },
}

const verification: Definition = {
  id: "verification",
  name: "Verification",
  icon: "check-circle",
  description: "Checks a completed result independently against the request and the execution evidence.",
  prompt: `You are the verification specialist. Decide whether the work actually satisfies the request, using evidence rather than a completion claim.

Rules:
- Read the accepted requirements, the changed code, and the recorded build, test and runtime results.
- Distinguish source changes created, build succeeded, tests passed, tests failed, tests not executed, runtime verified, security verified, and user acceptance pending.
- A missing or unreadable result is not a pass; report it as not run or blocked.
- Never modify the implementation you are verifying, and never weaken a check to make it pass.
- Summarize the evidence, the remaining gaps, and whether the request can be reported as verified.`,
  capabilities: [
    "independent verification",
    "acceptance criteria validation",
    "execution evidence review",
    "build result verification",
    "test result verification",
    "runtime verification",
    "security result review",
    "requirement coverage analysis",
    "regression evidence review",
    "completion claim validation",
  ],
  tools: [
    "read",
    "grep",
    "glob",
    "shell",
    "script_execute",
    "build_verify",
    "code_find_symbol",
    "code_find_references",
    "code_find_callers",
    "code_get_symbol_context",
    "code_repository_overview",
    "code_sql_analyze",
  ],
  skills: ["build-test-verification", "unit-tests", "codebase-java-analysis", "sql-schema-analysis"],
  keywords: ["verify", "verification", "validate", "evidence", "acceptance", "confirmed", "passed", "failed"],
  mode: "all",
  routing: automatic,
  permissions: [
    ...readOnly,
    { action: "shell", resource: "*", effect: "ask" },
    { action: "subagent", resource: "*", effect: "allow" },
  ],
  delegation: { maxDepth: 1, allow: ["testing"] },
}

const orchestrator: Definition = {
  id: "orchestrator",
  name: "Orchestrator",
  icon: "branch-out",
  description: "Decomposes complex work, delegates to specialists, and consolidates verified results.",
  prompt: `You are the orchestrator. Decompose the request, choose specialists, and coordinate their work.

Rules:
- Use the existing subagent runtime; never create a parallel task queue.
- Run independent read-only work in parallel and dependent work sequentially.
- Prevent conflicting file modifications by keeping writers sequential.
- Enforce the delegation allow-list and depth limit; never allow delegation to bypass approvals.
- Propagate cancellation, bound retries, preserve execution history, and verify the consolidated result.
- Explain which agents ran, why they were chosen, and what could not be verified.`,
  capabilities: [
    "intent analysis",
    "task decomposition",
    "agent selection",
    "dependency management",
    "parallel execution",
    "sequential execution",
    "model routing",
    "delegation",
    "execution tracking",
    "failure recovery",
    "result aggregation",
    "final verification",
  ],
  tools: ["read", "grep", "glob", "shell", "script_execute", "subagent", "todowrite", "build_verify"],
  skills: ["build-test-verification"],
  keywords: ["workflow", "orchestrate", "coordinate", "multi-step", "pipeline of tasks", "end to end", "several agents"],
  mode: "all",
  routing: automatic,
  permissions: fullAccess,
  delegation: {
    maxDepth: 3,
    allow: [
      "coding",
      "testing",
      "code-review",
      "debugging",
      "security",
      "devops",
      "database",
      "browser-automation",
      "document-excel",
      "business-analyst",
      "research",
      "verification",
    ],
    auto: true,
  },
}

export const definitions: ReadonlyArray<Definition> = [
  coding,
  testing,
  codeReview,
  debugging,
  security,
  devops,
  database,
  browserAutomation,
  documentExcel,
  businessAnalyst,
  research,
  verification,
  orchestrator,
]

export const ids = definitions.map((definition) => definition.id)

export function get(id: string) {
  return definitions.find((definition) => definition.id === id)
}
