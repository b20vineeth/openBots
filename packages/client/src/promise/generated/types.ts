export type JsonValue = null | boolean | number | string | Array<JsonValue> | { [key: string]: JsonValue }

export type ServerInfo = {
  version: string
  pid: number
  urls: Array<string>
  paths: { tmp: string }
  capabilities?: { persistentPty?: boolean | undefined } | undefined
  credentials?: { protected: boolean; reason?: string | undefined } | undefined
}

export type PairingCode = { code: string; expires_in: number }

export type PairingSession = { token: string }

export type AbsolutePath = string

export type ProjectID = string

export type AgentID = string

export type ProviderID = string

export type ProviderCompaction = { type: "summary" } | { type: "native" }

export type ProviderTransport = "http" | "websocket"

export type ProviderEncoding = "zstd" | "gzip" | "none"

export type AgentColor = string

export type PermissionEffect = "allow" | "deny" | "ask"

export type AgentDelegation = { maxDepth?: number; allow?: Array<string>; auto?: boolean }

export type AgentOrigin = {
  kind: "builtin" | "config" | "markdown" | "external"
  scope?: "global" | "project"
  path?: string
}

export type MoneyUSD = number

export type TokenUsageInfo = {
  input: number
  output: number
  reasoning: number
  cache: { read: number; write: number }
}

export type PluginSource =
  | { type: "builtin" }
  | { type: "package"; target: string; version?: string; outdated?: true; updating?: true }
  | { type: "local"; path: string }
  | { type: "sdk" }

export type PluginFeatures = { server?: true; tui?: true; rpc?: true }

export type PluginState =
  | { status: "active" }
  | { status: "failed"; error: string; ref?: string }
  | { status: "disabled" }

export type PluginManagement = {
  enable: boolean
  disable: boolean
  configure: boolean
  uninstall: boolean
  update: boolean
}

export type ExtensionApprovalStatus = "pending" | "approved" | "denied" | "cancelled" | "expired" | "consumed"

export type ExtensionApprovalOperation = "install" | "update" | "uninstall" | "enable" | "disable" | "configure"

export type ExtensionApprovalKind = "plugin" | "skill" | "mcp"

export type ExtensionApprovalScope = { type: "global" } | { type: "project"; projectID: string }

export type ExtensionApprovalEvent =
  | "installation.requested"
  | "approval.requested"
  | "approval.granted"
  | "approval.denied"
  | "approval.expired"
  | "approval.cancelled"
  | "approval.consumed"
  | "installation.started"
  | "installation.completed"
  | "installation.failed"
  | "permissions.changed"
  | "update.requested"
  | "extension.enabled"
  | "extension.disabled"
  | "extension.removed"
  | "access.denied"

export type SessionID = string

export type SessionMessageID = string

export type ProjectV2ID = string

export type RelativePath = string

export type SessionMetadata = { [x: string]: JsonValue }

export type SnapshotID = string

export type FileDiffInfo = {
  file: string
  patch: string
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
}

export type SessionsCursor = string

export type SessionStatsToolTotals = { calls: number; succeeded: number; failed: number; unfinished: number }

export type SessionStatsToolUsage = {
  name: string
  calls: number
  succeeded: number
  failed: number
  unfinished: number
  durationP50?: number
}

export type SessionStatsActivity = { date: string; steps: number }

export type PromptBase64 = string

export type PromptFileSource = { type: "inline" } | { type: "uri"; uri: string }

export type PromptMention = { start: number; end: number; text: string }

export type SkillID = string

export type SkillName = string

export type QuoteMessageID = string

export type QuoteRole = "user" | "assistant"

export type ShellID = string

export type SessionMessageNative = { [x: string]: JsonValue }

export type SessionMessageToolStateStreaming = { status: "streaming"; input: string }

export type SessionMessageToolStateRunning = {
  status: "running"
  input: { [x: string]: JsonValue }
  metadata: { [x: string]: JsonValue }
}

export type ToolTextContent = { type: "text"; text: string }

export type ToolFileContent = { type: "file"; uri: string; mime: string; name?: string | null }

export type SessionStructuredError = {
  type: string
  message: string
  status?: number
  response?: { body: string }
  retryAfterMs?: number
}

export type SessionActive = { type: "running" }

export type SessionInboxDelivery = "steer" | "queue"

export type SessionInboxSyntheticPayload = { text: string; description?: string; metadata?: { [x: string]: JsonValue } }

export type SessionInboxCompactionPayload = {}

export type InstructionEntryKey = string

export type SessionGenerateResponse = { data: { text: string } }

export type EventID = string

export type EventSeq = number

export type WorkspaceID = string

export type InstructionKey = string

export type InstructionHash = string

export type SessionInboxSyntheticPayload1 = { text: string; description?: string; metadata?: { [x: string]: any } }

export type TaskPlanID = string

export type TaskPlanTaskID = string

export type TaskPlanType = "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"

export type TaskPlanStatus =
  | "pending"
  | "ready"
  | "waiting"
  | "waiting_for_approval"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "skipped"
  | "interrupted"

export type TaskPlanAccess = "none" | "read" | "write"

export type TaskPlanCost = { steps: number; tokens: number }

export type TaskResultStatus = "completed" | "failed" | "cancelled" | "skipped" | "interrupted"

export type TaskResultEvidence = {
  kind: "session" | "file" | "command" | "unit_test" | "url" | "e2e_test" | "browser"
  reference: string
  note?: string
  status?: "recorded" | "failed" | "not_run"
}

export type TaskPlanControl = "pause" | "resume" | "retry" | "cancel" | "skip" | "approve" | "deny"

export type TaskPlanRevisionPriority = number

export type SessionMessageNative1 = { [x: string]: any }

export type ToolFileContent1 = { type: "file"; uri: string; mime: string; name?: string | undefined }

export type SessionMessageToolStateRunning1 = {
  status: "running"
  input: { [x: string]: any }
  metadata: { [x: string]: JsonValue }
}

export type SessionInterruptResponse = { interrupted: boolean }

export type TaskPlanPlanStatus = "pending" | "completed" | "failed" | "cancelled"

export type TaskPlanIssueCode =
  | "empty-plan"
  | "too-many-tasks"
  | "duplicate-task"
  | "self-dependency"
  | "unknown-dependency"
  | "cyclic-dependency"
  | "unknown-agent"

export type TaskHistoryVerificationStatus =
  | "not_required"
  | "pending"
  | "running"
  | "passed"
  | "failed"
  | "blocked"
  | "not_run"

export type TaskHistoryTimelineKind =
  | "plan_created"
  | "plan_revised"
  | "plan_completed"
  | "task_created"
  | "task_ready"
  | "task_started"
  | "task_waiting"
  | "approval_requested"
  | "approval_granted"
  | "approval_denied"
  | "task_paused"
  | "task_resumed"
  | "task_retried"
  | "task_skipped"
  | "task_cancelled"
  | "task_failed"
  | "task_completed"
  | "task_interrupted"
  | "control"

export type TaskHistoryEvidenceType =
  | "file_changed"
  | "file_created"
  | "command"
  | "unit_test"
  | "integration_test"
  | "e2e_test"
  | "browser"
  | "git_commit"
  | "git_push"
  | "git_merge"
  | "pull_request"
  | "ci"
  | "api"
  | "migration"
  | "security"
  | "screenshot"
  | "subagent"
  | "session"

export type TaskHistoryEvidenceStatus = "recorded" | "verified" | "failed" | "not_run"

export type TaskHistoryDecision = "GO" | "PARTIAL" | "BLOCKED" | "NO-GO" | "CANCELLED"

export type TaskHistoryGitStepName =
  | "implementation"
  | "tests"
  | "commit"
  | "push"
  | "pull_request"
  | "ci"
  | "approvals"
  | "merge"
  | "remote_main"
  | "post_merge"

export type TaskHistoryStepState = "pass" | "fail" | "blocked" | "not_run"

export type TaskVerificationStatus = "not_run" | "running" | "passed" | "failed" | "blocked" | "not_applicable"

export type TaskVerificationCoverage = { total: number; verified: number; failed: number; not_run: number }

export type TaskVerificationDecision = "verified" | "partially_verified" | "failed" | "blocked" | "cancelled"

export type InvestigationCategory =
  | "compilation"
  | "test_assertion"
  | "dependency"
  | "configuration"
  | "runtime"
  | "network"
  | "auth"
  | "database"
  | "resource"
  | "timeout"
  | "filesystem"
  | "git"
  | "tool"
  | "environment"
  | "unknown"

export type InvestigationStatus =
  | "open"
  | "fix_proposed"
  | "fix_applied"
  | "fix_verified"
  | "fix_failed"
  | "blocked"
  | "cancelled"

export type InvestigationConfidence = "low" | "medium" | "high"

export type InvestigationReproductionStatus = "not_run" | "blocked" | "reproduced" | "not_reproduced"

export type InvestigationProposal = {
  files: Array<string>
  change: string
  expected: string
  risks: Array<string>
  verification: Array<string>
  permissions: Array<string>
}

export type InvestigationCorrection = {
  attempt: number
  action: string
  status: "requested" | "applied" | "failed" | "blocked"
  detail?: string
}

export type ReplayCheckpointKind =
  | "plan_created"
  | "task_started"
  | "task_completed"
  | "task_failed"
  | "task_stopped"
  | "task_retried"
  | "verification"
  | "approval"

export type ReplayFingerprint = {
  head: string
  branch: string
  dirty: boolean
  paths: Array<string>
  attempt?: number
  config?: string
  toolVersion?: string
  digest: string
}

export type ReplayEligibility =
  | "restart_eligible"
  | "requires_approval"
  | "workspace_mismatch"
  | "external_state_unverified"
  | "unsupported"
  | "blocked"

export type ReplayLineage = {
  executionID: string
  attempt: number
  parentExecutionID?: string
  checkpointID?: string
  createdAt: number
  status: string
}

export type ReplayEventType =
  | "execution_started"
  | "execution_completed"
  | "task_created"
  | "task_started"
  | "task_retried"
  | "task_resumed"
  | "task_completed"
  | "task_failed"
  | "task_stopped"
  | "agent_delegated"
  | "tool_invoked"
  | "tool_completed"
  | "tool_failed"
  | "approval_requested"
  | "approval_granted"
  | "approval_denied"
  | "checkpoint_created"
  | "verification_completed"
  | "investigation_completed"
  | "execution_failed"
  | "execution_cancelled"
  | "execution_interrupted"

export type ReplayWindow = {
  start: number
  end: number
  total: number
  hasPrevious: boolean
  hasNext: boolean
  selected?: number
}

export type ReplayIntegrity = {
  schemaVersion: number
  duplicateEvents: Array<string>
  outOfOrder: boolean
  corrupt: boolean
  issues: Array<string>
}

export type ReplayComparison = { metric: string; left: string; right: string }

export type TaskHistoryFormat = "markdown" | "json"

export type FormID = string

export type FormMetadata = { [x: string]: JsonValue }

export type FormWhen = {
  key: string
  op: "eq" | "neq"
  value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
}

export type FormOption = { value: string; label: string; description?: string }

export type FormExternalField = { key: string; type: "external"; url: string; title?: string; description?: string }

export type FormValue = string | number | "Infinity" | "-Infinity" | "NaN" | boolean | Array<string>

export type ModelReasoningField = "reasoning" | "reasoning_content" | "reasoning_text" | (string & {})

export type ModelMaxTokensField = "max_completion_tokens" | "max_tokens"

export type ModelCacheFormat = "anthropic" | "alibaba"

export type ModelCapabilities = { tools: boolean; input: Array<string>; output: Array<string>; temperature?: boolean }

export type MoneyUSDPerMillionTokens = number

export type GenerateTextResponse = { data: { text: string } }

export type VoiceTransportType = "webrtc" | "websocket"

export type VoiceWebRTCTransport = { type: "webrtc"; sdp: string }

export type VoiceWebSocketTransport = { type: "websocket"; url: string; token: string; expiresAt: number }

export type IntegrationID = string

export type ProviderHealthStatus = "configured" | "available" | "unavailable" | "authentication_required" | "unknown"

export type IntegrationMethodID = string

export type IntegrationEnvMethod = { type: "env"; names: Array<string> }

export type CredentialID = string

export type ConnectionStatus = { status: "needs_auth"; message: string; url?: string }

export type IntegrationAttemptID = string

export type IntegrationAttemptStatus =
  | { status: "pending"; time: { created: number; expires: number } }
  | { status: "complete"; time: { created: number; expires: number } }
  | { status: "failed"; message: string; time: { created: number; expires: number } }
  | { status: "expired"; time: { created: number; expires: number } }

export type IntegrationCommandAttemptStatus =
  | {
      status: "pending"
      message?: string
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }
  | {
      status: "complete"
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }
  | {
      status: "failed"
      message: string
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }
  | {
      status: "expired"
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }

export type McpStatusConnected = { status: "connected" }

export type McpStatusPending = { status: "pending" }

export type McpStatusDisabled = { status: "disabled" }

export type McpStatusFailed = { status: "failed"; error: string }

export type McpStatusNeedsAuth = { status: "needs_auth"; error: string }

export type McpToolParameter = { name: string; type: string; required: boolean; description?: string }

export type McpResource = { server: string; name: string; uri: string; description?: string; mimeType?: string }

export type McpResourceTemplate = {
  server: string
  name: string
  uriTemplate: string
  description?: string
  mimeType?: string
}

export type PtyTicketConnectToken = { ticket: string; expires_in: number }

export type CredentialKey = { type: "key"; key: string; metadata?: { [x: string]: JsonValue } }

export type EnvironmentVariableID = string

export type EnvironmentKey = string

export type EnvironmentVariableType =
  | "text"
  | "password"
  | "api_key"
  | "token"
  | "secret"
  | "json"
  | "boolean"
  | "number"

export type EnvironmentScope = "global" | "project"

export type EnvironmentProfile = string

export type EnvironmentIntegration = string

export type EnvironmentImportAction = "created" | "updated" | "skipped" | "failed"

export type EnvironmentRevealOutput2 = { value: string }

export type ScheduleID = string

export type ScheduleKind = "once" | "interval" | "cron"

export type ScheduleRunID = string

export type ScheduleRunTrigger = "scheduled" | "manual" | "retry"

export type ScheduleRunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted" | "missed"

export type ScheduleHealth = {
  pid: number
  startedAt: number
  heartbeatAt: number | null
  tickCount: number
  pending: number
  active: number
  schedules: number
}

export type KnowledgeID = string

export type KnowledgeContentType =
  | "text"
  | "markdown"
  | "code"
  | "url"
  | "technical"
  | "instruction"
  | "troubleshooting"
  | "api"
  | "credential-reference"

export type KnowledgeScope = "global" | "project"

export type KnowledgeSource = "manual" | "chat" | "selection" | "import"

export type KnowledgeSensitivity = "normal" | "sensitive"

export type KnowledgeSearchSource = "note" | "document"

export type KnowledgeStats = { notes: number; documents: number; chunks: number; failed: number }

export type KnowledgeFileKind = "pdf" | "docx" | "txt" | "markdown" | "xlsx" | "csv"

export type KnowledgeChunk = { index: number; text: string; offset: number }

export type KnowledgeIndexState = "pending" | "indexed" | "failed"

export type CliAttemptID = string

export type CliAttemptStatus =
  | {
      status: "pending"
      message?: string
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }
  | {
      status: "complete"
      message?: string
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }
  | {
      status: "failed"
      message: string
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }
  | {
      status: "expired"
      message?: string
      time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
    }

export type CatalogSource = { id: string; name: string; url: string; official: boolean }

export type CatalogType = "plugin" | "skill" | "mcp" | "utcp"

export type CatalogPublisher = { id: string; name: string; verified: boolean }

export type CatalogRepository = { url: string; tag: string; commit: string; manifestPath: string; digest: string }

export type CatalogPlatform = "win32" | "darwin" | "linux"

export type CatalogStatus = { enabled: boolean; revoked: boolean; revokedReason?: string }

export type CatalogCompatibilityStatus =
  | "compatible"
  | "incompatible-version"
  | "unsupported-platform"
  | "revoked"
  | "disabled"
  | "unknown"

export type CatalogValidation = "valid" | "invalid" | "absent"

export type CatalogErrorCode =
  | "INVALID_SOURCE"
  | "UNAVAILABLE"
  | "TIMEOUT"
  | "RESPONSE_TOO_LARGE"
  | "HTTP_ERROR"
  | "INVALID_CATALOG"
  | "DUPLICATE_IDENTITY"
  | "CACHE_UNAVAILABLE"

export type ProjectVcs = string

export type ProjectIcon = { url?: string; override?: string; color?: string }

export type ProjectCommands = { start?: string }

export type ProjectTime = { created: number; updated: number; active: number; archived?: number }

export type ProjectV2Time = { created: number; updated: number; active: number; archived?: number }

export type PermissionApprovalMode = "ask" | "allow" | "custom"

export type PermissionCategoryPermission = "ask" | "allow" | "deny"

export type PermissionAuditID = string

export type PermissionCriticalCategory =
  | "file_delete"
  | "folder_delete"
  | "bulk_delete"
  | "sensitive_overwrite"
  | "destructive_git"
  | "destructive_shell"
  | "database_change"
  | "project_worktree_delete"
  | "mcp_operation"
  | "external_cli_operation"
  | "browser_action"
  | "security_credential_change"
  | "extension.install"
  | "extension.uninstall"
  | "extension.update"
  | "extension.source"
  | "extension.execute"
  | "extension.dependencies"
  | "extension.credentials"
  | "extension.submodules"

export type SandboxCapability =
  | "filesystem.read"
  | "filesystem.write"
  | "filesystem.delete"
  | "shell.execute"
  | "network.public"
  | "network.private"
  | "mcp.execute"
  | "plugin.execute"
  | "external-cli.execute"
  | "credential.use"
  | "git.write"
  | "git.destructive"

export type SandboxEnforcement = "policy" | "os" | "unavailable"

export type PermissionAuditDecision = "approval_required" | "allowed" | "denied" | "cancelled" | "expired" | "blocked"

export type PermissionAuditExecutionStatus = "not_started" | "running" | "completed" | "failed" | "unknown"

export type PermissionAuditReasonCode =
  | "approval_requested"
  | "user_approved"
  | "user_denied"
  | "user_denied_with_feedback"
  | "approval_expired"
  | "approval_cancelled"
  | "policy_allowed"
  | "saved_approval"
  | "policy_denied"
  | "explicit_deny"
  | "changed_after_approval"
  | "policy_changed"
  | "session_unavailable"
  | "mode_denied"
  | "policy_denied"
  | "approval_required"
  | "elevation_required"
  | "missing_scope"
  | "unknown_capability"
  | "isolation_unsupported"
  | "invalid_policy"

export type PermissionID = string

export type PermissionSource = { type: "tool"; messageID: string; id: string }

export type PermissionSavedID = string

export type CommandInfo = { name: string; description?: string }

export type SkillOrigin = "builtin" | "global" | "project" | "external"

export type SkillContent = { content: string; revision: string }

export type SkillExportResult = { name: string; location: string; files: number }

export type SkillImportInstalled = { description?: string | undefined; content: string; files: Array<string> }

export type SkillImportInstalledSkill = { name: string; location: string }

export type RpcOutput = { output?: any }

export type PermissionReply = "once" | "always" | "reject"

export type PtyID = string

export type FormMetadata1 = { [x: string]: any }

export type FormWhen1 = { key: string; op: "eq" | "neq"; value: string | number | boolean }

export type FormValue1 = string | number | boolean | Array<string>

export type SessionStatus =
  | { type: "idle" }
  | {
      type: "retry"
      attempt: number
      message: string
      action?: { reason: string; provider: string; title: string; message: string; label: string; link?: string }
      next: number
    }
  | { type: "busy" }

export type PersistentPtyHandoff = { directory: string; instanceID: string; ticket: string; expiresAt: number }

export type TaskID = string

export type TaskType = "conversation" | "subagent" | "shell" | "terminal"

export type TaskState = "queued" | "running" | "completed" | "failed" | "cancelled" | "unknown"

export type TaskProgress = { kind: "step" | "tool" | "queued"; label: string; at: number }

export type TaskError = { type: string; message: string; redacted: boolean }

export type TaskActions = { open: boolean; cancel: boolean }

export type RequirementState =
  | "not_required"
  | "analysis_pending"
  | "clarification_required"
  | "awaiting_user"
  | "partially_answered"
  | "ready_for_review"
  | "approved"
  | "superseded"
  | "cancelled"

export type RequirementClassification =
  | "clear"
  | "minor_ambiguity"
  | "missing_information"
  | "conflicting"
  | "high_risk"
  | "analysis_only"
  | "informational"

export type RequirementReadiness = "READY" | "READY_WITH_ASSUMPTIONS" | "CLARIFICATION_REQUIRED" | "BLOCKED"

export type RequirementOrigin = "explicit" | "project" | "proposed"

export type RequirementConstraintKind =
  | "read_only"
  | "modifies_files"
  | "requires_auth"
  | "public_access"
  | "local_only"
  | "cloud_required"
  | "offline_only"
  | "network_required"

export type RequirementAssumptionSource = "user" | "project" | "default" | "unverified"

export type RequirementCriterion = {
  id: string
  requirementID: string
  given: string
  when: string
  then: string
  stale?: boolean
}

export type RequirementChoice = { value: string; label: string; recommended?: boolean }

export type RequirementDecision = { questionID: string; answer: string; decidedAt: number }

export type RequirementReason = { kind: string; detail: string }

export type ReferenceGitSource = { type: "git"; repository: string; branch?: string }

export type VcsBranch = { current?: string; default?: string }

export type VcsBase = { name: string; ref: string; source: "reflog" | "default" }

export type VcsFileStatus = {
  file: string
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
}

export type VcsBranchList = Array<string>

export type DebugProcessTableEntry = {
  pid: number
  parentPid: number
  name: string
  startTime: number | null
  workingSetBytes: number | null
  privateBytes: number | null
  detail: string | null
}

export type WebSearchID = string

export type WebSearchResult = { url: string; title?: string; content?: string; time: { published?: number } }

export type McpProtocol = "legacy" | "auto" | "2026-07-28"

export type ConfigWorktree = { directory: string }

export type ConfigModelReasoning =
  | { supported: false }
  | { supported: true; toggle?: boolean; effort?: Array<string>; budget?: { min?: number; max?: number } }

export type ConfigShellOption = { path: string; name: string; acceptable: boolean }

export type LocationPublicRef = { directory: AbsolutePath }

export type FileSystemWrite = { path: AbsolutePath }

export type ReferenceLocalSource = { type: "local"; path: AbsolutePath }

export type WorktreeDirectory = { directory: AbsolutePath; strategy?: string }

export type WorktreeInfo = { directory: AbsolutePath }

export type LocationPublicInfo = {
  directory: AbsolutePath
  project: { id: ProjectID; directory: AbsolutePath; canonical: AbsolutePath }
}

export type ModelRef = { id: string; providerID: ProviderID; variant?: string }

export type ProviderSettings = {
  timeout?: number | false
  headerTimeout?: number | false
  chunkTimeout?: number | false
  compaction?: ProviderCompaction
  transport?: ProviderTransport
  encoding?: ProviderEncoding
} & { [x: string]: any }

export type ModelSettings = { compaction?: ProviderCompaction; encoding?: ProviderEncoding } & { [x: string]: any }

export type ConfigProviderSettings = {
  timeout?: number | false
  headerTimeout?: number | false
  chunkTimeout?: number | false
  compaction?: ProviderCompaction
  transport?: ProviderTransport
  encoding?: ProviderEncoding
} & { [x: string]: JsonValue | null }

export type ConfigModelSettings = { compaction?: ProviderCompaction; encoding?: ProviderEncoding } & {
  [x: string]: JsonValue | null
}

export type PermissionRule = { action: string; resource: string; effect: PermissionEffect }

export type PluginPreview = {
  name: string
  version?: string
  publisher?: string
  source: PluginSource
  target: string
  permissions: Array<string>
  warning?: string
}

export type PluginInfo = {
  id?: string
  source: PluginSource
  features: PluginFeatures
  state: PluginState
  options?: { [x: string]: JsonValue }
  management?: PluginManagement
}

export type ExtensionApprovalRequest = {
  operation: ExtensionApprovalOperation
  kind: ExtensionApprovalKind
  target: string
  scope: ExtensionApprovalScope
  source: string
  version?: string
  commit?: string
  digest?: string
  permissions: Array<string>
  dependencies: Array<string>
  scripts: Array<string>
  credentials: Array<string>
}

export type ExtensionApprovalAuditEvent = {
  id: string
  event: ExtensionApprovalEvent
  operation?: ExtensionApprovalOperation
  kind?: ExtensionApprovalKind
  target?: string
  projectID?: string
  actor: string
  outcome: string
  detail?: string
  at: number
}

export type SessionForkBoundary =
  | { type: "before"; messageID: SessionMessageID }
  | { type: "through"; messageID: SessionMessageID }

export type SessionMessageAgentSelected = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  type: "agent-switched"
  agent: AgentID
  previous?: AgentID
}

export type SessionMessageSynthetic = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  text: string
  description?: string
  type: "synthetic"
}

export type SessionMessageSystem = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  type: "system"
  text: string
  description?: string
}

export type SessionMessageCompactionRunning = {
  type: "compaction"
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  status: "running"
  reason: "auto" | "manual"
  summary: string
}

export type FileSystemEntry = { path: RelativePath; type: "file" | "directory" }

export type SessionRevert = {
  messageID: SessionMessageID
  partID?: string
  snapshot?: SnapshotID
  files?: Array<FileDiffInfo>
  result?: SnapshotID
}

export type SessionStatsTools =
  | { mode: "none" }
  | { mode: "summary"; totals: SessionStatsToolTotals }
  | { mode: "detail"; totals: SessionStatsToolTotals; usage: Array<SessionStatsToolUsage> }

export type PromptFileAttachment = {
  data: PromptBase64
  mime: string
  source: PromptFileSource
  name?: string
  description?: string
  mention?: PromptMention
}

export type PromptAgentAttachment = { name: string; mention?: PromptMention }

export type ProjectV2SkillAssignment = { id: SkillID; enabled: boolean }

export type PromptSkillAttachment = { id: SkillID; name: SkillName; text?: string; mention?: PromptMention }

export type SessionMessageSkill = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  type: "skill"
  skill: SkillID
  name: SkillName
  text: string
}

export type QuoteResolved = {
  sessionID: SessionID
  messageID: QuoteMessageID
  role: QuoteRole
  text: string
  truncated?: boolean
}

export type SessionMessageShell = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number; completed?: number }
  type: "shell"
  shellID: ShellID
  command: string
  status: "running" | "exited" | "timeout" | "killed"
  exit?: number | "Infinity" | "-Infinity" | "NaN"
  output?: { output: string; cursor: number; size: number; truncated: boolean }
}

export type ShellInfo = {
  id: ShellID
  status: "running" | "exited" | "timeout" | "killed"
  command: string
  cwd: string
  shell: string
  file: string
  pid?: number
  exit?: number
  signal?: string
  metadata: { [x: string]: any }
  time: { started: number; completed?: number }
}

export type ShellInfo1 = {
  id: ShellID
  status: "running" | "exited" | "timeout" | "killed"
  command: string
  cwd: string
  shell: string
  file: string
  pid?: number
  exit?: number
  signal?: string
  metadata: { [x: string]: JsonValue }
  time: { started: number; completed?: number }
}

export type SessionMessageAssistantText = { type: "text"; text: string; native?: SessionMessageNative }

export type SessionMessageAssistantReasoning = {
  type: "reasoning"
  text: string
  native?: SessionMessageNative
  time?: { created: number; completed?: number }
}

export type ToolContent = ToolTextContent | ToolFileContent

export type SessionMessageAssistantRetry = { attempt: number; at: number; error: SessionStructuredError }

export type SessionMessageCompactionFailed = {
  type: "compaction"
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  status: "failed"
  reason: "auto" | "manual"
  error: SessionStructuredError
  cost?: MoneyUSD
  tokens?: TokenUsageInfo
}

export type SessionMessageIdle = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  type: "idle"
  outcome: "succeeded" | "failed" | "interrupted"
  error?: SessionStructuredError
}

export type SessionInboxSynthetic = {
  id: SessionMessageID
  sessionID: SessionID
  time: { created: number }
  type: "synthetic"
  payload: SessionInboxSyntheticPayload
  delivery: SessionInboxDelivery
}

export type SessionInboxCompaction = {
  id: SessionMessageID
  sessionID: SessionID
  time: { created: number }
  type: "compaction"
  payload: SessionInboxCompactionPayload
  delivery: SessionInboxDelivery
}

export type InstructionEntryInfo = { key: InstructionEntryKey; value: JsonValue }

export type InstructionEntrySnapshot = Array<{ key: InstructionEntryKey; value: JsonValue; removed: boolean }>

export type EventLogSynced = { type: "log.synced"; aggregateID: string; seq?: EventSeq }

export type LocationRef = { directory: AbsolutePath; workspaceID?: WorkspaceID }

export type TaskResultConflict = { file: string; task: TaskPlanTaskID }

export type TaskPlanRevisionChange = {
  kind: "added" | "modified" | "removed" | "skipped" | "dependency" | "priority" | "reordered"
  taskID?: TaskPlanTaskID
  detail: string
}

export type TaskVerificationRequirement = {
  planID: TaskPlanID
  id: string
  text: string
  source: "request" | "task"
  taskID?: TaskPlanTaskID
  mandatory: boolean
}

export type TaskVerificationFinding = {
  planID: TaskPlanID
  id: string
  severity: "error" | "warning" | "info"
  requirementID?: string
  taskID?: TaskPlanTaskID
  message: string
  evidence?: string
}

export type TaskVerificationCorrection = {
  planID: TaskPlanID
  attempt: number
  requirementID?: string
  taskID?: TaskPlanTaskID
  action: string
  status: "requested" | "applied" | "failed" | "blocked"
  detail?: string
  at: number
}

export type InvestigationRemediationResponse = {
  accepted: boolean
  investigationID: string
  taskID?: TaskPlanTaskID
  reason: string
  message?: string
}

export type TaskVerificationCorrectionResponse = {
  accepted: boolean
  taskID?: TaskPlanTaskID
  reason: string
  message?: string
}

export type TaskPlanTask = {
  id: TaskPlanTaskID
  parent?: TaskPlanTaskID
  description: string
  objective: string
  type: TaskPlanType
  agent: AgentID
  capabilities: Array<string>
  dependencies: Array<TaskPlanTaskID>
  expectedOutput: string
  acceptance?: string
  priority?: number
  status: TaskPlanStatus
  access: TaskPlanAccess
  cost?: TaskPlanCost
}

export type TaskPlanViewTask = {
  id: TaskPlanTaskID
  description: string
  objective: string
  type: TaskPlanType
  agent: AgentID
  access: TaskPlanAccess
  status: TaskPlanStatus
  dependencies: Array<TaskPlanTaskID>
  attempts: number
  reason?: string
  error?: string
  startedAt?: number
  completedAt?: number
  acceptance?: string
  priority: number
  summary?: string
  evidence: Array<TaskResultEvidence>
  controls: Array<TaskPlanControl>
}

export type TaskPlanViewControlResponse = {
  accepted: boolean
  action: TaskPlanControl
  status?: TaskPlanStatus
  message?: string
}

export type SessionMessageAssistantText1 = { type: "text"; text: string; native?: SessionMessageNative1 }

export type SessionMessageAssistantReasoning1 = {
  type: "reasoning"
  text: string
  native?: SessionMessageNative1
  time?: { created: number; completed?: number }
}

export type ToolContent1 = ToolTextContent | ToolFileContent1

export type TaskPlanIssue = { code: TaskPlanIssueCode; task?: TaskPlanTaskID; message: string }

export type TaskHistoryAttempt = {
  planID: TaskPlanID
  taskID: TaskPlanTaskID
  attempt: number
  agent: AgentID
  status: TaskPlanStatus
  startedAt?: number
  completedAt?: number
  error?: string
  verification: TaskHistoryVerificationStatus
}

export type TaskHistoryVerification = {
  planID: TaskPlanID
  taskID: TaskPlanTaskID
  status: TaskHistoryVerificationStatus
  detail?: string
  evidence: number
}

export type TaskHistoryTimeline = {
  id: number
  planID: TaskPlanID
  taskID?: TaskPlanTaskID
  attempt?: number
  kind: TaskHistoryTimelineKind
  at: number
  initiator: string
  detail?: string
}

export type TaskHistoryEvidence = {
  planID: TaskPlanID
  taskID: TaskPlanTaskID
  attempt?: number
  type: TaskHistoryEvidenceType
  source: string
  reference: string
  status: TaskHistoryEvidenceStatus
  timeCreated: number
}

export type TaskHistoryGitStep = { name: TaskHistoryGitStepName; state: TaskHistoryStepState; detail?: string }

export type TaskVerificationCheck = {
  planID: TaskPlanID
  id: string
  method: string
  requirementID?: string
  taskID?: TaskPlanTaskID
  expected: string
  actual?: string
  status: TaskVerificationStatus
  evidence?: string
  mandatory: boolean
  at: number
  error?: string
}

export type InvestigationSnapshot = {
  sessionID: string
  projectID?: string
  taskID?: TaskPlanTaskID
  attempt?: number
  category: InvestigationCategory
  error: string
  stack?: string
  command?: string
  exitCode?: number | "Infinity" | "-Infinity" | "NaN"
  tool?: string
  agent?: string
  revision?: string
  changedFiles: Array<string>
  checks: Array<{ method: string; status: string; expected: string; actual?: string }>
}

export type InvestigationHypothesis = {
  id: string
  cause: string
  confidence: InvestigationConfidence
  supporting: Array<string>
  contradictory: Array<string>
  checks: Array<string>
}

export type InvestigationReproduction = {
  status: InvestigationReproductionStatus
  command?: string
  reason?: string
  result?: string
}

export type ReplayCheckpoint = {
  schemaVersion: number
  id: string
  sessionID: string
  projectID: string
  planID: string
  taskID?: string
  attempt?: number
  sequence: number
  kind: ReplayCheckpointKind
  status: string
  agent?: string
  at: number
  evidence: Array<string>
  toolRefs: Array<string>
  external: Array<string>
  fingerprint?: ReplayFingerprint
}

export type ReplayPreview = {
  checkpointID: string
  originalAttempt?: number
  eligibility: ReplayEligibility
  reason: string
  completedTasks: number
  rerunTasks: number
  externalActions: number
  mismatch: Array<string>
}

export type ReplayRestartResponse = {
  accepted: boolean
  eligibility: ReplayEligibility
  reason: string
  taskID?: string
  attempt?: number
  message?: string
}

export type ReplayEvent = {
  id: string
  executionID: string
  projectID: string
  sessionID: string
  planID: string
  taskID?: string
  parentTaskID?: string
  agentID?: string
  attempt?: number
  type: ReplayEventType
  sequence: number
  at: number
  status: string
  tool?: string
  inputRef?: string
  outputRef?: string
  duration?: number
  error?: string
  checkpointID?: string
  evidence: Array<string>
  correlationID: string
  messageID?: string
  recorded: boolean
}

export type ReplayFrameComparison = { planID: string; left: string; right: string; rows: Array<ReplayComparison> }

export type TaskHistoryExport = { filename: string; format: TaskHistoryFormat; content: string }

export type FormNumberField = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen>
  type: "number"
  minimum?: number | "Infinity" | "-Infinity" | "NaN"
  maximum?: number | "Infinity" | "-Infinity" | "NaN"
  default?: number | "Infinity" | "-Infinity" | "NaN"
}

export type FormIntegerField = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen>
  type: "integer"
  minimum?: number | "Infinity" | "-Infinity" | "NaN"
  maximum?: number | "Infinity" | "-Infinity" | "NaN"
  default?: number | "Infinity" | "-Infinity" | "NaN"
}

export type FormBooleanField = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen>
  type: "boolean"
  default?: boolean
}

export type FormStringField = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen>
  type: "string"
  format?: "email" | "uri" | "date" | "date-time"
  minLength?: number
  maxLength?: number
  pattern?: string
  placeholder?: string
  default?: string
  options?: Array<FormOption>
  custom?: boolean
}

export type FormMultiselectField = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen>
  type: "multiselect"
  options: Array<FormOption>
  minItems?: number
  maxItems?: number
  custom?: boolean
  default?: Array<string>
}

export type FormAnswer = { [x: string]: FormValue }

export type ModelCompatibility = {
  reasoningField?: ModelReasoningField
  requireReasoning?: boolean
  maxTokensField?: ModelMaxTokensField
  requireFinishReason?: boolean
  requireAssistantAfterTool?: boolean
  supportsPromptCacheKey?: boolean
  streamUsage?: boolean
  cacheFormat?: ModelCacheFormat
  supportsThinkingBlockBinding?: boolean
  supportsEffortUpdates?: boolean
}

export type ProviderCompatibility = {
  reasoningField?: ModelReasoningField
  requireReasoning?: boolean
  maxTokensField?: ModelMaxTokensField
  requireFinishReason?: boolean
  requireAssistantAfterTool?: boolean
  supportsPromptCacheKey?: boolean
  streamUsage?: boolean
  cacheFormat?: ModelCacheFormat
}

export type ModelCost = {
  tier?: { type: "context"; size: number }
  input: MoneyUSDPerMillionTokens
  output: MoneyUSDPerMillionTokens
  cache: { read: MoneyUSDPerMillionTokens; write: MoneyUSDPerMillionTokens }
}

export type VoiceModel = { model: string; provider: string; transports: Array<VoiceTransportType>; available: boolean }

export type VoiceTransport = VoiceWebRTCTransport | VoiceWebSocketTransport

export type ProviderHealthInfo = {
  providerID: ProviderID
  status: ProviderHealthStatus
  checkedAt?: number | undefined
  message?: string | undefined
  latencyMs?: number | undefined
  verified: boolean
}

export type IntegrationCommandMethod = {
  id: IntegrationMethodID
  type: "command"
  label: string
  command: Array<string>
}

export type CredentialOAuth = {
  type: "oauth"
  methodID: IntegrationMethodID
  refresh: string
  access: string
  expires: number
  metadata?: { [x: string]: JsonValue }
}

export type CredentialExternal = {
  type: "external"
  methodID: IntegrationMethodID
  metadata?: { [x: string]: JsonValue }
}

export type ConnectionCredentialInfo = {
  type: "credential"
  id: CredentialID
  label: string
  method: "key" | "oauth" | "external"
  status?: ConnectionStatus
}

export type ConnectionEnvInfo = { type: "env"; name: string; status?: ConnectionStatus }

export type IntegrationAttempt = {
  attemptID: IntegrationAttemptID
  url: string
  instructions: string
  mode: "auto" | "code"
  time: { created: number; expires: number }
}

export type IntegrationCommandAttempt = { attemptID: IntegrationAttemptID; time: { created: number; expires: number } }

export type McpServer = {
  name: string
  status: McpStatusConnected | McpStatusPending | McpStatusDisabled | McpStatusFailed | McpStatusNeedsAuth
  integrationID?: IntegrationID
}

export type McpToolInfo = { name: string; description?: string; parameters: Array<McpToolParameter> }

export type McpResourceCatalog = { resources: Array<McpResource>; templates: Array<McpResourceTemplate> }

export type EnvironmentEntry = {
  id: EnvironmentVariableID
  key: EnvironmentKey
  type: EnvironmentVariableType
  description?: string
  isSecret: boolean
  scope: EnvironmentScope
  projectID?: ProjectV2ID
  profile: EnvironmentProfile
  integration?: EnvironmentIntegration
  value: string | null
  hasValue: boolean
  time: { created: number; updated: number }
}

export type EnvironmentOptionsOutput2 = {
  environments: Array<EnvironmentProfile>
  integrations: Array<EnvironmentIntegration>
}

export type EnvironmentDefaultBinding = { integration: EnvironmentIntegration; environment: EnvironmentProfile }

export type EnvironmentExportVariable = {
  key: EnvironmentKey
  type: EnvironmentVariableType
  description?: string
  isSecret: boolean
  scope: EnvironmentScope
  projectID?: ProjectV2ID
  profile: EnvironmentProfile
  integration?: EnvironmentIntegration
  value: string | null
}

export type EnvironmentImportResult = { key: string; action: EnvironmentImportAction; message?: string }

export type ScheduleRun = {
  id: ScheduleRunID
  scheduleID: ScheduleID
  trigger: ScheduleRunTrigger
  status: ScheduleRunStatus
  slot: number
  attempt: number
  sessionID?: string
  error?: string
  time: { started: number; completed?: number }
}

export type KnowledgeEntry = {
  id: KnowledgeID
  title: string
  content: string
  contentType: KnowledgeContentType
  category?: string
  tags: Array<string>
  scope: KnowledgeScope
  projectID?: ProjectV2ID
  source: KnowledgeSource
  sourceReference?: string
  sensitivity: KnowledgeSensitivity
  credentialID?: CredentialID
  expiresAt?: number
  archived: boolean
  version: number
  time: { created: number; updated: number }
}

export type KnowledgeSearchHit = {
  source: KnowledgeSearchSource
  id: string
  title: string
  snippet: string
  reference: string
  score: number | "Infinity" | "-Infinity" | "NaN"
  projectID?: ProjectV2ID
  sensitivity?: KnowledgeSensitivity
}

export type KnowledgeFile = {
  id: KnowledgeID
  name: string
  kind: KnowledgeFileKind
  size: number
  scope: KnowledgeScope
  projectID?: ProjectV2ID
  text: string
  chunks: Array<KnowledgeChunk>
  index: KnowledgeIndexState
  indexError?: string
  hash?: string
  time: { created: number; updated: number }
}

export type CatalogCompatibility = { openbots: string; platforms: Array<CatalogPlatform> }

export type CatalogFailure = { code: CatalogErrorCode; message: string; detail?: string }

export type Project = {
  id: ProjectID
  canonical: AbsolutePath
  vcs?: ProjectVcs
  name?: string
  icon?: ProjectIcon
  commands?: ProjectCommands
  time: ProjectTime
  sandboxes: Array<string>
}

export type PermissionApprovalCategories = {
  file_delete?: PermissionCategoryPermission | undefined
  folder_delete?: PermissionCategoryPermission | undefined
  bulk_delete?: PermissionCategoryPermission | undefined
  sensitive_overwrite?: PermissionCategoryPermission | undefined
  destructive_git?: PermissionCategoryPermission | undefined
  destructive_shell?: PermissionCategoryPermission | undefined
  database_change?: PermissionCategoryPermission | undefined
  project_worktree_delete?: PermissionCategoryPermission | undefined
  mcp_operation?: PermissionCategoryPermission | undefined
  external_cli_operation?: PermissionCategoryPermission | undefined
  browser_action?: PermissionCategoryPermission | undefined
  security_credential_change?: PermissionCategoryPermission | undefined
  "extension.install"?: PermissionCategoryPermission | undefined
  "extension.uninstall"?: PermissionCategoryPermission | undefined
  "extension.update"?: PermissionCategoryPermission | undefined
  "extension.source"?: PermissionCategoryPermission | undefined
  "extension.execute"?: PermissionCategoryPermission | undefined
  "extension.dependencies"?: PermissionCategoryPermission | undefined
  "extension.credentials"?: PermissionCategoryPermission | undefined
  "extension.submodules"?: PermissionCategoryPermission | undefined
}

export type PermissionAuditInfo = {
  id: PermissionAuditID
  projectID: ProjectID
  sessionID: SessionID
  requestID?: string | null
  toolCallID?: string | null
  action: string
  category?: PermissionCriticalCategory | null
  mode?: PermissionApprovalMode | null
  policyRevision?: number | null
  capability?: SandboxCapability | null
  enforcement?: SandboxEnforcement | null
  sandboxRevision?: number | null
  decision: PermissionAuditDecision
  execution: PermissionAuditExecutionStatus
  reason: PermissionAuditReasonCode
  time: { created: number; updated: number }
}

export type PermissionRequest = {
  id: PermissionID
  sessionID: SessionID
  action: string
  resources: Array<string>
  save?: Array<string>
  metadata?: { [x: string]: JsonValue }
  source?: PermissionSource
  message?: string
}

export type PermissionSavedInfo = {
  id: PermissionSavedID
  projectID: ProjectID
  action: string
  resource: string
  time: { created: number; updated: number }
}

export type SkillInfo = {
  id: SkillID
  name: SkillName
  description?: string
  autoinvoke?: boolean
  path: AbsolutePath
  content: string
  origin?: SkillOrigin | null
  editable?: boolean | null
}

export type SkillImportConflict = {
  kind: "builtin" | "global" | "project" | "external"
  location: string
  replaceable: boolean
  installed?: SkillImportInstalled | undefined
}

export type Pty = {
  id: PtyID
  title: string
  command: string
  args: Array<string>
  cwd: string
  status: "running" | "exited"
  pid: number
  exitCode?: number
}

export type PersistentPtyInfo = {
  id: PtyID
  title: string
  command: string
  args: Array<string>
  cwd: string
  status: "running" | "exited"
  pid: number
  exitCode?: number
  sessionID: SessionID
  foregroundProcess: string | null
  size: { cols: number; rows: number }
  output: { head: number; tail: number }
}

export type PersistentPtyReadResult = {
  ptyID: PtyID
  title: string
  cwd: string
  foregroundProcess: string | null
  screen: { text: string; cols: number; rows: number; cursor: { x: number; y: number } }
}

export type FormStringField1 = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen1>
  type: "string"
  format?: "email" | "uri" | "date" | "date-time"
  minLength?: number
  maxLength?: number
  pattern?: string
  placeholder?: string
  default?: string
  options?: Array<FormOption>
  custom?: boolean
}

export type FormNumberField1 = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen1>
  type: "number"
  minimum?: number
  maximum?: number
  default?: number
}

export type FormIntegerField1 = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen1>
  type: "integer"
  minimum?: number
  maximum?: number
  default?: number
}

export type FormBooleanField1 = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen1>
  type: "boolean"
  default?: boolean
}

export type FormMultiselectField1 = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: Array<FormWhen1>
  type: "multiselect"
  options: Array<FormOption>
  minItems?: number
  maxItems?: number
  custom?: boolean
  default?: Array<string>
}

export type FormAnswer1 = { [x: string]: FormValue1 }

export type TaskTarget =
  | { kind: "session"; sessionID: TaskID }
  | { kind: "shell"; shellID: TaskID }
  | { kind: "terminal"; ptyID: TaskID }

export type RequirementFunctional = { id: string; statement: string; origin: RequirementOrigin }

export type RequirementNonfunctional = { id: string; statement: string; origin: RequirementOrigin; target?: string }

export type RequirementConstraint = { kind: RequirementConstraintKind; statement: string }

export type RequirementAssumption = {
  id: string
  description: string
  source: RequirementAssumptionSource
  affected: Array<string>
  risk: "low" | "medium" | "high"
  validated: boolean
}

export type RequirementPrompt = {
  id: string
  requirementID?: string
  text: string
  reason: string
  choices: Array<RequirementChoice>
  suggestedDefault?: string
  essential: boolean
  affects: Array<string>
}

export type VcsInfo = { provider?: string; branch: VcsBranch }

export type DebugProcessTable = {
  supported: boolean
  reason?: string | undefined
  entries: Array<DebugProcessTableEntry>
}

export type WebSearchProvider = { id: WebSearchID; name: string }

export type ConfigModelCapabilities = {
  tools?: boolean
  input?: Array<string>
  output?: Array<string>
  temperature?: boolean
  reasoning?: ConfigModelReasoning
}

export type SessionMessageLocationSwitched = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  type: "location-switched"
  projectID?: ProjectID
  subpath?: RelativePath
  location: LocationPublicRef
  previous?: { location: LocationPublicRef; projectID?: ProjectID; subpath?: RelativePath } | null
}

export type SessionInboxMovePayload = { projectID: ProjectID; subpath?: RelativePath; location: LocationPublicRef }

export type V2EventRpc = {
  id: EventID
  created: number
  metadata?: { [x: string]: any } | undefined
  type: `${"rpc."}${string}`
  location: LocationPublicRef
  data: { [x: string]: any }
}

export type V2EventServerConnected = {
  id: EventID
  metadata?: { [x: string]: any } | undefined
  location?: LocationPublicRef | undefined
  type: "server.connected"
  data: {}
}

export type ReferenceSource = ReferenceLocalSource | ReferenceGitSource

export type WorktreeList = Array<WorktreeDirectory>

export type ModelRoutingPolicy = {
  mode: "automatic" | "preferred" | "fixed"
  preferred?: ModelRef
  allowProviders?: Array<ProviderID>
  denyProviders?: Array<ProviderID>
  denyModels?: Array<ModelRef>
  requireTools?: boolean
  requireInput?: Array<string>
  minContext?: number
  maxInputCostPerMillionTokens?: number
}

export type AgentHistoryEntry = {
  id: string
  title?: string | null
  model?: ModelRef | null
  created: number | "Infinity" | "-Infinity" | "NaN"
  updated: number | "Infinity" | "-Infinity" | "NaN"
  idle?: number | "Infinity" | "-Infinity" | "NaN" | null
  outcome?: "succeeded" | "failed" | "interrupted" | null
  cost: MoneyUSD
  tokens: TokenUsageInfo
}

export type SessionStatsModelUsage = { model: ModelRef; steps: number; tokens: TokenUsageInfo; cost: MoneyUSD }

export type SessionMessageModelSelected = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  type: "model-switched"
  model: ModelRef
  previous?: ModelRef
}

export type SessionMessageCompactionCompleted = {
  type: "compaction"
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  status: "completed"
  reason: "auto" | "manual"
  model?: ModelRef
  native?: SessionMessageNative
  summary: string
  cost?: MoneyUSD
  tokens?: TokenUsageInfo
}

export type ScheduleInfo = {
  id: ScheduleID
  title: string
  prompt: string
  agent?: AgentID
  model?: ModelRef
  projectID?: ProjectV2ID
  kind: ScheduleKind
  at?: number
  everyMinutes?: number
  cron?: string
  timezone: string
  enabled: boolean
  paused: boolean
  nextRunAt?: number | null
  lastRunAt?: number
  sessionID?: string
  time: { created: number; updated: number }
}

export type ProviderRequest = {
  settings: ProviderSettings
  headers: { [x: string]: string }
  body: { [x: string]: any }
}

export type ModelVariant = {
  id: string
  settings?: ModelSettings
  headers?: { [x: string]: string }
  body?: { [x: string]: any }
}

export type PermissionRuleset = Array<PermissionRule>

export type ExtensionApprovalView = {
  id: string
  status: ExtensionApprovalStatus
  request: ExtensionApprovalRequest
  fingerprint: string
  requestedBy: string
  requestedAt: number
  expiresAt: number
  decidedBy?: string
  decidedAt?: number
  consumedAt?: number
  reason?: string
}

export type SessionRevertUndo = { revert: SessionRevert; result: SnapshotID }

export type SessionMessageUser = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number }
  text: string
  files?: Array<PromptFileAttachment>
  agents?: Array<PromptAgentAttachment>
  skills?: Array<PromptSkillAttachment>
  quotes?: Array<QuoteResolved>
  type: "user"
}

export type SessionInboxUserPayload = {
  text: string
  files?: Array<PromptFileAttachment>
  agents?: Array<PromptAgentAttachment>
  skills?: Array<PromptSkillAttachment>
  quotes?: Array<QuoteResolved>
  metadata?: { [x: string]: JsonValue }
}

export type SessionInboxUserPayload1 = {
  text: string
  files?: Array<PromptFileAttachment>
  agents?: Array<PromptAgentAttachment>
  skills?: Array<PromptSkillAttachment>
  quotes?: Array<QuoteResolved>
  metadata?: { [x: string]: any }
}

export type SessionMessageToolStateCompleted = {
  status: "completed"
  input: { [x: string]: JsonValue }
  content: [ToolContent, ...Array<ToolContent>]
  metadata?: { [x: string]: JsonValue }
}

export type SessionMessageToolStateError = {
  status: "error"
  input: { [x: string]: JsonValue }
  error: SessionStructuredError
  content?: [ToolContent, ...Array<ToolContent>]
  metadata?: { [x: string]: JsonValue }
}

export type SessionProjectChanged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.project.changed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; projectV2ID: ProjectV2ID | null }
}

export type SessionAgentSelected = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.agent.selected"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; agent: AgentID; previous?: AgentID }
}

export type SessionModelSelected = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.model.selected"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; model: ModelRef; previous?: ModelRef }
}

export type SessionMoved = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.moved"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; location: LocationRef; projectID: ProjectID; subpath?: RelativePath }
}

export type SessionRenamed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.renamed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; title: string }
}

export type SessionMetadataUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.metadata.updated"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; metadata: SessionMetadata }
}

export type SessionViewed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.viewed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; idle: number }
}

export type SessionArchived = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.archived"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type SessionUnarchived = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.unarchived"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type SessionDeleted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.deleted"
  durable: { aggregateID: string; seq: EventSeq; version: 2 }
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type SessionForked = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.forked"
  durable: { aggregateID: string; seq: EventSeq; version: 2 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    parentID: SessionID
    boundary: SessionForkBoundary
    instructions?: { [x: InstructionKey]: InstructionHash }
    instructionEntries?: InstructionEntrySnapshot
  }
}

export type SessionInboxDelivered = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.inbox.delivered"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; inboxID: SessionMessageID }
}

export type SessionInboxMovePayload1 = { location: LocationRef; projectID: ProjectID; subpath?: RelativePath }

export type SessionInboxCancelled = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.inbox.cancelled"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; inboxID: SessionMessageID }
}

export type SessionInboxDeliveryChanged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.inbox.delivery.changed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; inboxID: SessionMessageID; delivery: SessionInboxDelivery }
}

export type SessionInboxReordered = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.inbox.reordered"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; ids: Array<SessionMessageID> }
}

export type SessionExecutionStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.execution.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type SessionExecutionSucceeded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.execution.succeeded"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type SessionExecutionFailed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.execution.failed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; error: SessionStructuredError }
}

export type SessionExecutionInterrupted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.execution.interrupted"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; reason: "user" | "shutdown" | "superseded" | "inactivity" }
}

export type SessionTaskControl = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.task.control"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    planID: TaskPlanID
    taskID?: TaskPlanTaskID
    action: TaskPlanControl
    actor: string
    reason?: string
    attempt?: number
    accepted: boolean
  }
}

export type SessionInstructionsUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.instructions.updated"
  durable: { aggregateID: string; seq: EventSeq; version: 2 }
  location?: LocationRef
  data: { sessionID: SessionID; delta: { [x: string]: InstructionHash | "removed" }; text?: string }
}

export type SessionSynthetic = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.synthetic"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; text: string; description?: string; metadata?: { [x: string]: any } }
}

export type SessionSkillActivated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.skill.activated"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; id: SkillID; name: SkillName; text: string }
}

export type SessionShellStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.shell.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; shell: ShellInfo }
}

export type SessionShellEnded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.shell.ended"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    shell: ShellInfo
    output: { output: string; cursor: number; size: number; truncated: boolean }
  }
}

export type SessionStepStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.step.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    agent: AgentID
    model: ModelRef
    snapshot?: SnapshotID
    started: number
  }
}

export type SessionStepStreamed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.step.streamed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID }
}

export type SessionStepEnded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.step.ended"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    finish: "stop" | "length" | "tool-calls" | "content-filter" | "error" | "unknown"
    rawFinish?: string
    native?: SessionMessageNative1
    cost: MoneyUSD
    tokens: TokenUsageInfo
    snapshot?: SnapshotID
    files?: Array<RelativePath>
  }
}

export type SessionStepFailed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.step.failed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    error: SessionStructuredError
    finish?: "content-filter"
    rawFinish?: string
    native?: SessionMessageNative1
    cost?: MoneyUSD
    tokens?: TokenUsageInfo
    snapshot?: SnapshotID
    files?: Array<RelativePath>
  }
}

export type SessionTextStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.text.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; ordinal: number }
}

export type SessionTextEnded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.text.ended"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    ordinal: number
    text: string
    native?: SessionMessageNative1
  }
}

export type SessionReasoningStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.reasoning.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; ordinal: number; native?: SessionMessageNative1 }
}

export type SessionReasoningEnded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.reasoning.ended"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    ordinal: number
    text: string
    native?: SessionMessageNative1
  }
}

export type SessionToolInputStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.input.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; id: string; name: string }
}

export type SessionToolInputEnded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.input.ended"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; id: string; text: string }
}

export type SessionToolCalled = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.called"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    id: string
    input: { [x: string]: any }
    executed: boolean
    native?: SessionMessageNative1
  }
}

export type SessionRetryScheduled = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.retry.scheduled"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    attempt: number
    at: number
    error: SessionStructuredError
  }
}

export type SessionModelFallback = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.model.fallback"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    from: ModelRef
    attempt: number
    error: SessionStructuredError
    outcome: "switched" | "exhausted"
    to?: ModelRef
    reason?: "fixed" | "preferred" | "preferred_fallback" | "ranked"
  }
}

export type SessionCompactionStarted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.compaction.started"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; reason: "auto" | "manual"; inputID?: SessionMessageID }
}

export type SessionCompactionEnded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.compaction.ended"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    reason: "auto" | "manual"
    model?: ModelRef
    native?: SessionMessageNative1
    text: string
    cost?: MoneyUSD
    tokens?: TokenUsageInfo
  }
}

export type SessionCompactionFailed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.compaction.failed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    reason: "auto" | "manual"
    error: SessionStructuredError
    inputID?: SessionMessageID
    cost?: MoneyUSD
    tokens?: TokenUsageInfo
  }
}

export type SessionRevertStaged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.revert.staged"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; revert: SessionRevert }
}

export type SessionRevertCleared = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.revert.cleared"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type SessionUsageRecorded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.usage.recorded"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; source: "title" | "compaction"; cost: MoneyUSD; tokens: TokenUsageInfo }
}

export type LocationShutdown = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "location.shutdown"
  location?: LocationRef
  data: {}
}

export type ModelsDevRefreshed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "models-dev.refreshed"
  location?: LocationRef
  data: {}
}

export type CredentialUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "credential.updated"
  location?: LocationRef
  data: {}
}

export type CredentialSwitched = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "credential.switched"
  location?: LocationRef
  data: { integrationID: IntegrationID; credentialID: CredentialID | null }
}

export type IntegrationUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "integration.updated"
  location?: LocationRef
  data: {}
}

export type ProviderUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "provider.updated"
  location?: LocationRef
  data: {}
}

export type ModelUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "model.updated"
  location?: LocationRef
  data: {}
}

export type AgentUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "agent.updated"
  location?: LocationRef
  data: {}
}

export type SessionUsageUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.usage.updated"
  location?: LocationRef
  data: { sessionID: SessionID; cost: MoneyUSD; tokens: TokenUsageInfo }
}

export type SessionTextDelta = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.text.delta"
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; ordinal: number; delta: string }
}

export type SessionReasoningDelta = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.reasoning.delta"
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; ordinal: number; delta: string }
}

export type SessionToolInputDelta = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.input.delta"
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; id: string; delta: string }
}

export type SessionToolProgress = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.progress"
  location?: LocationRef
  data: { sessionID: SessionID; assistantMessageID: SessionMessageID; id: string; metadata: { [x: string]: JsonValue } }
}

export type SessionCompactionDelta = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.compaction.delta"
  location?: LocationRef
  data: { sessionID: SessionID; text: string }
}

export type FilesystemChanged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "filesystem.changed"
  location?: LocationRef
  data: { file: string; event: "add" | "change" | "unlink" }
}

export type ReferenceUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "reference.updated"
  location?: LocationRef
  data: {}
}

export type PermissionAsked = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "permission.asked"
  location?: LocationRef
  data: {
    id: PermissionID
    sessionID: SessionID
    action: string
    resources: Array<string>
    save?: Array<string>
    metadata?: { [x: string]: any }
    source?: PermissionSource
    message?: string
  }
}

export type PermissionReplied = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "permission.replied"
  location?: LocationRef
  data: { sessionID: SessionID; requestID: PermissionID; reply: PermissionReply }
}

export type PermissionDecided = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "permission.decided"
  location?: LocationRef
  data: {
    sessionID: SessionID
    action: string
    categories: Array<PermissionCriticalCategory>
    effect: PermissionCategoryPermission
    mode: PermissionApprovalMode
  }
}

export type PluginUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "plugin.updated"
  location?: LocationRef
  data: {}
}

export type ProjectUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "project.updated"
  location?: LocationRef
  data: {
    id: ProjectID
    canonical: AbsolutePath
    vcs?: ProjectVcs
    name?: string
    icon?: ProjectIcon
    commands?: ProjectCommands
    time: ProjectTime
    sandboxes: Array<string>
  }
}

export type WorktreeUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "worktree.updated"
  location?: LocationRef
  data: { projectID: ProjectID }
}

export type WorktreeResolved = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "worktree.resolved"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { projectID: ProjectID; directory: AbsolutePath; previous: ProjectID; adopted?: Array<ProjectID> }
}

export type CommandUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "command.updated"
  location?: LocationRef
  data: {}
}

export type ConfigUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "config.updated"
  location?: LocationRef
  data: {}
}

export type SkillUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "skill.updated"
  location?: LocationRef
  data: {}
}

export type PtyExited = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "pty.exited"
  location?: LocationRef
  data: { id: PtyID; exitCode: number }
}

export type PtyDeleted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "pty.deleted"
  location?: LocationRef
  data: { id: PtyID }
}

export type PersistentPtyRemoved = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "persistent-pty.removed"
  location?: LocationRef
  data: { sessionID: SessionID; ptyID: PtyID }
}

export type ShellCreated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "shell.created"
  location?: LocationRef
  data: { info: ShellInfo }
}

export type ShellExited = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "shell.exited"
  location?: LocationRef
  data: { id: ShellID; exit?: number; status: "running" | "exited" | "timeout" | "killed" }
}

export type ShellDeleted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "shell.deleted"
  location?: LocationRef
  data: { id: ShellID }
}

export type FormCancelled = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "form.cancelled"
  location?: LocationRef
  data: { id: FormID; sessionID: string }
}

export type WebsearchUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "websearch.updated"
  location?: LocationRef
  data: {}
}

export type SessionStatusUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.status"
  location?: LocationRef
  data: { sessionID: SessionID; status: SessionStatus }
}

export type SessionIdle = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.idle"
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type TuiPromptAppend = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "tui.prompt.append"
  location?: LocationRef
  data: { text: string }
}

export type TuiCommandExecute = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "tui.command.execute"
  location?: LocationRef
  data: {
    command:
      | "session.list"
      | "session.new"
      | "session.interrupt"
      | "session.background"
      | "session.compact"
      | "session.page.up"
      | "session.page.down"
      | "session.line.up"
      | "session.line.down"
      | "session.half.page.up"
      | "session.half.page.down"
      | "session.first"
      | "session.last"
      | "prompt.clear"
      | "prompt.submit"
      | "agent.cycle"
      | (string & {})
  }
}

export type TuiToastShow = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "tui.toast.show"
  location?: LocationRef
  data: {
    title?: string
    message: string
    variant: "info" | "success" | "warning" | "error"
    duration?: number | undefined
  }
}

export type TuiSessionSelect = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "tui.session.select"
  location?: LocationRef
  data: { sessionID: SessionID }
}

export type InstallationUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "installation.updated"
  location?: LocationRef
  data: { version: string }
}

export type InstallationUpdateAvailable = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "installation.update-available"
  location?: LocationRef
  data: { version: string }
}

export type VcsBranchUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "vcs.branch.updated"
  location?: LocationRef
  data: { branch?: string }
}

export type McpStatusChanged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "mcp.status.changed"
  location?: LocationRef
  data: { server: string }
}

export type McpResourcesChanged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "mcp.resources.changed"
  location?: LocationRef
  data: { server: string }
}

export type TaskResultResult = {
  planID: TaskPlanID
  taskID: TaskPlanTaskID
  agent: AgentID
  status: TaskResultStatus
  summary: string
  evidence: Array<TaskResultEvidence>
  changedFiles: Array<string>
  warnings: Array<string>
  conflicts: Array<TaskResultConflict>
  error?: string
  sessionID?: SessionID
  projectID?: ProjectID
}

export type TaskPlanRevisionRevision = {
  planID: TaskPlanID
  revision: number
  previousRevision: number
  actor: string
  reason?: string
  changes: Array<TaskPlanRevisionChange>
  timeCreated: number
}

export type SessionTaskPlanCreated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.task.plan.created"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; planID: TaskPlanID; request: string; tasks: Array<TaskPlanTask> }
}

export type TaskPlanRevisionOperation =
  | { type: "add"; task: TaskPlanTask }
  | {
      type: "update"
      taskID: TaskPlanTaskID
      description?: string
      objective?: string
      acceptance?: string
      agent?: AgentID
    }
  | { type: "remove"; taskID: TaskPlanTaskID }
  | { type: "skip"; taskID: TaskPlanTaskID }
  | { type: "priority"; taskID: TaskPlanTaskID; priority: TaskPlanRevisionPriority }
  | { type: "dependencies"; taskID: TaskPlanTaskID; dependencies: Array<TaskPlanTaskID> }
  | { type: "reorder"; order: Array<TaskPlanTaskID> }

export type SessionToolSuccess = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.success"
  durable: { aggregateID: string; seq: EventSeq; version: 2 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    id: string
    content: [ToolContent1, ...Array<ToolContent1>]
    metadata?: { [x: string]: JsonValue }
    executed: boolean
    native?: SessionMessageNative1
  }
}

export type SessionToolFailed = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.tool.failed"
  durable: { aggregateID: string; seq: EventSeq; version: 2 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    assistantMessageID: SessionMessageID
    id: string
    error: SessionStructuredError
    content?: [ToolContent1, ...Array<ToolContent1>]
    metadata?: { [x: string]: JsonValue }
    executed: boolean
    native?: SessionMessageNative1
  }
}

export type SessionMessageToolStateCompleted1 = {
  status: "completed"
  input: { [x: string]: any }
  content: [ToolContent1, ...Array<ToolContent1>]
  metadata?: { [x: string]: JsonValue }
}

export type SessionMessageToolStateError1 = {
  status: "error"
  input: { [x: string]: any }
  error: SessionStructuredError
  content?: [ToolContent1, ...Array<ToolContent1>]
  metadata?: { [x: string]: JsonValue }
}

export type TaskPlanRevisionPreview = {
  planID: TaskPlanID
  baseRevision: number
  nextRevision: number
  changes: Array<TaskPlanRevisionChange>
  issues: Array<TaskPlanIssue>
  affectedRunning: Array<TaskPlanTaskID>
  unaffected: Array<TaskPlanTaskID>
  valid: boolean
  requiresConfirmation: boolean
  summary: string
}

export type TaskHistoryCompletion = {
  planID: TaskPlanID
  decision: TaskHistoryDecision
  reasons: Array<string>
  tasks: { total: number; completed: number; failed: number; blocked: number; cancelled: number; pending: number }
  verification: { passed: number; failed: number; not_run: number }
  changes: { modified: number; created: number }
  git: Array<TaskHistoryGitStep>
}

export type TaskVerificationReport = {
  planID: TaskPlanID
  requirements: Array<TaskVerificationRequirement>
  checks: Array<TaskVerificationCheck>
  findings: Array<TaskVerificationFinding>
  corrections: Array<TaskVerificationCorrection>
  coverage: TaskVerificationCoverage
  decision: TaskVerificationDecision
  reasons: Array<string>
  reviewer?: string
  reviewedAt: number
}

export type InvestigationInvestigation = {
  id: string
  planID: TaskPlanID
  taskID?: TaskPlanTaskID
  attempt?: number
  signature: string
  category: InvestigationCategory
  status: InvestigationStatus
  title: string
  snapshot: InvestigationSnapshot
  hypotheses: Array<InvestigationHypothesis>
  reproduction: InvestigationReproduction
  proposal?: InvestigationProposal
  corrections: Array<InvestigationCorrection>
  related: Array<string>
  createdAt: number
}

export type ReplaySnapshot = {
  planID: TaskPlanID
  projectID: string
  checkpoints: Array<ReplayCheckpoint>
  previews: Array<ReplayPreview>
  current?: ReplayFingerprint
  schemaVersion: number
  executionID: string
  lineage: Array<ReplayLineage>
  events: Array<ReplayEvent>
  window: ReplayWindow
  integrity: ReplayIntegrity
  comparison?: ReplayFrameComparison
}

export type FormField =
  | FormStringField
  | FormNumberField
  | FormIntegerField
  | FormBooleanField
  | FormMultiselectField
  | FormExternalField

export type FormState =
  | { status: "pending" }
  | { status: "answered"; answer: FormAnswer }
  | { status: "cancelled"; message?: string }

export type ProviderInfo = {
  id: ProviderID
  canonical?: ProviderID
  integrationID?: IntegrationID
  name: string
  activation: "auto" | "enabled" | "disabled"
  package: string
  compatibility?: ProviderCompatibility
  settings?: ProviderSettings
  headers?: { [x: string]: string }
  body?: { [x: string]: any }
}

export type VoiceModelsResponse = { data: { models: Array<VoiceModel>; default?: string | undefined } }

export type VoiceSessionResponse = { data: { transport: VoiceTransport } }

export type CredentialValue = CredentialOAuth | CredentialKey | CredentialExternal

export type ConnectionInfo = ConnectionCredentialInfo | ConnectionEnvInfo

export type McpServerTools = { server: string; tools: Array<McpToolInfo> }

export type EnvironmentPage = { items: Array<EnvironmentEntry>; total: number; page: number; pageSize: number }

export type EnvironmentDefaultsOutput2 = {
  projectID?: ProjectV2ID
  environment?: EnvironmentProfile
  integrations: Array<EnvironmentDefaultBinding>
}

export type EnvironmentExportOutput2 = { version: 1; variables: Array<EnvironmentExportVariable> }

export type EnvironmentImportOutput2 = {
  results: Array<EnvironmentImportResult>
  created: number
  updated: number
  skipped: number
  failed: number
}

export type CatalogEntry = {
  id: string
  name: string
  description: string
  type: CatalogType
  category: string
  publisher: CatalogPublisher
  version: string
  repository: CatalogRepository
  compatibility: CatalogCompatibility
  icon: string
  tags: Array<string>
  documentation: string
  status: CatalogStatus
}

export type CatalogState = {
  present: boolean
  stale: boolean
  offline: boolean
  validation: CatalogValidation
  lastSuccessfulRefresh?: number | "Infinity" | "-Infinity" | "NaN"
  lastAttempt?: number | "Infinity" | "-Infinity" | "NaN"
  etag?: string
  contentDigest?: string
  error?: CatalogFailure
}

export type PermissionApprovalPolicy = {
  mode: PermissionApprovalMode
  categories: PermissionApprovalCategories
  revision: number
}

export type SkillImportSkill = {
  name: string
  description?: string | undefined
  directory: string
  files: Array<string>
  content: string
  errors: Array<string>
  warnings: Array<string>
  references: Array<string>
  conflict?: SkillImportConflict | undefined
}

export type PtyCreated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "pty.created"
  location?: LocationRef
  data: { info: Pty }
}

export type PtyUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "pty.updated"
  location?: LocationRef
  data: { info: Pty }
}

export type PersistentPtyAdded = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "persistent-pty.added"
  location?: LocationRef
  data: { sessionID: SessionID; terminal: PersistentPtyInfo }
}

export type PersistentPtySnapshot = {
  info: PersistentPtyInfo
  text: string
  checkpoint: string
  cursor: { x: number; y: number }
}

export type FormField1 =
  | FormStringField1
  | FormNumberField1
  | FormIntegerField1
  | FormBooleanField1
  | FormMultiselectField1
  | FormExternalField

export type FormReplied = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "form.replied"
  location?: LocationRef
  data: { id: FormID; sessionID: string; answer: FormAnswer1 }
}

export type TaskRow = {
  id: TaskID
  type: TaskType
  title: string
  projectID: ProjectID
  projectV2ID?: ProjectV2ID
  conversationID?: TaskID
  parentTaskID?: TaskID
  state: TaskState
  startedAt?: number
  completedAt?: number
  progress?: TaskProgress
  error?: TaskError
  target: TaskTarget
  actions: TaskActions
}

export type RequirementClarification = {
  request: string
  version: number
  round: number
  maxRounds: number
  state: RequirementState
  classification: RequirementClassification
  readiness: RequirementReadiness
  objective: string
  functional: Array<RequirementFunctional>
  nonfunctional: Array<RequirementNonfunctional>
  constraints: Array<RequirementConstraint>
  assumptions: Array<RequirementAssumption>
  criteria: Array<RequirementCriterion>
  questions: Array<RequirementPrompt>
  decisions: Array<RequirementDecision>
  outOfScope: Array<string>
  reasons: Array<RequirementReason>
  executable: boolean
  specID: string
  sessionID: string
  projectID?: string | null
}

export type SessionInboxMove = {
  id: SessionMessageID
  sessionID: SessionID
  time: { created: number }
  type: "move"
  delivery: SessionInboxDelivery
  payload: SessionInboxMovePayload
}

export type ReferenceInfo = {
  name: string
  path: AbsolutePath
  description?: string
  hidden?: boolean
  source: ReferenceSource
}

export type SessionStatsInfo = {
  range: { from: number; to: number }
  sessions: number
  subagents: number
  prompts: number
  steps: number
  tokens: TokenUsageInfo
  cost: MoneyUSD
  tools: SessionStatsTools
  activeDays: number
  streak: number
  activity: Array<SessionStatsActivity>
  models: Array<SessionStatsModelUsage>
}

export type SessionMessageCompaction =
  | SessionMessageCompactionRunning
  | SessionMessageCompactionCompleted
  | SessionMessageCompactionFailed

export type ModelInfo = {
  id: string
  modelID: string
  providerID: ProviderID
  canonical?: ProviderID
  family?: string
  name: string
  compatibility?: ModelCompatibility
  package?: string
  settings?: ModelSettings
  headers?: { [x: string]: string }
  body?: { [x: string]: any }
  capabilities: ModelCapabilities
  variants: Array<ModelVariant>
  time: { released: number }
  cost: Array<ModelCost>
  status: "alpha" | "beta" | "deprecated" | "active"
  enabled: boolean
  limit: { context: number; input?: number; output: number }
}

export type AgentInfo = {
  id: AgentID
  name: string
  model?: ModelRef
  routing?: ModelRoutingPolicy
  request: ProviderRequest
  system?: string
  description?: string
  mode: "subagent" | "primary" | "all"
  hidden: boolean
  color?: AgentColor
  steps?: number
  permissions: PermissionRuleset
  icon?: string
  capabilities?: Array<string>
  tools?: Array<string>
  skills?: Array<string>
  delegation?: AgentDelegation
}

export type AgentManaged = {
  id: AgentID
  name: string
  description?: string
  mode: "subagent" | "primary" | "all"
  hidden: boolean
  enabled: boolean
  origin: AgentOrigin
  editable: boolean
  deletable: boolean
  duplicateable: boolean
  revision?: string
  model?: ModelRef
  routing?: ModelRoutingPolicy
  system?: string
  steps?: number
  color?: AgentColor
  icon?: string
  capabilities?: Array<string>
  tools?: Array<string>
  skills?: Array<string>
  delegation?: AgentDelegation
  protected: boolean
  overridden: boolean
  last?: { at: number | "Infinity" | "-Infinity" | "NaN"; outcome?: "succeeded" | "failed" | "interrupted" }
  permissions: PermissionRuleset
}

export type SessionInfo = {
  id: SessionID
  parentID?: SessionID
  fork?: { sessionID: SessionID; boundary: SessionForkBoundary }
  projectID: ProjectID
  projectV2ID?: ProjectV2ID
  agent?: AgentID
  model?: ModelRef
  cost: MoneyUSD
  tokens: TokenUsageInfo
  outcome?: "succeeded" | "failed" | "interrupted"
  time: { created: number; updated: number; idle?: number; viewed?: number; archived?: number }
  title?: string
  subpath?: RelativePath
  metadata?: SessionMetadata
  permissions?: PermissionRuleset
  revert?: SessionRevert
  location: LocationPublicRef
}

export type SessionCreated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.created"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    projectID: ProjectID
    projectV2ID?: ProjectV2ID
    location: LocationRef
    subpath?: RelativePath
    parentID?: SessionID
    slug: string
    title?: string
    agent?: AgentID
    model?: ModelRef
    metadata?: SessionMetadata
    permissions?: PermissionRuleset
    version: string
  }
}

export type SessionPermissions = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.permissions"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; permissions: PermissionRuleset }
}

export type ProjectV2Preferences = {
  model?: ModelRef
  permissions?: PermissionRuleset
  timelineDetail: JsonValue
  skills?: Array<ProjectV2SkillAssignment>
}

export type ConfigEntry =
  | {
      type: "document"
      path?: AbsolutePath
      info: {
        $schema?: string
        shell?: string
        model?: string | { providerID: string; model: string; variant?: string }
        default_agent?: string
        update?: "disable" | "notify" | "auto"
        share?: "manual" | "auto" | "disabled"
        enterprise?: { url?: string }
        username?: string
        permissions?: PermissionRuleset
        policies?: Array<{
          action: "provider.use" | "tool.use" | "integration.use"
          resource: string
          effect: "allow" | "deny"
        }>
        planning?: { enabled?: boolean; max_tasks?: number }
        concurrency?: { max_agents?: number | "auto"; low_memory?: boolean; providers?: { [x: string]: number } }
        protection?: {
          protected_paths?: Array<string>
          require_approval_for_protected_writes?: boolean
          uncommitted_changes?: "ask" | "refuse" | "ignore"
        }
        change_set?: {
          max_files?: number
          max_added_lines?: number
          max_deleted_lines?: number
          max_identical_failures?: number
          allow_override?: boolean
        }
        agents?: {
          [x: string]: {
            model?: string | { providerID: string; model: string; variant?: string }
            routing?: ModelRoutingPolicy
            request?: { headers?: { [x: string]: string }; body?: { [x: string]: JsonValue } }
            system?: string
            description?: string
            mode?: "subagent" | "primary" | "all"
            hidden?: boolean
            color?: string
            steps?: number
            disabled?: boolean
            permissions?: PermissionRuleset
            icon?: string
            capabilities?: Array<string>
            tools?: Array<string>
            skills?: Array<string>
            delegation?: AgentDelegation
          }
        }
        snapshots?: boolean
        watcher?: { ignore?: Array<string> }
        formatter?:
          | boolean
          | {
              [x: string]: {
                disabled?: boolean
                command?: Array<string>
                environment?: { [x: string]: string }
                extensions?: Array<string>
              }
            }
        lsp?:
          | boolean
          | {
              [x: string]:
                | { disabled: true }
                | {
                    command: Array<string>
                    extensions?: Array<string>
                    disabled?: boolean
                    env?: { [x: string]: string }
                    initialization?: { [x: string]: JsonValue }
                  }
            }
        media?: {
          image?: { auto_resize?: boolean; max_width?: number; max_height?: number; max_base64_bytes?: number }
        }
        tool_output?: { max_lines?: number; max_bytes?: number }
        mcp?: {
          timeout?: { startup?: number; catalog?: number; execution?: number }
          servers?: {
            [x: string]:
              | {
                  type: "local"
                  command: Array<string>
                  cwd?: string
                  environment?: { [x: string]: string }
                  disabled?: boolean
                  codemode?: boolean
                  timeout?: { startup?: number; catalog?: number; execution?: number }
                  protocol?: McpProtocol
                }
              | {
                  type: "remote"
                  url: string
                  headers?: { [x: string]: string }
                  oauth?:
                    | {
                        client_id?: string
                        client_secret?: string
                        scope?: string
                        callback_port?: number
                        redirect_uri?: string
                        auth_server_metadata_url?: string
                      }
                    | false
                  disabled?: boolean
                  codemode?: boolean
                  timeout?: { startup?: number; catalog?: number; execution?: number }
                  protocol?: McpProtocol
                }
          }
        }
        compaction?: { auto?: boolean; keep?: { tokens?: number }; buffer?: number }
        skills?: Array<string>
        commands?: {
          [x: string]: {
            template: string
            description?: string
            agent?: string
            model?: string | { providerID: string; model: string; variant?: string }
            subagent?: boolean
            subtask?: boolean
          }
        }
        instructions?: Array<string>
        references?: {
          [x: string]:
            | string
            | { repository: string; branch?: string; description?: string; hidden?: boolean }
            | { path: string; description?: string; hidden?: boolean }
        }
        websearch?: false | { provider: "random" | WebSearchID }
        plugins?: Array<string | { package: string; options?: { [x: string]: JsonValue } }>
        worktree?: ConfigWorktree
        warming?: boolean | { prompt?: string; interval?: string; duration?: string }
        providers?: {
          [x: string]: {
            canonical?: ProviderID
            name?: string
            env?: Array<string>
            package?: string
            compatibility?: ProviderCompatibility
            settings?: ConfigProviderSettings
            headers?: { [x: string]: string }
            body?: { [x: string]: JsonValue }
            models?: {
              [x: string]: {
                modelID?: string
                family?: string
                name?: string
                releaseDate?: string
                compatibility?: ModelCompatibility
                package?: string
                settings?: ConfigModelSettings
                headers?: { [x: string]: string }
                body?: { [x: string]: JsonValue }
                capabilities?: ConfigModelCapabilities
                variants?: Array<{
                  id: string
                  settings?: ConfigModelSettings
                  headers?: { [x: string]: string }
                  body?: { [x: string]: JsonValue }
                }>
                cost?:
                  | {
                      tier?: { type: "context"; size: number }
                      input: MoneyUSDPerMillionTokens
                      output: MoneyUSDPerMillionTokens
                      cache?: { read?: MoneyUSDPerMillionTokens; write?: MoneyUSDPerMillionTokens }
                    }
                  | Array<{
                      tier?: { type: "context"; size: number }
                      input: MoneyUSDPerMillionTokens
                      output: MoneyUSDPerMillionTokens
                      cache?: { read?: MoneyUSDPerMillionTokens; write?: MoneyUSDPerMillionTokens }
                    }>
                disabled?: boolean
                limit?: { context?: number; input?: number; output?: number }
              }
            }
          }
        }
        experimental?: {
          portable_shell_scanner?: boolean
          todo?: boolean
          background_compaction?: boolean
          subagent_depth?: number
          location_idle_timeout?: string | false
          policies?: Array<{
            action: "provider.use" | "tool.use" | "integration.use"
            resource: string
            effect: "allow" | "deny"
          }>
        }
      }
    }
  | { type: "directory"; path: AbsolutePath }

export type SessionRevertCommitted = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.revert.committed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; to: SessionMessageID; undo?: SessionRevertUndo }
}

export type SessionInboxUser = {
  id: SessionMessageID
  sessionID: SessionID
  time: { created: number }
  type: "user"
  payload: SessionInboxUserPayload
  delivery: SessionInboxDelivery
}

export type SessionMessageAssistantTool = {
  type: "tool"
  id: string
  name: string
  executed?: boolean
  native?: SessionMessageNative
  state:
    | SessionMessageToolStateStreaming
    | SessionMessageToolStateRunning
    | SessionMessageToolStateCompleted
    | SessionMessageToolStateError
  time: { created: number; ran?: number; completed?: number }
}

export type SessionInboxItem =
  | { type: "user"; payload: SessionInboxUserPayload1; delivery: SessionInboxDelivery }
  | { type: "synthetic"; payload: SessionInboxSyntheticPayload1; delivery: SessionInboxDelivery }
  | { type: "compaction"; payload: SessionInboxCompactionPayload; delivery: SessionInboxDelivery }
  | { type: "move"; payload: SessionInboxMovePayload1; delivery: SessionInboxDelivery }

export type SessionTaskChanged = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.task.changed"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    planID: TaskPlanID
    taskID: TaskPlanTaskID
    status: TaskPlanStatus
    reason?: string
    error?: string
    attempts?: number
    startedAt?: number
    completedAt?: number
    taskSessionID?: SessionID
    result?: TaskResultResult
  }
}

export type TaskPlanViewPlan = {
  id: TaskPlanID
  request: string
  status: TaskPlanPlanStatus
  paused: boolean
  revision: number
  createdAt: number
  tasks: Array<TaskPlanViewTask>
  revisions: Array<TaskPlanRevisionRevision>
}

export type SessionTaskPlanRevised = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.task.plan.revised"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: {
    sessionID: SessionID
    planID: TaskPlanID
    revision: number
    previousRevision: number
    actor: string
    reason?: string
    operations: Array<TaskPlanRevisionOperation>
  }
}

export type SessionMessageAssistantTool1 = {
  type: "tool"
  id: string
  name: string
  executed?: boolean
  native?: SessionMessageNative1
  state:
    | SessionMessageToolStateStreaming
    | SessionMessageToolStateRunning1
    | SessionMessageToolStateCompleted1
    | SessionMessageToolStateError1
  time: { created: number; ran?: number; completed?: number }
}

export type TaskPlanRevisionResponse = { applied: boolean; preview: TaskPlanRevisionPreview; message?: string }

export type TaskHistoryHistory = {
  planID: TaskPlanID
  attempts: Array<TaskHistoryAttempt>
  timeline: Array<TaskHistoryTimeline>
  evidence: Array<TaskHistoryEvidence>
  verification: Array<TaskHistoryVerification>
  completion: TaskHistoryCompletion
}

export type InvestigationReport = {
  planID: TaskPlanID
  investigations: Array<InvestigationInvestigation>
  detected: number
  duplicates: number
}

export type FormFields = [FormField, ...Array<FormField>]

export type CredentialEntry = {
  id: CredentialID
  integrationID: IntegrationID
  label: string
  active: boolean
  value: CredentialValue
}

export type CatalogEntryView = {
  entry: CatalogEntry
  compatibility: CatalogCompatibilityStatus
  reasons: Array<string>
}

export type SkillImportPreview = {
  source: { type: "file" | "folder" | "zip" | "git"; location: string; commit?: string | undefined }
  skills: Array<SkillImportSkill>
  warnings: Array<string>
}

export type FormFields2 = [FormField1, ...Array<FormField1>]

export type TaskSnapshot = { at: number; rows: Array<TaskRow>; truncated: boolean }

export type SessionsResponse = {
  data: Array<SessionInfo>
  total: number
  cursor: { previous?: SessionsCursor | null; next?: SessionsCursor | null }
}

export type ProjectV2Info = {
  id: ProjectV2ID
  name: string
  description?: string
  instructions?: string
  icon?: string
  color?: string
  roots: Array<AbsolutePath>
  defaultRoot: AbsolutePath | null
  preferences?: ProjectV2Preferences
  isPinned: boolean
  time: ProjectV2Time
}

export type SessionInboxInfo = SessionInboxUser | SessionInboxSynthetic | SessionInboxCompaction | SessionInboxMove

export type SessionMessageAssistant = {
  id: SessionMessageID
  metadata?: { [x: string]: JsonValue }
  time: { created: number; streamed?: number; completed?: number }
  type: "assistant"
  agent: AgentID
  model: ModelRef
  content: Array<SessionMessageAssistantText | SessionMessageAssistantReasoning | SessionMessageAssistantTool>
  snapshot?: { start?: SnapshotID; end?: SnapshotID; files?: Array<RelativePath> }
  finish?: "stop" | "length" | "tool-calls" | "content-filter" | "error" | "unknown"
  rawFinish?: string
  native?: SessionMessageNative
  cost?: MoneyUSD
  tokens?: TokenUsageInfo
  error?: SessionStructuredError
  retry?: SessionMessageAssistantRetry
}

export type SessionInboxEnqueued = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.inbox.enqueued"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; inboxID: SessionMessageID; item: SessionInboxItem }
}

export type TaskPlanViewSnapshot = { plans: Array<TaskPlanViewPlan> }

export type SessionMessageAssistantContentEncoded =
  | SessionMessageAssistantText1
  | SessionMessageAssistantReasoning1
  | SessionMessageAssistantTool1

export type FormInfo = { id: FormID; sessionID: string; title: string; metadata?: FormMetadata; fields: FormFields }

export type FormDetail = {
  id: FormID
  sessionID: string
  title: string
  metadata?: FormMetadata
  fields: FormFields
  state: FormState
}

export type IntegrationOAuthMethod = { id: IntegrationMethodID; type: "oauth"; label: string; form?: FormFields }

export type IntegrationKeyMethod = { type: "key"; label?: string; form?: FormFields }

export type IntegrationExternalMethod = { id: IntegrationMethodID; type: "external"; label: string; form?: FormFields }

export type CatalogView = {
  source: CatalogSource
  schemaVersion?: 1
  catalogVersion?: string
  generatedAt?: string
  entries: Array<CatalogEntryView>
  state: CatalogState
  trust: "schema-only"
}

export type FormInfo1 = { id: FormID; sessionID: string; title: string; metadata?: FormMetadata1; fields: FormFields2 }

export type SessionMessageInfo =
  | SessionMessageAgentSelected
  | SessionMessageModelSelected
  | SessionMessageLocationSwitched
  | SessionMessageUser
  | SessionMessageSynthetic
  | SessionMessageSystem
  | SessionMessageSkill
  | SessionMessageShell
  | SessionMessageAssistant
  | SessionMessageCompaction
  | SessionMessageIdle

export type SessionMessageContentUpdated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "session.message.content.updated"
  durable: { aggregateID: string; seq: EventSeq; version: 1 }
  location?: LocationRef
  data: { sessionID: SessionID; messageID: SessionMessageID; content: Array<SessionMessageAssistantContentEncoded> }
}

export type IntegrationMethod =
  | IntegrationOAuthMethod
  | IntegrationCommandMethod
  | IntegrationKeyMethod
  | IntegrationExternalMethod
  | IntegrationEnvMethod

export type FormCreated = {
  id: EventID
  created: number
  metadata?: { [x: string]: any }
  type: "form.created"
  location?: LocationRef
  data: { form: FormInfo1 }
}

export type SessionTransferData = { info: SessionInfo; messages: Array<SessionMessageInfo> }

export type SessionMessagesResponse = {
  data: Array<SessionMessageInfo>
  cursor: { previous?: string | null; next?: string | null }
}

export type SessionEventDurable =
  | SessionCreated
  | SessionProjectChanged
  | SessionAgentSelected
  | SessionModelSelected
  | SessionMoved
  | SessionRenamed
  | SessionMetadataUpdated
  | SessionPermissions
  | SessionViewed
  | SessionArchived
  | SessionUnarchived
  | SessionDeleted
  | SessionForked
  | SessionInboxDelivered
  | SessionInboxEnqueued
  | SessionInboxCancelled
  | SessionInboxDeliveryChanged
  | SessionInboxReordered
  | SessionExecutionStarted
  | SessionExecutionSucceeded
  | SessionExecutionFailed
  | SessionExecutionInterrupted
  | SessionTaskPlanCreated
  | SessionTaskChanged
  | SessionTaskControl
  | SessionTaskPlanRevised
  | SessionInstructionsUpdated
  | SessionSynthetic
  | SessionSkillActivated
  | SessionShellStarted
  | SessionShellEnded
  | SessionStepStarted
  | SessionStepStreamed
  | SessionStepEnded
  | SessionStepFailed
  | SessionTextStarted
  | SessionTextEnded
  | SessionReasoningStarted
  | SessionReasoningEnded
  | SessionToolInputStarted
  | SessionToolInputEnded
  | SessionToolCalled
  | SessionToolSuccess
  | SessionToolFailed
  | SessionRetryScheduled
  | SessionModelFallback
  | SessionCompactionStarted
  | SessionCompactionEnded
  | SessionCompactionFailed
  | SessionRevertStaged
  | SessionRevertCleared
  | SessionRevertCommitted
  | SessionUsageRecorded
  | SessionMessageContentUpdated

export type IntegrationInfo = {
  id: IntegrationID
  name: string
  metadata?: { [x: string]: any }
  methods: Array<IntegrationMethod>
  connections: Array<ConnectionInfo>
}

export type V2Event =
  | LocationShutdown
  | ModelsDevRefreshed
  | CredentialUpdated
  | CredentialSwitched
  | IntegrationUpdated
  | ProviderUpdated
  | ModelUpdated
  | AgentUpdated
  | SessionCreated
  | SessionProjectChanged
  | SessionAgentSelected
  | SessionModelSelected
  | SessionMoved
  | SessionRenamed
  | SessionMetadataUpdated
  | SessionPermissions
  | SessionViewed
  | SessionArchived
  | SessionUnarchived
  | SessionUsageUpdated
  | SessionDeleted
  | SessionForked
  | SessionInboxDelivered
  | SessionInboxEnqueued
  | SessionInboxCancelled
  | SessionInboxDeliveryChanged
  | SessionInboxReordered
  | SessionExecutionStarted
  | SessionExecutionSucceeded
  | SessionExecutionFailed
  | SessionExecutionInterrupted
  | SessionTaskPlanCreated
  | SessionTaskChanged
  | SessionTaskControl
  | SessionTaskPlanRevised
  | SessionInstructionsUpdated
  | SessionSynthetic
  | SessionSkillActivated
  | SessionShellStarted
  | SessionShellEnded
  | SessionStepStarted
  | SessionStepStreamed
  | SessionStepEnded
  | SessionStepFailed
  | SessionTextStarted
  | SessionTextDelta
  | SessionTextEnded
  | SessionReasoningStarted
  | SessionReasoningDelta
  | SessionReasoningEnded
  | SessionToolInputStarted
  | SessionToolInputDelta
  | SessionToolInputEnded
  | SessionToolCalled
  | SessionToolProgress
  | SessionToolSuccess
  | SessionToolFailed
  | SessionRetryScheduled
  | SessionModelFallback
  | SessionCompactionStarted
  | SessionCompactionDelta
  | SessionCompactionEnded
  | SessionCompactionFailed
  | SessionRevertStaged
  | SessionRevertCleared
  | SessionRevertCommitted
  | FilesystemChanged
  | ReferenceUpdated
  | PermissionAsked
  | PermissionReplied
  | PermissionDecided
  | PluginUpdated
  | ProjectUpdated
  | WorktreeUpdated
  | WorktreeResolved
  | CommandUpdated
  | ConfigUpdated
  | SkillUpdated
  | PtyCreated
  | PtyUpdated
  | PtyExited
  | PtyDeleted
  | PersistentPtyAdded
  | PersistentPtyRemoved
  | ShellCreated
  | ShellExited
  | ShellDeleted
  | FormCreated
  | FormReplied
  | FormCancelled
  | WebsearchUpdated
  | SessionStatusUpdated
  | SessionIdle
  | TuiPromptAppend
  | TuiCommandExecute
  | TuiToastShow
  | TuiSessionSelect
  | InstallationUpdated
  | InstallationUpdateAvailable
  | VcsBranchUpdated
  | McpStatusChanged
  | McpResourcesChanged
  | V2EventRpc
  | V2EventServerConnected

export type SessionLogItem = SessionEventDurable | EventLogSynced

export type InvalidRequestError = {
  readonly _tag: "InvalidRequestError"
  readonly message: string
  readonly kind?: string | undefined
  readonly field?: string | undefined
}
export const isInvalidRequestError = (value: unknown): value is InvalidRequestError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "InvalidRequestError"

export type UnauthorizedError = { readonly _tag: "UnauthorizedError"; readonly message: string }
export const isUnauthorizedError = (value: unknown): value is UnauthorizedError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "UnauthorizedError"

export type LocationNotFoundError = {
  readonly _tag: "LocationNotFoundError"
  readonly location: { readonly directory: string }
  readonly message: string
}
export const isLocationNotFoundError = (value: unknown): value is LocationNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "LocationNotFoundError"

export type ServiceUnavailableError = {
  readonly _tag: "ServiceUnavailableError"
  readonly message: string
  readonly service?: string | undefined
}
export const isServiceUnavailableError = (value: unknown): value is ServiceUnavailableError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ServiceUnavailableError"

export type ForbiddenError = { readonly _tag: "ForbiddenError"; readonly message: string }
export const isForbiddenError = (value: unknown): value is ForbiddenError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ForbiddenError"

export type AgentNotFoundError = {
  readonly _tag: "AgentNotFoundError"
  readonly agentID: string
  readonly message: string
}
export const isAgentNotFoundError = (value: unknown): value is AgentNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "AgentNotFoundError"

export type ConflictError = {
  readonly _tag: "ConflictError"
  readonly message: string
  readonly resource?: string | undefined
}
export const isConflictError = (value: unknown): value is ConflictError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ConflictError"

export type InvalidCursorError = { readonly _tag: "InvalidCursorError"; readonly message: string }
export const isInvalidCursorError = (value: unknown): value is InvalidCursorError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "InvalidCursorError"

export type ProjectV2ValidationError = {
  readonly _tag: "ProjectV2ValidationError"
  readonly message: string
  readonly field?: string | undefined
  readonly kind?: string | undefined
}
export const isProjectV2ValidationError = (value: unknown): value is ProjectV2ValidationError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ProjectV2ValidationError"

export type SessionNotFoundError = {
  readonly _tag: "SessionNotFoundError"
  readonly sessionID: string
  readonly message: string
}
export const isSessionNotFoundError = (value: unknown): value is SessionNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "SessionNotFoundError"

export type ProjectV2NotFoundError = {
  readonly _tag: "ProjectV2NotFoundError"
  readonly projectID: string
  readonly message: string
}
export const isProjectV2NotFoundError = (value: unknown): value is ProjectV2NotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ProjectV2NotFoundError"

export type UnknownError = {
  readonly _tag: "UnknownError"
  readonly message: string
  readonly ref?: string | undefined
}
export const isUnknownError = (value: unknown): value is UnknownError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "UnknownError"

export type MessageNotFoundError = {
  readonly _tag: "MessageNotFoundError"
  readonly sessionID: string
  readonly messageID: string
  readonly message: string
}
export const isMessageNotFoundError = (value: unknown): value is MessageNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "MessageNotFoundError"

export type CommandNotFoundError = {
  readonly _tag: "CommandNotFoundError"
  readonly command: string
  readonly message: string
}
export const isCommandNotFoundError = (value: unknown): value is CommandNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "CommandNotFoundError"

export type CommandExecutionError = {
  readonly _tag: "CommandExecutionError"
  readonly command: string
  readonly message: string
}
export const isCommandExecutionError = (value: unknown): value is CommandExecutionError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "CommandExecutionError"

export type SkillNotFoundError = {
  readonly _tag: "SkillNotFoundError"
  readonly skill: string
  readonly message: string
}
export const isSkillNotFoundError = (value: unknown): value is SkillNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "SkillNotFoundError"

export type SessionBusyError = {
  readonly _tag: "SessionBusyError"
  readonly sessionID: string
  readonly message: string
}
export const isSessionBusyError = (value: unknown): value is SessionBusyError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "SessionBusyError"

export type InstructionEntryValueTooLargeError = {
  readonly _tag: "InstructionEntryValueTooLargeError"
  readonly actualBytes: number
  readonly maxBytes: number
  readonly message: string
}
export const isInstructionEntryValueTooLargeError = (value: unknown): value is InstructionEntryValueTooLargeError =>
  typeof value === "object" &&
  value !== null &&
  "_tag" in value &&
  value["_tag"] === "InstructionEntryValueTooLargeError"

export type FormNotFoundError = { readonly _tag: "FormNotFoundError"; readonly id: string; readonly message: string }
export const isFormNotFoundError = (value: unknown): value is FormNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "FormNotFoundError"

export type FormInvalidAnswerError = {
  readonly _tag: "FormInvalidAnswerError"
  readonly id: string
  readonly message: string
}
export const isFormInvalidAnswerError = (value: unknown): value is FormInvalidAnswerError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "FormInvalidAnswerError"

export type FormAlreadySettledError = {
  readonly _tag: "FormAlreadySettledError"
  readonly id: string
  readonly message: string
}
export const isFormAlreadySettledError = (value: unknown): value is FormAlreadySettledError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "FormAlreadySettledError"

export type ProviderNotFoundError = {
  readonly _tag: "ProviderNotFoundError"
  readonly providerID: string
  readonly message: string
}
export const isProviderNotFoundError = (value: unknown): value is ProviderNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ProviderNotFoundError"

export type IntegrationNotFoundError = {
  readonly _tag: "IntegrationNotFoundError"
  readonly integrationID: string
  readonly message: string
}
export const isIntegrationNotFoundError = (value: unknown): value is IntegrationNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "IntegrationNotFoundError"

export type IntegrationAttemptNotFoundError = {
  readonly _tag: "IntegrationAttemptNotFoundError"
  readonly integrationID: string
  readonly attemptID: string
  readonly message: string
}
export const isIntegrationAttemptNotFoundError = (value: unknown): value is IntegrationAttemptNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "IntegrationAttemptNotFoundError"

export type IntegrationMethodNotFoundError = {
  readonly _tag: "IntegrationMethodNotFoundError"
  readonly integrationID: string
  readonly methodID: string
  readonly message: string
}
export const isIntegrationMethodNotFoundError = (value: unknown): value is IntegrationMethodNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "IntegrationMethodNotFoundError"

export type McpServerNotFoundError = {
  readonly _tag: "McpServerNotFoundError"
  readonly server: string
  readonly message: string
}
export const isMcpServerNotFoundError = (value: unknown): value is McpServerNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "McpServerNotFoundError"

export type ProjectNotFoundError = {
  readonly _tag: "ProjectNotFoundError"
  readonly projectID: string
  readonly message: string
}
export const isProjectNotFoundError = (value: unknown): value is ProjectNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ProjectNotFoundError"

export type PermissionSavedNotFoundError = {
  readonly _tag: "PermissionSavedNotFoundError"
  readonly id: string
  readonly message: string
}
export const isPermissionSavedNotFoundError = (value: unknown): value is PermissionSavedNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "PermissionSavedNotFoundError"

export type PermissionNotFoundError = {
  readonly _tag: "PermissionNotFoundError"
  readonly requestID: string
  readonly message: string
}
export const isPermissionNotFoundError = (value: unknown): value is PermissionNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "PermissionNotFoundError"

export type FileNotFoundError = { readonly _tag: "FileNotFoundError"; readonly path: string; readonly message: string }
export const isFileNotFoundError = (value: unknown): value is FileNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "FileNotFoundError"

export type RpcError = {
  readonly _tag: "RpcError"
  readonly type: string
  readonly message: string
  readonly data?: unknown | undefined
}
export const isRpcError = (value: unknown): value is RpcError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "RpcError"

export type RpcInternalError = {
  readonly _tag: "RpcInternalError"
  readonly type: "rpc.internal" | "rpc.invalid_output"
  readonly message: string
  readonly data?: unknown | undefined
}
export const isRpcInternalError = (value: unknown): value is RpcInternalError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "RpcInternalError"

export type PtyNotFoundError = { readonly _tag: "PtyNotFoundError"; readonly ptyID: string; readonly message: string }
export const isPtyNotFoundError = (value: unknown): value is PtyNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "PtyNotFoundError"

export type ShellNotFoundError = { readonly _tag: "ShellNotFoundError"; readonly id: string; readonly message: string }
export const isShellNotFoundError = (value: unknown): value is ShellNotFoundError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "ShellNotFoundError"

export type WorktreeError = {
  readonly _tag: "WorktreeError"
  readonly name: "WorktreeError"
  readonly data: { readonly message: string; readonly forceRequired?: boolean | undefined }
}
export const isWorktreeError = (value: unknown): value is WorktreeError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "WorktreeError"

export type VcsInitNotSupportedError = {
  readonly _tag: "VcsInitNotSupportedError"
  readonly providerID: string
  readonly message: string
}
export const isVcsInitNotSupportedError = (value: unknown): value is VcsInitNotSupportedError =>
  typeof value === "object" && value !== null && "_tag" in value && value["_tag"] === "VcsInitNotSupportedError"

export type ServerInfoOutput = ServerInfo

export type ServerPairOutput = PairingCode

export type ServerConnectInput = { readonly code: { readonly code: string }["code"] }

export type ServerConnectOutput = PairingSession

export type LocationGetInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type LocationGetOutput = LocationPublicInfo

export type LocationReloadOutput = void

export type AgentListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type AgentListOutput = { location: LocationPublicRef; data: Array<AgentInfo> }

export type AgentManagedInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type AgentManagedOutput = Array<AgentManaged>

export type AgentGetInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type AgentGetOutput = { location: LocationPublicRef; data: AgentInfo }

export type AgentManagedGetInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type AgentManagedGetOutput = AgentManaged

export type AgentCreateInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly id: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["id"]
  readonly scope: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["scope"]
  readonly description?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["description"]
  readonly mode: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["mode"]
  readonly system?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["system"]
  readonly hidden?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["hidden"]
  readonly color?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["color"]
  readonly steps?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["steps"]
  readonly routing?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["routing"]
  readonly permissions?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["permissions"]
  readonly icon?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["icon"]
  readonly capabilities?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["capabilities"]
  readonly tools?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["tools"]
  readonly skills?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["skills"]
  readonly delegation?: {
    readonly id: string
    readonly scope: "global" | "project"
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
  }["delegation"]
}

export type AgentCreateOutput = AgentManaged

export type AgentUpdateInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly description?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["description"]
  readonly mode: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["mode"]
  readonly system?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["system"]
  readonly hidden?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["hidden"]
  readonly color?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["color"]
  readonly steps?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["steps"]
  readonly routing?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["routing"]
  readonly permissions?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["permissions"]
  readonly icon?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["icon"]
  readonly capabilities?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["capabilities"]
  readonly tools?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["tools"]
  readonly skills?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["skills"]
  readonly delegation?: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["delegation"]
  readonly revision: {
    readonly description?: string | null
    readonly mode: "subagent" | "primary" | "all"
    readonly system?: string | null
    readonly hidden?: boolean | null
    readonly color?: string | null
    readonly steps?: number | null
    readonly routing?: {
      readonly mode: "automatic" | "preferred" | "fixed"
      readonly preferred?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly allowProviders?: ReadonlyArray<string>
      readonly denyProviders?: ReadonlyArray<string>
      readonly denyModels?: ReadonlyArray<{
        readonly id: string
        readonly providerID: string
        readonly variant?: string
      }>
      readonly requireTools?: boolean
      readonly requireInput?: ReadonlyArray<string>
      readonly minContext?: number
      readonly maxInputCostPerMillionTokens?: number
    } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly icon?: string | null
    readonly capabilities?: ReadonlyArray<string> | null
    readonly tools?: ReadonlyArray<string> | null
    readonly skills?: ReadonlyArray<string> | null
    readonly delegation?: {
      readonly maxDepth?: number
      readonly allow?: ReadonlyArray<string>
      readonly auto?: boolean
    } | null
    readonly revision: string
  }["revision"]
}

export type AgentUpdateOutput = AgentManaged

export type AgentDuplicateInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly id: { readonly id: string; readonly scope: "global" | "project" }["id"]
  readonly scope: { readonly id: string; readonly scope: "global" | "project" }["scope"]
}

export type AgentDuplicateOutput = AgentManaged

export type AgentEnableInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly revision: { readonly revision: string }["revision"]
}

export type AgentEnableOutput = AgentManaged

export type AgentDisableInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly revision: { readonly revision: string }["revision"]
}

export type AgentDisableOutput = AgentManaged

export type AgentResetInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly revision: { readonly revision: string }["revision"]
}

export type AgentResetOutput = AgentManaged

export type AgentDeleteInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly revision: string
  }["location"]
  readonly revision: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly revision: string
  }["revision"]
}

export type AgentDeleteOutput = void

export type AgentHistoryInput = {
  readonly agentID: { readonly agentID: string }["agentID"]
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly limit?: number | undefined
  }["location"]
  readonly limit?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly limit?: number | undefined
  }["limit"]
}

export type AgentHistoryOutput = { data: Array<AgentHistoryEntry> }["data"]

export type PluginListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type PluginListOutput = { location: LocationPublicRef; data: Array<PluginInfo> }

export type PluginCheckInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly target?: { readonly target?: string | undefined }["target"]
}

export type PluginCheckOutput = { location: LocationPublicRef; data: Array<PluginInfo> }

export type PluginUpdateInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly targets: {
    readonly targets: ReadonlyArray<string>
    readonly approvals: { readonly [x: string]: string }
  }["targets"]
  readonly approvals: {
    readonly targets: ReadonlyArray<string>
    readonly approvals: { readonly [x: string]: string }
  }["approvals"]
}

export type PluginUpdateOutput = void

export type PluginPreviewInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly source: {
    readonly source:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
  }["source"]
}

export type PluginPreviewOutput = { location: LocationPublicRef; data: PluginPreview }

export type PluginApprovalInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly action: {
    readonly action: "install" | "update" | "uninstall" | "enable"
    readonly source?:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly target?: string
  }["action"]
  readonly source?: {
    readonly action: "install" | "update" | "uninstall" | "enable"
    readonly source?:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly target?: string
  }["source"]
  readonly options?: {
    readonly action: "install" | "update" | "uninstall" | "enable"
    readonly source?:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly target?: string
  }["options"]
  readonly target?: {
    readonly action: "install" | "update" | "uninstall" | "enable"
    readonly source?:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly target?: string
  }["target"]
}

export type PluginApprovalOutput = { location: LocationPublicRef; data: ExtensionApprovalView }

export type PluginInstallInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly source: {
    readonly source:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly approval: string
  }["source"]
  readonly options?: {
    readonly source:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly approval: string
  }["options"]
  readonly approval: {
    readonly source:
      | { readonly type: "package"; readonly package: string }
      | { readonly type: "local"; readonly path: string }
    readonly options?: { readonly [x: string]: JsonValue }
    readonly approval: string
  }["approval"]
}

export type PluginInstallOutput = void

export type PluginRemoveInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly target: { readonly target: string; readonly approval: string }["target"]
  readonly approval: { readonly target: string; readonly approval: string }["approval"]
}

export type PluginRemoveOutput = void

export type PluginEnabledInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly target: { readonly target: string; readonly enabled: boolean; readonly approval?: string }["target"]
  readonly enabled: { readonly target: string; readonly enabled: boolean; readonly approval?: string }["enabled"]
  readonly approval?: { readonly target: string; readonly enabled: boolean; readonly approval?: string }["approval"]
}

export type PluginEnabledOutput = void

export type PluginConfigureInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly target: { readonly target: string; readonly options: { readonly [x: string]: unknown } }["target"]
  readonly options: { readonly target: string; readonly options: { readonly [x: string]: unknown } }["options"]
}

export type PluginConfigureOutput = void

export type ServerExtensionApprovalListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ServerExtensionApprovalListOutput = { location: LocationPublicRef; data: Array<ExtensionApprovalView> }

export type ServerExtensionApprovalDecideInput = {
  readonly approvalID: { readonly approvalID: string }["approvalID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly decision: {
    readonly decision: "approve" | "deny"
    readonly reason?: string
    readonly proof?: { readonly signature: string; readonly signedAt: number }
  }["decision"]
  readonly reason?: {
    readonly decision: "approve" | "deny"
    readonly reason?: string
    readonly proof?: { readonly signature: string; readonly signedAt: number }
  }["reason"]
  readonly proof?: {
    readonly decision: "approve" | "deny"
    readonly reason?: string
    readonly proof?: { readonly signature: string; readonly signedAt: number }
  }["proof"]
}

export type ServerExtensionApprovalDecideOutput = { location: LocationPublicRef; data: ExtensionApprovalView }

export type ServerExtensionApprovalCancelInput = {
  readonly approvalID: { readonly approvalID: string }["approvalID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ServerExtensionApprovalCancelOutput = { location: LocationPublicRef; data: ExtensionApprovalView }

export type ServerExtensionAuditInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ServerExtensionAuditOutput = { location: LocationPublicRef; data: Array<ExtensionApprovalAuditEvent> }

export type SessionListInput = {
  readonly limit?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["limit"]
  readonly order?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["order"]
  readonly search?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["search"]
  readonly parentID?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["parentID"]
  readonly archived?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["archived"]
  readonly projectV2?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["projectV2"]
  readonly directory?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["directory"]
  readonly project?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["project"]
  readonly subpath?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["subpath"]
  readonly cursor?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly search?: string | undefined
    readonly parentID?: string | null | undefined
    readonly archived?: boolean | undefined
    readonly projectV2?: string | null | undefined
    readonly directory?: string | undefined
    readonly project?: string | undefined
    readonly subpath?: string | undefined
    readonly cursor?: string | undefined
  }["cursor"]
}

export type SessionListOutput = SessionsResponse

export type SessionStatsInput = {
  readonly from?: {
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly project?: string | undefined
    readonly timezone?: string | undefined
    readonly tools?: "none" | "summary" | "detail" | undefined
  }["from"]
  readonly to?: {
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly project?: string | undefined
    readonly timezone?: string | undefined
    readonly tools?: "none" | "summary" | "detail" | undefined
  }["to"]
  readonly project?: {
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly project?: string | undefined
    readonly timezone?: string | undefined
    readonly tools?: "none" | "summary" | "detail" | undefined
  }["project"]
  readonly timezone?: {
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly project?: string | undefined
    readonly timezone?: string | undefined
    readonly tools?: "none" | "summary" | "detail" | undefined
  }["timezone"]
  readonly tools?: {
    readonly from?: number | undefined
    readonly to?: number | undefined
    readonly project?: string | undefined
    readonly timezone?: string | undefined
    readonly tools?: "none" | "summary" | "detail" | undefined
  }["tools"]
}

export type SessionStatsOutput = { data: SessionStatsInfo }["data"]

export type SessionCreateInput = {
  readonly id?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["id"]
  readonly parentID?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["parentID"]
  readonly title?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["title"]
  readonly agent?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["agent"]
  readonly model?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["model"]
  readonly location?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["location"]
  readonly metadata?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["metadata"]
  readonly permissions?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["permissions"]
  readonly projectV2ID?: {
    readonly id?: string | null
    readonly parentID?: string | null
    readonly title?: string | null
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly location?: { readonly directory: string } | null
    readonly metadata?: { readonly [x: string]: JsonValue } | null
    readonly permissions?: ReadonlyArray<{
      readonly action: string
      readonly resource: string
      readonly effect: "allow" | "deny" | "ask"
    }> | null
    readonly projectV2ID?: string | null
  }["projectV2ID"]
}

export type SessionCreateOutput = { data: SessionInfo }["data"]

export type SessionImportInput = {
  readonly info: {
    readonly info: {
      readonly id: string
      readonly parentID?: string
      readonly fork?: {
        readonly sessionID: string
        readonly boundary:
          | { readonly type: "before"; readonly messageID: string }
          | { readonly type: "through"; readonly messageID: string }
      }
      readonly projectID: string
      readonly projectV2ID?: string
      readonly agent?: string
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly cost: number
      readonly tokens: {
        readonly input: number
        readonly output: number
        readonly reasoning: number
        readonly cache: { readonly read: number; readonly write: number }
      }
      readonly outcome?: "succeeded" | "failed" | "interrupted"
      readonly time: {
        readonly created: number
        readonly updated: number
        readonly idle?: number
        readonly viewed?: number
        readonly archived?: number
      }
      readonly title?: string
      readonly subpath?: string
      readonly metadata?: { readonly [x: string]: JsonValue }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly revert?: {
        readonly messageID: string
        readonly partID?: string
        readonly snapshot?: string
        readonly files?: ReadonlyArray<{
          readonly file: string
          readonly patch: string
          readonly additions: number
          readonly deletions: number
          readonly status: "added" | "deleted" | "modified"
        }>
        readonly result?: string
      }
      readonly location: { readonly directory: string }
    }
    readonly messages: ReadonlyArray<JsonValue>
    readonly location?: { readonly directory: string } | null
  }["info"]
  readonly messages: {
    readonly info: {
      readonly id: string
      readonly parentID?: string
      readonly fork?: {
        readonly sessionID: string
        readonly boundary:
          | { readonly type: "before"; readonly messageID: string }
          | { readonly type: "through"; readonly messageID: string }
      }
      readonly projectID: string
      readonly projectV2ID?: string
      readonly agent?: string
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly cost: number
      readonly tokens: {
        readonly input: number
        readonly output: number
        readonly reasoning: number
        readonly cache: { readonly read: number; readonly write: number }
      }
      readonly outcome?: "succeeded" | "failed" | "interrupted"
      readonly time: {
        readonly created: number
        readonly updated: number
        readonly idle?: number
        readonly viewed?: number
        readonly archived?: number
      }
      readonly title?: string
      readonly subpath?: string
      readonly metadata?: { readonly [x: string]: JsonValue }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly revert?: {
        readonly messageID: string
        readonly partID?: string
        readonly snapshot?: string
        readonly files?: ReadonlyArray<{
          readonly file: string
          readonly patch: string
          readonly additions: number
          readonly deletions: number
          readonly status: "added" | "deleted" | "modified"
        }>
        readonly result?: string
      }
      readonly location: { readonly directory: string }
    }
    readonly messages: ReadonlyArray<JsonValue>
    readonly location?: { readonly directory: string } | null
  }["messages"]
  readonly location?: {
    readonly info: {
      readonly id: string
      readonly parentID?: string
      readonly fork?: {
        readonly sessionID: string
        readonly boundary:
          | { readonly type: "before"; readonly messageID: string }
          | { readonly type: "through"; readonly messageID: string }
      }
      readonly projectID: string
      readonly projectV2ID?: string
      readonly agent?: string
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly cost: number
      readonly tokens: {
        readonly input: number
        readonly output: number
        readonly reasoning: number
        readonly cache: { readonly read: number; readonly write: number }
      }
      readonly outcome?: "succeeded" | "failed" | "interrupted"
      readonly time: {
        readonly created: number
        readonly updated: number
        readonly idle?: number
        readonly viewed?: number
        readonly archived?: number
      }
      readonly title?: string
      readonly subpath?: string
      readonly metadata?: { readonly [x: string]: JsonValue }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly revert?: {
        readonly messageID: string
        readonly partID?: string
        readonly snapshot?: string
        readonly files?: ReadonlyArray<{
          readonly file: string
          readonly patch: string
          readonly additions: number
          readonly deletions: number
          readonly status: "added" | "deleted" | "modified"
        }>
        readonly result?: string
      }
      readonly location: { readonly directory: string }
    }
    readonly messages: ReadonlyArray<JsonValue>
    readonly location?: { readonly directory: string } | null
  }["location"]
}

export type SessionImportOutput = { data: SessionInfo }["data"]

export type SessionExportInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly sanitize?: { readonly sanitize?: boolean | undefined }["sanitize"]
}

export type SessionExportOutput = { data: SessionTransferData }["data"]

export type SessionActiveOutput = { data: { [x: SessionID]: SessionActive } }["data"]

export type SessionGetInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionGetOutput = { data: SessionInfo }["data"]

export type SessionRemoveInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionRemoveOutput = void

export type SessionForkInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly before?: { readonly before?: string | undefined }["before"]
}

export type SessionForkOutput = { data: SessionInfo }["data"]

export type SessionSwitchAgentInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly agent: { readonly agent: string }["agent"]
}

export type SessionSwitchAgentOutput = void

export type SessionSwitchModelInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly model: {
    readonly model: { readonly id: string; readonly providerID: string; readonly variant?: string }
  }["model"]
}

export type SessionSwitchModelOutput = void

export type SessionUpdateInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly title?: {
    readonly title?: string | undefined
    readonly metadata?: { readonly [x: string]: JsonValue } | undefined
    readonly permissions?:
      | ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>
      | undefined
    readonly archived?: boolean | undefined
    readonly projectV2ID?: string | null | undefined
  }["title"]
  readonly metadata?: {
    readonly title?: string | undefined
    readonly metadata?: { readonly [x: string]: JsonValue } | undefined
    readonly permissions?:
      | ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>
      | undefined
    readonly archived?: boolean | undefined
    readonly projectV2ID?: string | null | undefined
  }["metadata"]
  readonly permissions?: {
    readonly title?: string | undefined
    readonly metadata?: { readonly [x: string]: JsonValue } | undefined
    readonly permissions?:
      | ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>
      | undefined
    readonly archived?: boolean | undefined
    readonly projectV2ID?: string | null | undefined
  }["permissions"]
  readonly archived?: {
    readonly title?: string | undefined
    readonly metadata?: { readonly [x: string]: JsonValue } | undefined
    readonly permissions?:
      | ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>
      | undefined
    readonly archived?: boolean | undefined
    readonly projectV2ID?: string | null | undefined
  }["archived"]
  readonly projectV2ID?: {
    readonly title?: string | undefined
    readonly metadata?: { readonly [x: string]: JsonValue } | undefined
    readonly permissions?:
      | ReadonlyArray<{ readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }>
      | undefined
    readonly archived?: boolean | undefined
    readonly projectV2ID?: string | null | undefined
  }["projectV2ID"]
}

export type SessionUpdateOutput = void

export type SessionQueueInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly held: { readonly held: boolean }["held"]
}

export type SessionQueueOutput = void

export type SessionMoveInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly directory: { readonly directory: string; readonly delivery?: ("steer" | "queue") | undefined }["directory"]
  readonly delivery?: { readonly directory: string; readonly delivery?: ("steer" | "queue") | undefined }["delivery"]
}

export type SessionMoveOutput = void

export type SessionPromptInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["id"]
  readonly text: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["text"]
  readonly files?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["files"]
  readonly agents?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["agents"]
  readonly skills?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["skills"]
  readonly quotes?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["quotes"]
  readonly metadata?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["metadata"]
  readonly delivery?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["delivery"]
  readonly resume?: {
    readonly id?: string | null
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["resume"]
}

export type SessionPromptOutput = { data: SessionInboxUser }["data"]

export type SessionCommandInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly name: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["name"]
  readonly text: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["text"]
  readonly files?: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["files"]
  readonly agents?: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["agents"]
  readonly skills?: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["skills"]
  readonly quotes?: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["quotes"]
  readonly delivery?: {
    readonly name: string
    readonly text: string
    readonly files?: ReadonlyArray<{
      readonly uri: string
      readonly name?: string
      readonly description?: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly agents?: ReadonlyArray<{
      readonly name: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly skills?: ReadonlyArray<{
      readonly id: string
      readonly mention?: { readonly start: number; readonly end: number; readonly text: string }
    }>
    readonly quotes?: ReadonlyArray<{
      readonly sessionID: string
      readonly messageID: string
      readonly role: "user" | "assistant"
      readonly text?: string
    }>
    readonly delivery?: ("steer" | "queue") | null
  }["delivery"]
}

export type SessionCommandOutput = void

export type SessionSkillInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id: { readonly id: string; readonly resume?: boolean | undefined }["id"]
  readonly resume?: { readonly id: string; readonly resume?: boolean | undefined }["resume"]
}

export type SessionSkillOutput = void

export type SessionSyntheticInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id?: {
    readonly id?: string | null
    readonly text: string
    readonly description?: string | null
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["id"]
  readonly text: {
    readonly id?: string | null
    readonly text: string
    readonly description?: string | null
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["text"]
  readonly description?: {
    readonly id?: string | null
    readonly text: string
    readonly description?: string | null
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["description"]
  readonly metadata?: {
    readonly id?: string | null
    readonly text: string
    readonly description?: string | null
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["metadata"]
  readonly delivery?: {
    readonly id?: string | null
    readonly text: string
    readonly description?: string | null
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["delivery"]
  readonly resume?: {
    readonly id?: string | null
    readonly text: string
    readonly description?: string | null
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly delivery?: ("steer" | "queue") | null
    readonly resume?: boolean | null
  }["resume"]
}

export type SessionSyntheticOutput = { data: SessionInboxSynthetic }["data"]

export type SessionShellInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id?: { readonly id?: string | undefined; readonly command: string }["id"]
  readonly command: { readonly id?: string | undefined; readonly command: string }["command"]
}

export type SessionShellOutput = void

export type SessionCompactInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id?: { readonly id?: string | undefined; readonly delivery?: ("steer" | "queue") | undefined }["id"]
  readonly delivery?: {
    readonly id?: string | undefined
    readonly delivery?: ("steer" | "queue") | undefined
  }["delivery"]
}

export type SessionCompactOutput = { data: SessionInboxCompaction }["data"]

export type SessionWaitInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionWaitOutput = void

export type SessionRevertStageInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly messageID: {
    readonly messageID: string
    readonly files?: boolean | undefined
    readonly paths?: ReadonlyArray<string> | undefined
  }["messageID"]
  readonly files?: {
    readonly messageID: string
    readonly files?: boolean | undefined
    readonly paths?: ReadonlyArray<string> | undefined
  }["files"]
  readonly paths?: {
    readonly messageID: string
    readonly files?: boolean | undefined
    readonly paths?: ReadonlyArray<string> | undefined
  }["paths"]
}

export type SessionRevertStageOutput = { data: SessionRevert }["data"]

export type SessionRevertClearInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionRevertClearOutput = void

export type SessionRevertCommitInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionRevertCommitOutput = void

export type SessionRevertUndoInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionRevertUndoOutput = { data: Array<RelativePath> }["data"]

export type SessionContextInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionContextOutput = { data: Array<SessionMessageInfo> }["data"]

export type SessionDiffInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly from?: {
    readonly from?: string | undefined
    readonly to?: string | undefined
    readonly context?: number | undefined
  }["from"]
  readonly to?: {
    readonly from?: string | undefined
    readonly to?: string | undefined
    readonly context?: number | undefined
  }["to"]
  readonly context?: {
    readonly from?: string | undefined
    readonly to?: string | undefined
    readonly context?: number | undefined
  }["context"]
}

export type SessionDiffOutput = { data: Array<FileDiffInfo> }["data"]

export type SessionInboxListInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionInboxListOutput = { data: Array<SessionInboxInfo> }["data"]

export type SessionInboxCancelInput = {
  readonly sessionID: { readonly sessionID: string; readonly inboxID: string }["sessionID"]
  readonly inboxID: { readonly sessionID: string; readonly inboxID: string }["inboxID"]
}

export type SessionInboxCancelOutput = void

export type SessionInboxUpdateInput = {
  readonly sessionID: { readonly sessionID: string; readonly inboxID: string }["sessionID"]
  readonly inboxID: { readonly sessionID: string; readonly inboxID: string }["inboxID"]
  readonly delivery: { readonly delivery: "steer" | "queue" }["delivery"]
}

export type SessionInboxUpdateOutput = void

export type SessionInboxReorderInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly ids: { readonly ids: ReadonlyArray<string> }["ids"]
}

export type SessionInboxReorderOutput = { data: Array<SessionInboxInfo> }["data"]

export type SessionInstructionsEntryListInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionInstructionsEntryListOutput = { data: Array<InstructionEntryInfo> }["data"]

export type SessionInstructionsEntryPutInput = {
  readonly sessionID: { readonly sessionID: string; readonly key: string }["sessionID"]
  readonly key: { readonly sessionID: string; readonly key: string }["key"]
  readonly value: { readonly value: JsonValue }["value"]
}

export type SessionInstructionsEntryPutOutput = void

export type SessionInstructionsEntryRemoveInput = {
  readonly sessionID: { readonly sessionID: string; readonly key: string }["sessionID"]
  readonly key: { readonly sessionID: string; readonly key: string }["key"]
}

export type SessionInstructionsEntryRemoveOutput = void

export type SessionGenerateInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly prompt: { readonly prompt: string }["prompt"]
}

export type SessionGenerateOutput = SessionGenerateResponse["data"]

export type SessionLogInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly after?: { readonly after?: number | undefined; readonly follow?: boolean | undefined }["after"]
  readonly follow?: { readonly after?: number | undefined; readonly follow?: boolean | undefined }["follow"]
}

export type SessionLogOutput = SessionLogItem

export type SessionInterruptInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly resume?: { readonly resume?: boolean | undefined }["resume"]
}

export type SessionInterruptOutput = SessionInterruptResponse

export type SessionTaskListInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionTaskListOutput = TaskPlanViewSnapshot

export type SessionTaskControlInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: {
    readonly planID: string
    readonly taskID?: string
    readonly action: "pause" | "resume" | "retry" | "cancel" | "skip" | "approve" | "deny"
    readonly reason?: string
  }["planID"]
  readonly taskID?: {
    readonly planID: string
    readonly taskID?: string
    readonly action: "pause" | "resume" | "retry" | "cancel" | "skip" | "approve" | "deny"
    readonly reason?: string
  }["taskID"]
  readonly action: {
    readonly planID: string
    readonly taskID?: string
    readonly action: "pause" | "resume" | "retry" | "cancel" | "skip" | "approve" | "deny"
    readonly reason?: string
  }["action"]
  readonly reason?: {
    readonly planID: string
    readonly taskID?: string
    readonly action: "pause" | "resume" | "retry" | "cancel" | "skip" | "approve" | "deny"
    readonly reason?: string
  }["reason"]
}

export type SessionTaskControlOutput = TaskPlanViewControlResponse

export type SessionTaskReviseInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: {
    readonly planID: string
    readonly baseRevision: number
    readonly operations: ReadonlyArray<
      | {
          readonly type: "add"
          readonly task: {
            readonly id: string
            readonly parent?: string
            readonly description: string
            readonly objective: string
            readonly type: "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"
            readonly agent: string
            readonly capabilities: ReadonlyArray<string>
            readonly dependencies: ReadonlyArray<string>
            readonly expectedOutput: string
            readonly acceptance?: string
            readonly priority?: number
            readonly status:
              | "pending"
              | "ready"
              | "waiting"
              | "waiting_for_approval"
              | "running"
              | "paused"
              | "completed"
              | "failed"
              | "cancelled"
              | "skipped"
              | "interrupted"
            readonly access: "none" | "read" | "write"
            readonly cost?: { readonly steps: number; readonly tokens: number }
          }
        }
      | {
          readonly type: "update"
          readonly taskID: string
          readonly description?: string
          readonly objective?: string
          readonly acceptance?: string
          readonly agent?: string
        }
      | { readonly type: "remove"; readonly taskID: string }
      | { readonly type: "skip"; readonly taskID: string }
      | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
      | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: ReadonlyArray<string> }
      | { readonly type: "reorder"; readonly order: ReadonlyArray<string> }
    >
    readonly apply?: boolean
    readonly reason?: string
    readonly actor?: string
  }["planID"]
  readonly baseRevision: {
    readonly planID: string
    readonly baseRevision: number
    readonly operations: ReadonlyArray<
      | {
          readonly type: "add"
          readonly task: {
            readonly id: string
            readonly parent?: string
            readonly description: string
            readonly objective: string
            readonly type: "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"
            readonly agent: string
            readonly capabilities: ReadonlyArray<string>
            readonly dependencies: ReadonlyArray<string>
            readonly expectedOutput: string
            readonly acceptance?: string
            readonly priority?: number
            readonly status:
              | "pending"
              | "ready"
              | "waiting"
              | "waiting_for_approval"
              | "running"
              | "paused"
              | "completed"
              | "failed"
              | "cancelled"
              | "skipped"
              | "interrupted"
            readonly access: "none" | "read" | "write"
            readonly cost?: { readonly steps: number; readonly tokens: number }
          }
        }
      | {
          readonly type: "update"
          readonly taskID: string
          readonly description?: string
          readonly objective?: string
          readonly acceptance?: string
          readonly agent?: string
        }
      | { readonly type: "remove"; readonly taskID: string }
      | { readonly type: "skip"; readonly taskID: string }
      | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
      | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: ReadonlyArray<string> }
      | { readonly type: "reorder"; readonly order: ReadonlyArray<string> }
    >
    readonly apply?: boolean
    readonly reason?: string
    readonly actor?: string
  }["baseRevision"]
  readonly operations: {
    readonly planID: string
    readonly baseRevision: number
    readonly operations: ReadonlyArray<
      | {
          readonly type: "add"
          readonly task: {
            readonly id: string
            readonly parent?: string
            readonly description: string
            readonly objective: string
            readonly type: "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"
            readonly agent: string
            readonly capabilities: ReadonlyArray<string>
            readonly dependencies: ReadonlyArray<string>
            readonly expectedOutput: string
            readonly acceptance?: string
            readonly priority?: number
            readonly status:
              | "pending"
              | "ready"
              | "waiting"
              | "waiting_for_approval"
              | "running"
              | "paused"
              | "completed"
              | "failed"
              | "cancelled"
              | "skipped"
              | "interrupted"
            readonly access: "none" | "read" | "write"
            readonly cost?: { readonly steps: number; readonly tokens: number }
          }
        }
      | {
          readonly type: "update"
          readonly taskID: string
          readonly description?: string
          readonly objective?: string
          readonly acceptance?: string
          readonly agent?: string
        }
      | { readonly type: "remove"; readonly taskID: string }
      | { readonly type: "skip"; readonly taskID: string }
      | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
      | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: ReadonlyArray<string> }
      | { readonly type: "reorder"; readonly order: ReadonlyArray<string> }
    >
    readonly apply?: boolean
    readonly reason?: string
    readonly actor?: string
  }["operations"]
  readonly apply?: {
    readonly planID: string
    readonly baseRevision: number
    readonly operations: ReadonlyArray<
      | {
          readonly type: "add"
          readonly task: {
            readonly id: string
            readonly parent?: string
            readonly description: string
            readonly objective: string
            readonly type: "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"
            readonly agent: string
            readonly capabilities: ReadonlyArray<string>
            readonly dependencies: ReadonlyArray<string>
            readonly expectedOutput: string
            readonly acceptance?: string
            readonly priority?: number
            readonly status:
              | "pending"
              | "ready"
              | "waiting"
              | "waiting_for_approval"
              | "running"
              | "paused"
              | "completed"
              | "failed"
              | "cancelled"
              | "skipped"
              | "interrupted"
            readonly access: "none" | "read" | "write"
            readonly cost?: { readonly steps: number; readonly tokens: number }
          }
        }
      | {
          readonly type: "update"
          readonly taskID: string
          readonly description?: string
          readonly objective?: string
          readonly acceptance?: string
          readonly agent?: string
        }
      | { readonly type: "remove"; readonly taskID: string }
      | { readonly type: "skip"; readonly taskID: string }
      | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
      | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: ReadonlyArray<string> }
      | { readonly type: "reorder"; readonly order: ReadonlyArray<string> }
    >
    readonly apply?: boolean
    readonly reason?: string
    readonly actor?: string
  }["apply"]
  readonly reason?: {
    readonly planID: string
    readonly baseRevision: number
    readonly operations: ReadonlyArray<
      | {
          readonly type: "add"
          readonly task: {
            readonly id: string
            readonly parent?: string
            readonly description: string
            readonly objective: string
            readonly type: "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"
            readonly agent: string
            readonly capabilities: ReadonlyArray<string>
            readonly dependencies: ReadonlyArray<string>
            readonly expectedOutput: string
            readonly acceptance?: string
            readonly priority?: number
            readonly status:
              | "pending"
              | "ready"
              | "waiting"
              | "waiting_for_approval"
              | "running"
              | "paused"
              | "completed"
              | "failed"
              | "cancelled"
              | "skipped"
              | "interrupted"
            readonly access: "none" | "read" | "write"
            readonly cost?: { readonly steps: number; readonly tokens: number }
          }
        }
      | {
          readonly type: "update"
          readonly taskID: string
          readonly description?: string
          readonly objective?: string
          readonly acceptance?: string
          readonly agent?: string
        }
      | { readonly type: "remove"; readonly taskID: string }
      | { readonly type: "skip"; readonly taskID: string }
      | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
      | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: ReadonlyArray<string> }
      | { readonly type: "reorder"; readonly order: ReadonlyArray<string> }
    >
    readonly apply?: boolean
    readonly reason?: string
    readonly actor?: string
  }["reason"]
  readonly actor?: {
    readonly planID: string
    readonly baseRevision: number
    readonly operations: ReadonlyArray<
      | {
          readonly type: "add"
          readonly task: {
            readonly id: string
            readonly parent?: string
            readonly description: string
            readonly objective: string
            readonly type: "investigation" | "review" | "implementation" | "documentation" | "verification" | "other"
            readonly agent: string
            readonly capabilities: ReadonlyArray<string>
            readonly dependencies: ReadonlyArray<string>
            readonly expectedOutput: string
            readonly acceptance?: string
            readonly priority?: number
            readonly status:
              | "pending"
              | "ready"
              | "waiting"
              | "waiting_for_approval"
              | "running"
              | "paused"
              | "completed"
              | "failed"
              | "cancelled"
              | "skipped"
              | "interrupted"
            readonly access: "none" | "read" | "write"
            readonly cost?: { readonly steps: number; readonly tokens: number }
          }
        }
      | {
          readonly type: "update"
          readonly taskID: string
          readonly description?: string
          readonly objective?: string
          readonly acceptance?: string
          readonly agent?: string
        }
      | { readonly type: "remove"; readonly taskID: string }
      | { readonly type: "skip"; readonly taskID: string }
      | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
      | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: ReadonlyArray<string> }
      | { readonly type: "reorder"; readonly order: ReadonlyArray<string> }
    >
    readonly apply?: boolean
    readonly reason?: string
    readonly actor?: string
  }["actor"]
}

export type SessionTaskReviseOutput = TaskPlanRevisionResponse

export type SessionTaskHistoryInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string }["planID"]
}

export type SessionTaskHistoryOutput = TaskHistoryHistory

export type SessionTaskVerificationInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string }["planID"]
}

export type SessionTaskVerificationOutput = TaskVerificationReport

export type SessionTaskInvestigationsInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string }["planID"]
}

export type SessionTaskInvestigationsOutput = InvestigationReport

export type SessionTaskRemediateInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string; readonly investigationID: string }["planID"]
  readonly investigationID: { readonly planID: string; readonly investigationID: string }["investigationID"]
}

export type SessionTaskRemediateOutput = InvestigationRemediationResponse

export type SessionTaskReplayInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: {
    readonly planID: string
    readonly cursor?: string | undefined
    readonly direction?: ("first" | "next" | "previous" | "last" | "jump") | undefined
    readonly limit?: number | undefined
    readonly left?: string | undefined
    readonly right?: string | undefined
  }["planID"]
  readonly cursor?: {
    readonly planID: string
    readonly cursor?: string | undefined
    readonly direction?: ("first" | "next" | "previous" | "last" | "jump") | undefined
    readonly limit?: number | undefined
    readonly left?: string | undefined
    readonly right?: string | undefined
  }["cursor"]
  readonly direction?: {
    readonly planID: string
    readonly cursor?: string | undefined
    readonly direction?: ("first" | "next" | "previous" | "last" | "jump") | undefined
    readonly limit?: number | undefined
    readonly left?: string | undefined
    readonly right?: string | undefined
  }["direction"]
  readonly limit?: {
    readonly planID: string
    readonly cursor?: string | undefined
    readonly direction?: ("first" | "next" | "previous" | "last" | "jump") | undefined
    readonly limit?: number | undefined
    readonly left?: string | undefined
    readonly right?: string | undefined
  }["limit"]
  readonly left?: {
    readonly planID: string
    readonly cursor?: string | undefined
    readonly direction?: ("first" | "next" | "previous" | "last" | "jump") | undefined
    readonly limit?: number | undefined
    readonly left?: string | undefined
    readonly right?: string | undefined
  }["left"]
  readonly right?: {
    readonly planID: string
    readonly cursor?: string | undefined
    readonly direction?: ("first" | "next" | "previous" | "last" | "jump") | undefined
    readonly limit?: number | undefined
    readonly left?: string | undefined
    readonly right?: string | undefined
  }["right"]
}

export type SessionTaskReplayOutput = ReplaySnapshot

export type SessionTaskRestartInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string; readonly checkpointID: string; readonly approve?: boolean }["planID"]
  readonly checkpointID: {
    readonly planID: string
    readonly checkpointID: string
    readonly approve?: boolean
  }["checkpointID"]
  readonly approve?: { readonly planID: string; readonly checkpointID: string; readonly approve?: boolean }["approve"]
}

export type SessionTaskRestartOutput = ReplayRestartResponse

export type SessionTaskCorrectInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string; readonly taskID?: string }["planID"]
  readonly taskID?: { readonly planID: string; readonly taskID?: string }["taskID"]
}

export type SessionTaskCorrectOutput = TaskVerificationCorrectionResponse

export type SessionTaskExportInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly planID: { readonly planID: string; readonly format: "markdown" | "json" }["planID"]
  readonly format: { readonly planID: string; readonly format: "markdown" | "json" }["format"]
}

export type SessionTaskExportOutput = TaskHistoryExport

export type SessionBackgroundInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionBackgroundOutput = void

export type SessionMessageGetInput = {
  readonly sessionID: { readonly sessionID: string; readonly messageID: string }["sessionID"]
  readonly messageID: { readonly sessionID: string; readonly messageID: string }["messageID"]
}

export type SessionMessageGetOutput = { data: SessionMessageInfo }["data"]

export type SessionFormListInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type SessionFormListOutput = { data: Array<FormInfo> }["data"]

export type SessionFormCreateInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id?: {
    readonly id?: string | null
    readonly title: string
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly fields: readonly [
      (
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      ),
      ...Array<
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      >,
    ]
  }["id"]
  readonly title: {
    readonly id?: string | null
    readonly title: string
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly fields: readonly [
      (
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      ),
      ...Array<
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      >,
    ]
  }["title"]
  readonly metadata?: {
    readonly id?: string | null
    readonly title: string
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly fields: readonly [
      (
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      ),
      ...Array<
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      >,
    ]
  }["metadata"]
  readonly fields: {
    readonly id?: string | null
    readonly title: string
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly fields: readonly [
      (
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      ),
      ...Array<
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "string"
            readonly format?: "email" | "uri" | "date" | "date-time"
            readonly minLength?: number
            readonly maxLength?: number
            readonly pattern?: string
            readonly placeholder?: string
            readonly default?: string
            readonly options?: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly custom?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "number"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "integer"
            readonly minimum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly maximum?: number | "Infinity" | "-Infinity" | "NaN"
            readonly default?: number | "Infinity" | "-Infinity" | "NaN"
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "boolean"
            readonly default?: boolean
          }
        | {
            readonly key: string
            readonly title?: string
            readonly description?: string
            readonly required?: boolean
            readonly hidden?: boolean
            readonly when?: ReadonlyArray<{
              readonly key: string
              readonly op: "eq" | "neq"
              readonly value: string | number | "Infinity" | "-Infinity" | "NaN" | boolean
            }>
            readonly type: "multiselect"
            readonly options: ReadonlyArray<{
              readonly value: string
              readonly label: string
              readonly description?: string
            }>
            readonly minItems?: number
            readonly maxItems?: number
            readonly custom?: boolean
            readonly default?: ReadonlyArray<string>
          }
        | {
            readonly key: string
            readonly type: "external"
            readonly url: string
            readonly title?: string
            readonly description?: string
          }
      >,
    ]
  }["fields"]
}

export type SessionFormCreateOutput = { data: FormInfo }["data"]

export type SessionFormGetInput = {
  readonly sessionID: { readonly sessionID: string; readonly formID: string }["sessionID"]
  readonly formID: { readonly sessionID: string; readonly formID: string }["formID"]
}

export type SessionFormGetOutput = { data: FormDetail }["data"]

export type SessionFormReplyInput = {
  readonly sessionID: { readonly sessionID: string; readonly formID: string }["sessionID"]
  readonly formID: { readonly sessionID: string; readonly formID: string }["formID"]
  readonly answer: {
    readonly answer: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> }
  }["answer"]
}

export type SessionFormReplyOutput = void

export type SessionFormCancelInput = {
  readonly sessionID: { readonly sessionID: string; readonly formID: string }["sessionID"]
  readonly formID: { readonly sessionID: string; readonly formID: string }["formID"]
  readonly message?: { readonly message?: string | undefined }["message"]
}

export type SessionFormCancelOutput = void

export type SessionEnvironmentInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly variables: { readonly variables: { readonly [x: string]: string } }["variables"]
}

export type SessionEnvironmentOutput = void

export type SessionViewInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly idle: { readonly idle: number }["idle"]
}

export type SessionViewOutput = void

export type MessageListInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly limit?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly cursor?: string | undefined
    readonly type?:
      | "agent-switched"
      | "model-switched"
      | "location-switched"
      | "user"
      | "synthetic"
      | "system"
      | "skill"
      | "shell"
      | "assistant"
      | "compaction"
      | "idle"
      | undefined
  }["limit"]
  readonly order?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly cursor?: string | undefined
    readonly type?:
      | "agent-switched"
      | "model-switched"
      | "location-switched"
      | "user"
      | "synthetic"
      | "system"
      | "skill"
      | "shell"
      | "assistant"
      | "compaction"
      | "idle"
      | undefined
  }["order"]
  readonly cursor?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly cursor?: string | undefined
    readonly type?:
      | "agent-switched"
      | "model-switched"
      | "location-switched"
      | "user"
      | "synthetic"
      | "system"
      | "skill"
      | "shell"
      | "assistant"
      | "compaction"
      | "idle"
      | undefined
  }["cursor"]
  readonly type?: {
    readonly limit?: number | undefined
    readonly order?: "asc" | "desc" | undefined
    readonly cursor?: string | undefined
    readonly type?:
      | "agent-switched"
      | "model-switched"
      | "location-switched"
      | "user"
      | "synthetic"
      | "system"
      | "skill"
      | "shell"
      | "assistant"
      | "compaction"
      | "idle"
      | undefined
  }["type"]
}

export type MessageListOutput = SessionMessagesResponse

export type ModelListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ModelListOutput = { location: LocationPublicRef; data: Array<ModelInfo> }

export type ModelDefaultInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ModelDefaultOutput = { location: LocationPublicRef; data: ModelInfo | null }

export type GenerateTextInput = {
  readonly prompt: {
    readonly prompt: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
  }["prompt"]
  readonly model?: {
    readonly prompt: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
  }["model"]
}

export type GenerateTextOutput = GenerateTextResponse["data"]

export type VoiceModelsOutput = VoiceModelsResponse["data"]

export type VoiceSessionInput = {
  readonly model: {
    readonly model: string
    readonly session?: { readonly [x: string]: unknown } | undefined
    readonly transport:
      | { readonly type: "webrtc"; readonly sdp: string; readonly dcid?: number | undefined }
      | { readonly type: "websocket" }
  }["model"]
  readonly session?: {
    readonly model: string
    readonly session?: { readonly [x: string]: unknown } | undefined
    readonly transport:
      | { readonly type: "webrtc"; readonly sdp: string; readonly dcid?: number | undefined }
      | { readonly type: "websocket" }
  }["session"]
  readonly transport: {
    readonly model: string
    readonly session?: { readonly [x: string]: unknown } | undefined
    readonly transport:
      | { readonly type: "webrtc"; readonly sdp: string; readonly dcid?: number | undefined }
      | { readonly type: "websocket" }
  }["transport"]
}

export type VoiceSessionOutput = VoiceSessionResponse["data"]

export type ProviderListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ProviderListOutput = { location: LocationPublicRef; data: Array<ProviderInfo> }

export type ProviderHealthInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ProviderHealthOutput = { location: LocationPublicRef; data: Array<ProviderHealthInfo> }

export type ProviderGetInput = {
  readonly providerID: { readonly providerID: string }["providerID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ProviderGetOutput = { location: LocationPublicRef; data: ProviderInfo }

export type IntegrationListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type IntegrationListOutput = { location: LocationPublicRef; data: Array<IntegrationInfo> }

export type IntegrationGetInput = {
  readonly integrationID: { readonly integrationID: string }["integrationID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type IntegrationGetOutput = { location: LocationPublicRef; data: IntegrationInfo }

export type IntegrationWellknownAddInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly url: { readonly url: string }["url"]
}

export type IntegrationWellknownAddOutput = void

export type IntegrationConnectKeyInput = {
  readonly integrationID: { readonly integrationID: string }["integrationID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly key: {
    readonly key: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["key"]
  readonly answer?: {
    readonly key: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["answer"]
  readonly label?: {
    readonly key: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["label"]
}

export type IntegrationConnectKeyOutput = void

export type IntegrationConnectExternalInput = {
  readonly integrationID: { readonly integrationID: string }["integrationID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly methodID: {
    readonly methodID: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["methodID"]
  readonly answer?: {
    readonly methodID: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["answer"]
  readonly label?: {
    readonly methodID: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["label"]
}

export type IntegrationConnectExternalOutput = void

export type IntegrationOauthConnectInput = {
  readonly integrationID: { readonly integrationID: string }["integrationID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly methodID: {
    readonly methodID: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["methodID"]
  readonly answer?: {
    readonly methodID: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["answer"]
  readonly label?: {
    readonly methodID: string
    readonly answer?: { readonly [x: string]: string | number | boolean | ReadonlyArray<string> } | undefined
    readonly label?: string | undefined
  }["label"]
}

export type IntegrationOauthConnectOutput = { location: LocationPublicRef; data: IntegrationAttempt }

export type IntegrationOauthStatusInput = {
  readonly integrationID: { readonly integrationID: string; readonly attemptID: string }["integrationID"]
  readonly attemptID: { readonly integrationID: string; readonly attemptID: string }["attemptID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type IntegrationOauthStatusOutput = { location: LocationPublicRef; data: IntegrationAttemptStatus }

export type IntegrationOauthCompleteInput = {
  readonly integrationID: { readonly integrationID: string; readonly attemptID: string }["integrationID"]
  readonly attemptID: { readonly integrationID: string; readonly attemptID: string }["attemptID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly code?: { readonly code?: string | undefined }["code"]
}

export type IntegrationOauthCompleteOutput = void

export type IntegrationOauthCancelInput = {
  readonly integrationID: { readonly integrationID: string; readonly attemptID: string }["integrationID"]
  readonly attemptID: { readonly integrationID: string; readonly attemptID: string }["attemptID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type IntegrationOauthCancelOutput = void

export type IntegrationCommandConnectInput = {
  readonly integrationID: { readonly integrationID: string }["integrationID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly methodID: { readonly methodID: string; readonly label?: string | undefined }["methodID"]
  readonly label?: { readonly methodID: string; readonly label?: string | undefined }["label"]
}

export type IntegrationCommandConnectOutput = { location: LocationPublicRef; data: IntegrationCommandAttempt }

export type IntegrationCommandStatusInput = {
  readonly integrationID: { readonly integrationID: string; readonly attemptID: string }["integrationID"]
  readonly attemptID: { readonly integrationID: string; readonly attemptID: string }["attemptID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type IntegrationCommandStatusOutput = { location: LocationPublicRef; data: IntegrationCommandAttemptStatus }

export type IntegrationCommandCancelInput = {
  readonly integrationID: { readonly integrationID: string; readonly attemptID: string }["integrationID"]
  readonly attemptID: { readonly integrationID: string; readonly attemptID: string }["attemptID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type IntegrationCommandCancelOutput = void

export type McpListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type McpListOutput = { location: LocationPublicRef; data: Array<McpServer> }

export type McpAddInput = {
  readonly server: { readonly server: string }["server"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly config: {
    readonly config:
      | {
          readonly type: "local"
          readonly command: ReadonlyArray<string>
          readonly cwd?: string
          readonly environment?: { readonly [x: string]: string }
          readonly disabled?: boolean
          readonly codemode?: boolean
          readonly timeout?: { readonly startup?: number; readonly catalog?: number; readonly execution?: number }
          readonly protocol?: "legacy" | "auto" | "2026-07-28"
        }
      | {
          readonly type: "remote"
          readonly url: string
          readonly headers?: { readonly [x: string]: string }
          readonly oauth?:
            | {
                readonly client_id?: string
                readonly client_secret?: string
                readonly scope?: string
                readonly callback_port?: number
                readonly redirect_uri?: string
                readonly auth_server_metadata_url?: string
              }
            | false
          readonly disabled?: boolean
          readonly codemode?: boolean
          readonly timeout?: { readonly startup?: number; readonly catalog?: number; readonly execution?: number }
          readonly protocol?: "legacy" | "auto" | "2026-07-28"
        }
  }["config"]
}

export type McpAddOutput = void

export type McpRemoveInput = {
  readonly server: { readonly server: string }["server"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type McpRemoveOutput = void

export type McpConnectInput = {
  readonly server: { readonly server: string }["server"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type McpConnectOutput = void

export type McpDisconnectInput = {
  readonly server: { readonly server: string }["server"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type McpDisconnectOutput = void

export type McpToolsInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type McpToolsOutput = { location: LocationPublicRef; data: Array<McpServerTools> }

export type McpSaveInput = {
  readonly server: { readonly server: string }["server"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly config: {
    readonly config:
      | {
          readonly type: "local"
          readonly command: ReadonlyArray<string>
          readonly cwd?: string
          readonly environment?: { readonly [x: string]: string }
          readonly disabled?: boolean
          readonly codemode?: boolean
          readonly timeout?: { readonly startup?: number; readonly catalog?: number; readonly execution?: number }
          readonly protocol?: "legacy" | "auto" | "2026-07-28"
        }
      | {
          readonly type: "remote"
          readonly url: string
          readonly headers?: { readonly [x: string]: string }
          readonly oauth?:
            | {
                readonly client_id?: string
                readonly client_secret?: string
                readonly scope?: string
                readonly callback_port?: number
                readonly redirect_uri?: string
                readonly auth_server_metadata_url?: string
              }
            | false
          readonly disabled?: boolean
          readonly codemode?: boolean
          readonly timeout?: { readonly startup?: number; readonly catalog?: number; readonly execution?: number }
          readonly protocol?: "legacy" | "auto" | "2026-07-28"
        }
    readonly scope: "global" | "project"
  }["config"]
  readonly scope: {
    readonly config:
      | {
          readonly type: "local"
          readonly command: ReadonlyArray<string>
          readonly cwd?: string
          readonly environment?: { readonly [x: string]: string }
          readonly disabled?: boolean
          readonly codemode?: boolean
          readonly timeout?: { readonly startup?: number; readonly catalog?: number; readonly execution?: number }
          readonly protocol?: "legacy" | "auto" | "2026-07-28"
        }
      | {
          readonly type: "remote"
          readonly url: string
          readonly headers?: { readonly [x: string]: string }
          readonly oauth?:
            | {
                readonly client_id?: string
                readonly client_secret?: string
                readonly scope?: string
                readonly callback_port?: number
                readonly redirect_uri?: string
                readonly auth_server_metadata_url?: string
              }
            | false
          readonly disabled?: boolean
          readonly codemode?: boolean
          readonly timeout?: { readonly startup?: number; readonly catalog?: number; readonly execution?: number }
          readonly protocol?: "legacy" | "auto" | "2026-07-28"
        }
    readonly scope: "global" | "project"
  }["scope"]
}

export type McpSaveOutput = void

export type McpDeleteInput = {
  readonly server: { readonly server: string }["server"]
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly scope: "global" | "project"
  }["location"]
  readonly scope: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly scope: "global" | "project"
  }["scope"]
}

export type McpDeleteOutput = void

export type McpResourceCatalogInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type McpResourceCatalogOutput = { location: LocationPublicRef; data: McpResourceCatalog }

export type McpClientTokenInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly name: string
  }["location"]
  readonly name: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly name: string
  }["name"]
  readonly "x-openbots-ticket"?: { readonly "x-openbots-ticket"?: string | undefined }["x-openbots-ticket"]
}

export type McpClientTokenOutput = { location: LocationPublicRef; data: PtyTicketConnectToken }

export type CredentialListOutput = { data: Array<CredentialEntry> }["data"]

export type CredentialCreateInput = {
  readonly id?: {
    readonly id?: string
    readonly integrationID: string
    readonly label?: string
    readonly value:
      | {
          readonly type: "oauth"
          readonly methodID: string
          readonly refresh: string
          readonly access: string
          readonly expires: number
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
      | { readonly type: "key"; readonly key: string; readonly metadata?: { readonly [x: string]: JsonValue } }
      | {
          readonly type: "external"
          readonly methodID: string
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
    readonly activate?: boolean
  }["id"]
  readonly integrationID: {
    readonly id?: string
    readonly integrationID: string
    readonly label?: string
    readonly value:
      | {
          readonly type: "oauth"
          readonly methodID: string
          readonly refresh: string
          readonly access: string
          readonly expires: number
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
      | { readonly type: "key"; readonly key: string; readonly metadata?: { readonly [x: string]: JsonValue } }
      | {
          readonly type: "external"
          readonly methodID: string
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
    readonly activate?: boolean
  }["integrationID"]
  readonly label?: {
    readonly id?: string
    readonly integrationID: string
    readonly label?: string
    readonly value:
      | {
          readonly type: "oauth"
          readonly methodID: string
          readonly refresh: string
          readonly access: string
          readonly expires: number
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
      | { readonly type: "key"; readonly key: string; readonly metadata?: { readonly [x: string]: JsonValue } }
      | {
          readonly type: "external"
          readonly methodID: string
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
    readonly activate?: boolean
  }["label"]
  readonly value: {
    readonly id?: string
    readonly integrationID: string
    readonly label?: string
    readonly value:
      | {
          readonly type: "oauth"
          readonly methodID: string
          readonly refresh: string
          readonly access: string
          readonly expires: number
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
      | { readonly type: "key"; readonly key: string; readonly metadata?: { readonly [x: string]: JsonValue } }
      | {
          readonly type: "external"
          readonly methodID: string
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
    readonly activate?: boolean
  }["value"]
  readonly activate?: {
    readonly id?: string
    readonly integrationID: string
    readonly label?: string
    readonly value:
      | {
          readonly type: "oauth"
          readonly methodID: string
          readonly refresh: string
          readonly access: string
          readonly expires: number
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
      | { readonly type: "key"; readonly key: string; readonly metadata?: { readonly [x: string]: JsonValue } }
      | {
          readonly type: "external"
          readonly methodID: string
          readonly metadata?: { readonly [x: string]: JsonValue }
        }
    readonly activate?: boolean
  }["activate"]
}

export type CredentialCreateOutput = { data: CredentialEntry }["data"]

export type CredentialUpdateInput = {
  readonly credentialID: { readonly credentialID: string }["credentialID"]
  readonly label: { readonly label: string }["label"]
}

export type CredentialUpdateOutput = void

export type CredentialActivateInput = { readonly credentialID: { readonly credentialID: string }["credentialID"] }

export type CredentialActivateOutput = void

export type CredentialRemoveInput = { readonly credentialID: { readonly credentialID: string }["credentialID"] }

export type CredentialRemoveOutput = void

export type EnvironmentListInput = {
  readonly search?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["search"]
  readonly type?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["type"]
  readonly filter?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["filter"]
  readonly projectID?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["projectID"]
  readonly profile?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["profile"]
  readonly integration?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["integration"]
  readonly page?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["page"]
  readonly pageSize?: {
    readonly search?: string | undefined
    readonly type?: ("text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number") | undefined
    readonly filter?: ("all" | "secret" | "nonsecret" | "global" | "project") | undefined
    readonly projectID?: string | undefined
    readonly profile?: string | undefined
    readonly integration?: string | undefined
    readonly page?: string | undefined
    readonly pageSize?: string | undefined
  }["pageSize"]
}

export type EnvironmentListOutput = { data: EnvironmentPage }["data"]

export type EnvironmentGetInput = { readonly variableID: { readonly variableID: string }["variableID"] }

export type EnvironmentGetOutput = { data: EnvironmentEntry }["data"]

export type EnvironmentCreateInput = {
  readonly id?: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["id"]
  readonly key: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["key"]
  readonly type: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["type"]
  readonly value: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["value"]
  readonly description?: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["description"]
  readonly scope?: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["scope"]
  readonly projectID?: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["projectID"]
  readonly profile?: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["profile"]
  readonly integration?: {
    readonly id?: string
    readonly key: string
    readonly type: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value: string
    readonly description?: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
  }["integration"]
}

export type EnvironmentCreateOutput = { data: EnvironmentEntry }["data"]

export type EnvironmentUpdateInput = {
  readonly variableID: { readonly variableID: string }["variableID"]
  readonly type?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["type"]
  readonly value?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["value"]
  readonly description?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["description"]
  readonly scope?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["scope"]
  readonly projectID?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["projectID"]
  readonly profile?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["profile"]
  readonly integration?: {
    readonly type?: "text" | "password" | "api_key" | "token" | "secret" | "json" | "boolean" | "number"
    readonly value?: string
    readonly description?: string | null
    readonly scope?: "global" | "project"
    readonly projectID?: string | null
    readonly profile?: string
    readonly integration?: string | null
  }["integration"]
}

export type EnvironmentUpdateOutput = { data: EnvironmentEntry }["data"]

export type EnvironmentRemoveInput = { readonly variableID: { readonly variableID: string }["variableID"] }

export type EnvironmentRemoveOutput = void

export type EnvironmentOptionsInput = { readonly projectID?: { readonly projectID?: string | undefined }["projectID"] }

export type EnvironmentOptionsOutput = { data: EnvironmentOptionsOutput2 }["data"]

export type EnvironmentDefaultsInput = { readonly projectID?: { readonly projectID?: string | undefined }["projectID"] }

export type EnvironmentDefaultsOutput = { data: EnvironmentDefaultsOutput2 }["data"]

export type EnvironmentSetDefaultsInput = {
  readonly projectID?: {
    readonly projectID?: string
    readonly environment?: string | null
    readonly integrations?: { readonly [x: string]: string | null }
  }["projectID"]
  readonly environment?: {
    readonly projectID?: string
    readonly environment?: string | null
    readonly integrations?: { readonly [x: string]: string | null }
  }["environment"]
  readonly integrations?: {
    readonly projectID?: string
    readonly environment?: string | null
    readonly integrations?: { readonly [x: string]: string | null }
  }["integrations"]
}

export type EnvironmentSetDefaultsOutput = { data: EnvironmentDefaultsOutput2 }["data"]

export type EnvironmentExportInput = {
  readonly projectID?: { readonly projectID?: string; readonly profile?: string }["projectID"]
  readonly profile?: { readonly projectID?: string; readonly profile?: string }["profile"]
}

export type EnvironmentExportOutput = { data: EnvironmentExportOutput2 }["data"]

export type EnvironmentImportInput = {
  readonly content: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["content"]
  readonly format: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["format"]
  readonly scope?: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["scope"]
  readonly projectID?: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["projectID"]
  readonly profile?: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["profile"]
  readonly integration?: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["integration"]
  readonly overwrite?: {
    readonly content: string
    readonly format: "dotenv" | "json"
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly profile?: string
    readonly integration?: string
    readonly overwrite?: boolean
  }["overwrite"]
}

export type EnvironmentImportOutput = { data: EnvironmentImportOutput2 }["data"]

export type EnvironmentRevealInput = { readonly variableID: { readonly variableID: string }["variableID"] }

export type EnvironmentRevealOutput = { data: EnvironmentRevealOutput2 }["data"]

export type ScheduleListOutput = { data: Array<ScheduleInfo> }["data"]

export type ScheduleCreateInput = {
  readonly title: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["title"]
  readonly prompt: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["prompt"]
  readonly agent?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["agent"]
  readonly model?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["model"]
  readonly projectID?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["projectID"]
  readonly kind: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["kind"]
  readonly at?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["at"]
  readonly everyMinutes?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["everyMinutes"]
  readonly cron?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["cron"]
  readonly timezone?: {
    readonly title: string
    readonly prompt: string
    readonly agent?: string
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
    readonly projectID?: string
    readonly kind: "once" | "interval" | "cron"
    readonly at?: number
    readonly everyMinutes?: number
    readonly cron?: string
    readonly timezone?: string
  }["timezone"]
}

export type ScheduleCreateOutput = { data: ScheduleInfo }["data"]

export type ScheduleUpdateInput = {
  readonly scheduleID: { readonly scheduleID: string }["scheduleID"]
  readonly id: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["id"]
  readonly title?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["title"]
  readonly prompt?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["prompt"]
  readonly agent?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["agent"]
  readonly model?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["model"]
  readonly projectID?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["projectID"]
  readonly kind?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["kind"]
  readonly at?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["at"]
  readonly everyMinutes?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["everyMinutes"]
  readonly cron?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["cron"]
  readonly timezone?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["timezone"]
  readonly enabled?: {
    readonly id: string
    readonly title?: string
    readonly prompt?: string
    readonly agent?: string | null
    readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string } | null
    readonly projectID?: string | null
    readonly kind?: "once" | "interval" | "cron"
    readonly at?: number | null
    readonly everyMinutes?: number | null
    readonly cron?: string | null
    readonly timezone?: string
    readonly enabled?: boolean
  }["enabled"]
}

export type ScheduleUpdateOutput = { data: ScheduleInfo }["data"]

export type ScheduleRemoveInput = { readonly scheduleID: { readonly scheduleID: string }["scheduleID"] }

export type ScheduleRemoveOutput = void

export type SchedulePauseInput = { readonly scheduleID: { readonly scheduleID: string }["scheduleID"] }

export type SchedulePauseOutput = { data: ScheduleInfo }["data"]

export type ScheduleResumeInput = { readonly scheduleID: { readonly scheduleID: string }["scheduleID"] }

export type ScheduleResumeOutput = { data: ScheduleInfo }["data"]

export type ScheduleRunInput = { readonly scheduleID: { readonly scheduleID: string }["scheduleID"] }

export type ScheduleRunOutput = { data: ScheduleRun }["data"]

export type ScheduleCancelInput = { readonly scheduleID: { readonly scheduleID: string }["scheduleID"] }

export type ScheduleCancelOutput = void

export type ScheduleRunsInput = {
  readonly scheduleID: { readonly scheduleID: string }["scheduleID"]
  readonly limit?: { readonly limit?: string | undefined }["limit"]
}

export type ScheduleRunsOutput = { data: Array<ScheduleRun> }["data"]

export type ScheduleRetryInput = { readonly runID: { readonly runID: string }["runID"] }

export type ScheduleRetryOutput = { data: ScheduleRun }["data"]

export type ScheduleHealthOutput = { data: ScheduleHealth }["data"]

export type KnowledgeListInput = {
  readonly projectID?: { readonly projectID?: string | undefined; readonly search?: string | undefined }["projectID"]
  readonly search?: { readonly projectID?: string | undefined; readonly search?: string | undefined }["search"]
}

export type KnowledgeListOutput = { data: Array<KnowledgeEntry> }["data"]

export type KnowledgeCreateInput = {
  readonly title: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["title"]
  readonly content: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["content"]
  readonly contentType?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["contentType"]
  readonly category?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["category"]
  readonly tags?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["tags"]
  readonly scope?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["scope"]
  readonly projectID?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["projectID"]
  readonly source?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["source"]
  readonly sourceReference?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["sourceReference"]
  readonly sensitivity?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["sensitivity"]
  readonly credentialID?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["credentialID"]
  readonly expiresAt?: {
    readonly title: string
    readonly content: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string
    readonly tags?: ReadonlyArray<string>
    readonly scope?: "global" | "project"
    readonly projectID?: string
    readonly source?: "manual" | "chat" | "selection" | "import"
    readonly sourceReference?: string
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string
    readonly expiresAt?: number
  }["expiresAt"]
}

export type KnowledgeCreateOutput = { data: KnowledgeEntry }["data"]

export type KnowledgeUpdateInput = {
  readonly entryID: { readonly entryID: string }["entryID"]
  readonly id: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["id"]
  readonly projectID?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["projectID"]
  readonly title?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["title"]
  readonly content?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["content"]
  readonly contentType?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["contentType"]
  readonly category?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["category"]
  readonly tags?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["tags"]
  readonly sensitivity?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["sensitivity"]
  readonly credentialID?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["credentialID"]
  readonly expiresAt?: {
    readonly id: string
    readonly projectID?: string
    readonly title?: string
    readonly content?: string
    readonly contentType?:
      | "text"
      | "markdown"
      | "code"
      | "url"
      | "technical"
      | "instruction"
      | "troubleshooting"
      | "api"
      | "credential-reference"
    readonly category?: string | null
    readonly tags?: ReadonlyArray<string>
    readonly sensitivity?: "normal" | "sensitive"
    readonly credentialID?: string | null
    readonly expiresAt?: number | null
  }["expiresAt"]
}

export type KnowledgeUpdateOutput = { data: KnowledgeEntry }["data"]

export type KnowledgeRemoveInput = {
  readonly entryID: { readonly entryID: string }["entryID"]
  readonly projectID?: { readonly projectID?: string | undefined }["projectID"]
}

export type KnowledgeRemoveOutput = void

export type KnowledgeSearchInput = {
  readonly q: { readonly q: string; readonly projectID?: string | undefined; readonly limit?: string | undefined }["q"]
  readonly projectID?: {
    readonly q: string
    readonly projectID?: string | undefined
    readonly limit?: string | undefined
  }["projectID"]
  readonly limit?: {
    readonly q: string
    readonly projectID?: string | undefined
    readonly limit?: string | undefined
  }["limit"]
}

export type KnowledgeSearchOutput = { data: Array<KnowledgeSearchHit> }["data"]

export type KnowledgeStatsInput = { readonly projectID?: { readonly projectID?: string | undefined }["projectID"] }

export type KnowledgeStatsOutput = { data: KnowledgeStats }["data"]

export type KnowledgeFilesInput = { readonly projectID?: { readonly projectID?: string | undefined }["projectID"] }

export type KnowledgeFilesOutput = { data: Array<KnowledgeFile> }["data"]

export type KnowledgeUploadInput = {
  readonly name: {
    readonly name: string
    readonly data: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
  }["name"]
  readonly data: {
    readonly name: string
    readonly data: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
  }["data"]
  readonly scope?: {
    readonly name: string
    readonly data: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
  }["scope"]
  readonly projectID?: {
    readonly name: string
    readonly data: string
    readonly scope?: "global" | "project"
    readonly projectID?: string
  }["projectID"]
}

export type KnowledgeUploadOutput = { data: KnowledgeFile }["data"]

export type KnowledgeReindexInput = {
  readonly fileID: { readonly fileID: string }["fileID"]
  readonly projectID?: { readonly projectID?: string | undefined }["projectID"]
}

export type KnowledgeReindexOutput = { data: KnowledgeFile }["data"]

export type KnowledgeRemoveFileInput = {
  readonly fileID: { readonly fileID: string }["fileID"]
  readonly projectID?: { readonly projectID?: string | undefined }["projectID"]
}

export type KnowledgeRemoveFileOutput = void

export type CliListInput = { readonly refresh?: { readonly refresh?: "1" | undefined }["refresh"] }

export type CliListOutput = {
  data: Array<{
    id: string
    name: string
    providerID: string
    executable: string
    executablePath?: string
    pathSource: "auto" | "manual"
    custom: boolean
    approved: boolean
    transport: "one-shot" | "jsonl" | "http" | "none"
    documentation: string
    status:
      | "not_installed"
      | "not_authenticated"
      | "connecting"
      | "connected"
      | "expired"
      | "error"
      | "unsupported_version"
      | "unverified"
    installed: boolean
    version?: string
    auth: { status: "authenticated" | "unauthenticated" | "unknown"; method?: string; detail?: string }
    login: { supported: boolean; needsTerminal: boolean; command?: string }
    discovery: "official" | "catalog" | "none"
    message?: string
  }>
}["data"]

export type CliConfigureInput = {
  readonly cliID: { readonly cliID: string }["cliID"]
  readonly name?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["name"]
  readonly executable?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["executable"]
  readonly documentation?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["documentation"]
  readonly versionArgs?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["versionArgs"]
  readonly loginArgs?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["loginArgs"]
  readonly statusArgs?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["statusArgs"]
  readonly chatArgs?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["chatArgs"]
  readonly environment?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["environment"]
  readonly transport?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["transport"]
  readonly approve?: {
    readonly name?: string
    readonly executable?: string
    readonly documentation?: string
    readonly versionArgs?: ReadonlyArray<string>
    readonly loginArgs?: ReadonlyArray<string>
    readonly statusArgs?: ReadonlyArray<string>
    readonly chatArgs?: ReadonlyArray<string>
    readonly environment?: ReadonlyArray<string>
    readonly transport?: "one-shot" | "jsonl" | "http" | "none"
    readonly approve?: boolean
  }["approve"]
}

export type CliConfigureOutput = {
  data: {
    id: string
    name: string
    providerID: string
    executable: string
    executablePath?: string
    pathSource: "auto" | "manual"
    custom: boolean
    approved: boolean
    transport: "one-shot" | "jsonl" | "http" | "none"
    documentation: string
    status:
      | "not_installed"
      | "not_authenticated"
      | "connecting"
      | "connected"
      | "expired"
      | "error"
      | "unsupported_version"
      | "unverified"
    installed: boolean
    version?: string
    auth: { status: "authenticated" | "unauthenticated" | "unknown"; method?: string; detail?: string }
    login: { supported: boolean; needsTerminal: boolean; command?: string }
    discovery: "official" | "catalog" | "none"
    message?: string
  }
}["data"]

export type CliRemoveInput = { readonly cliID: { readonly cliID: string }["cliID"] }

export type CliRemoveOutput = void

export type CliLoginStartInput = { readonly cliID: { readonly cliID: string }["cliID"] }

export type CliLoginStartOutput = {
  data: {
    attemptID: CliAttemptID
    instructions: string
    url?: string
    time: { created: number | "Infinity" | "-Infinity" | "NaN"; expires: number | "Infinity" | "-Infinity" | "NaN" }
  }
}["data"]

export type CliLoginStatusInput = {
  readonly cliID: { readonly cliID: string; readonly attemptID: string }["cliID"]
  readonly attemptID: { readonly cliID: string; readonly attemptID: string }["attemptID"]
}

export type CliLoginStatusOutput = { data: CliAttemptStatus }["data"]

export type CliLoginCancelInput = {
  readonly cliID: { readonly cliID: string; readonly attemptID: string }["cliID"]
  readonly attemptID: { readonly cliID: string; readonly attemptID: string }["attemptID"]
}

export type CliLoginCancelOutput = void

export type CliModelsInput = { readonly cliID: { readonly cliID: string }["cliID"] }

export type CliModelsOutput = {
  data: {
    catalogVersion?: string
    models: Array<{
      id: string
      name: string
      providerID: string
      connection: "cli"
      cliID: string
      availability: "verified" | "unverified"
      contextWindow?: number | "Infinity" | "-Infinity" | "NaN"
      capabilities: Array<"text" | "reasoning" | "vision" | "tools" | "structured-output">
      default: boolean
      source: "cli" | "catalog"
      sourceURL?: string
    }>
    note?: string
  }
}["data"]

export type ServerCatalogReadOutput = CatalogView

export type ServerCatalogRefreshOutput = CatalogView

export type ProjectListInput = { readonly archived?: { readonly archived?: boolean | undefined }["archived"] }

export type ProjectListOutput = Array<Project>

export type ProjectProjectV2CreateInput = {
  readonly id?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["id"]
  readonly name: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["name"]
  readonly description?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["description"]
  readonly instructions?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["instructions"]
  readonly icon?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["icon"]
  readonly color?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["color"]
  readonly roots?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["roots"]
  readonly defaultRoot?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["defaultRoot"]
  readonly preferences?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["preferences"]
  readonly isPinned?: {
    readonly id?: string
    readonly name: string
    readonly description?: string
    readonly instructions?: string
    readonly icon?: string
    readonly color?: string
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    }
    readonly isPinned?: boolean
  }["isPinned"]
}

export type ProjectProjectV2CreateOutput = ProjectV2Info

export type ProjectProjectV2ListInput = { readonly archived?: { readonly archived?: boolean | undefined }["archived"] }

export type ProjectProjectV2ListOutput = Array<ProjectV2Info>

export type ProjectProjectV2GetInput = { readonly projectID: { readonly projectID: string }["projectID"] }

export type ProjectProjectV2GetOutput = ProjectV2Info

export type ProjectProjectV2UpdateInput = {
  readonly projectID: { readonly projectID: string }["projectID"]
  readonly name?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["name"]
  readonly description?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["description"]
  readonly instructions?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["instructions"]
  readonly icon?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["icon"]
  readonly color?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["color"]
  readonly roots?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["roots"]
  readonly defaultRoot?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["defaultRoot"]
  readonly removeRoots?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["removeRoots"]
  readonly reassignTo?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["reassignTo"]
  readonly preferences?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["preferences"]
  readonly isPinned?: {
    readonly name?: string
    readonly description?: string | null
    readonly instructions?: string | null
    readonly icon?: string | null
    readonly color?: string | null
    readonly roots?: ReadonlyArray<string>
    readonly defaultRoot?: string | null
    readonly removeRoots?: "block" | "detach" | "reassign"
    readonly reassignTo?: string
    readonly preferences?: {
      readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
      readonly permissions?: ReadonlyArray<{
        readonly action: string
        readonly resource: string
        readonly effect: "allow" | "deny" | "ask"
      }>
      readonly timelineDetail: JsonValue
      readonly skills?: ReadonlyArray<{ readonly id: string; readonly enabled: boolean }>
    } | null
    readonly isPinned?: boolean
  }["isPinned"]
}

export type ProjectProjectV2UpdateOutput = ProjectV2Info

export type ProjectProjectV2ArchiveInput = { readonly projectID: { readonly projectID: string }["projectID"] }

export type ProjectProjectV2ArchiveOutput = ProjectV2Info

export type ProjectProjectV2RestoreInput = { readonly projectID: { readonly projectID: string }["projectID"] }

export type ProjectProjectV2RestoreOutput = ProjectV2Info

export type ProjectApprovalGetInput = { readonly projectID: { readonly projectID: string }["projectID"] }

export type ProjectApprovalGetOutput = PermissionApprovalPolicy

export type ProjectApprovalUpdateInput = {
  readonly projectID: { readonly projectID: string }["projectID"]
  readonly mode: {
    readonly mode: "ask" | "allow" | "custom"
    readonly categories: {
      readonly file_delete?: ("ask" | "allow" | "deny") | null
      readonly folder_delete?: ("ask" | "allow" | "deny") | null
      readonly bulk_delete?: ("ask" | "allow" | "deny") | null
      readonly sensitive_overwrite?: ("ask" | "allow" | "deny") | null
      readonly destructive_git?: ("ask" | "allow" | "deny") | null
      readonly destructive_shell?: ("ask" | "allow" | "deny") | null
      readonly database_change?: ("ask" | "allow" | "deny") | null
      readonly project_worktree_delete?: ("ask" | "allow" | "deny") | null
      readonly mcp_operation?: ("ask" | "allow" | "deny") | null
      readonly external_cli_operation?: ("ask" | "allow" | "deny") | null
      readonly browser_action?: ("ask" | "allow" | "deny") | null
      readonly security_credential_change?: ("ask" | "allow" | "deny") | null
      readonly "extension.install"?: ("ask" | "allow" | "deny") | null
      readonly "extension.uninstall"?: ("ask" | "allow" | "deny") | null
      readonly "extension.update"?: ("ask" | "allow" | "deny") | null
      readonly "extension.source"?: ("ask" | "allow" | "deny") | null
      readonly "extension.execute"?: ("ask" | "allow" | "deny") | null
      readonly "extension.dependencies"?: ("ask" | "allow" | "deny") | null
      readonly "extension.credentials"?: ("ask" | "allow" | "deny") | null
      readonly "extension.submodules"?: ("ask" | "allow" | "deny") | null
    }
    readonly expectedRevision?: number
  }["mode"]
  readonly categories: {
    readonly mode: "ask" | "allow" | "custom"
    readonly categories: {
      readonly file_delete?: ("ask" | "allow" | "deny") | null
      readonly folder_delete?: ("ask" | "allow" | "deny") | null
      readonly bulk_delete?: ("ask" | "allow" | "deny") | null
      readonly sensitive_overwrite?: ("ask" | "allow" | "deny") | null
      readonly destructive_git?: ("ask" | "allow" | "deny") | null
      readonly destructive_shell?: ("ask" | "allow" | "deny") | null
      readonly database_change?: ("ask" | "allow" | "deny") | null
      readonly project_worktree_delete?: ("ask" | "allow" | "deny") | null
      readonly mcp_operation?: ("ask" | "allow" | "deny") | null
      readonly external_cli_operation?: ("ask" | "allow" | "deny") | null
      readonly browser_action?: ("ask" | "allow" | "deny") | null
      readonly security_credential_change?: ("ask" | "allow" | "deny") | null
      readonly "extension.install"?: ("ask" | "allow" | "deny") | null
      readonly "extension.uninstall"?: ("ask" | "allow" | "deny") | null
      readonly "extension.update"?: ("ask" | "allow" | "deny") | null
      readonly "extension.source"?: ("ask" | "allow" | "deny") | null
      readonly "extension.execute"?: ("ask" | "allow" | "deny") | null
      readonly "extension.dependencies"?: ("ask" | "allow" | "deny") | null
      readonly "extension.credentials"?: ("ask" | "allow" | "deny") | null
      readonly "extension.submodules"?: ("ask" | "allow" | "deny") | null
    }
    readonly expectedRevision?: number
  }["categories"]
  readonly expectedRevision?: {
    readonly mode: "ask" | "allow" | "custom"
    readonly categories: {
      readonly file_delete?: ("ask" | "allow" | "deny") | null
      readonly folder_delete?: ("ask" | "allow" | "deny") | null
      readonly bulk_delete?: ("ask" | "allow" | "deny") | null
      readonly sensitive_overwrite?: ("ask" | "allow" | "deny") | null
      readonly destructive_git?: ("ask" | "allow" | "deny") | null
      readonly destructive_shell?: ("ask" | "allow" | "deny") | null
      readonly database_change?: ("ask" | "allow" | "deny") | null
      readonly project_worktree_delete?: ("ask" | "allow" | "deny") | null
      readonly mcp_operation?: ("ask" | "allow" | "deny") | null
      readonly external_cli_operation?: ("ask" | "allow" | "deny") | null
      readonly browser_action?: ("ask" | "allow" | "deny") | null
      readonly security_credential_change?: ("ask" | "allow" | "deny") | null
      readonly "extension.install"?: ("ask" | "allow" | "deny") | null
      readonly "extension.uninstall"?: ("ask" | "allow" | "deny") | null
      readonly "extension.update"?: ("ask" | "allow" | "deny") | null
      readonly "extension.source"?: ("ask" | "allow" | "deny") | null
      readonly "extension.execute"?: ("ask" | "allow" | "deny") | null
      readonly "extension.dependencies"?: ("ask" | "allow" | "deny") | null
      readonly "extension.credentials"?: ("ask" | "allow" | "deny") | null
      readonly "extension.submodules"?: ("ask" | "allow" | "deny") | null
    }
    readonly expectedRevision?: number
  }["expectedRevision"]
}

export type ProjectApprovalUpdateOutput = PermissionApprovalPolicy

export type ProjectAuditListInput = {
  readonly projectID: { readonly projectID: string }["projectID"]
  readonly limit?: {
    readonly limit?: number | undefined
    readonly before?: number | undefined
    readonly beforeID?: string | undefined
  }["limit"]
  readonly before?: {
    readonly limit?: number | undefined
    readonly before?: number | undefined
    readonly beforeID?: string | undefined
  }["before"]
  readonly beforeID?: {
    readonly limit?: number | undefined
    readonly before?: number | undefined
    readonly beforeID?: string | undefined
  }["beforeID"]
}

export type ProjectAuditListOutput = Array<PermissionAuditInfo>

export type ProjectUpdateInput = {
  readonly projectID: { readonly projectID: string }["projectID"]
  readonly canonical?: {
    readonly canonical?: string
    readonly name?: string
    readonly icon?: { readonly url?: string; readonly override?: string; readonly color?: string }
    readonly commands?: { readonly start?: string }
  }["canonical"]
  readonly name?: {
    readonly canonical?: string
    readonly name?: string
    readonly icon?: { readonly url?: string; readonly override?: string; readonly color?: string }
    readonly commands?: { readonly start?: string }
  }["name"]
  readonly icon?: {
    readonly canonical?: string
    readonly name?: string
    readonly icon?: { readonly url?: string; readonly override?: string; readonly color?: string }
    readonly commands?: { readonly start?: string }
  }["icon"]
  readonly commands?: {
    readonly canonical?: string
    readonly name?: string
    readonly icon?: { readonly url?: string; readonly override?: string; readonly color?: string }
    readonly commands?: { readonly start?: string }
  }["commands"]
}

export type ProjectUpdateOutput = Project

export type FormListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type FormListOutput = { location: LocationPublicRef; data: Array<FormInfo> }

export type PermissionRequestListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type PermissionRequestListOutput = { location: LocationPublicRef; data: Array<PermissionRequest> }

export type PermissionSavedListInput = { readonly projectID?: { readonly projectID?: string | undefined }["projectID"] }

export type PermissionSavedListOutput = { data: Array<PermissionSavedInfo> }["data"]

export type PermissionSavedUpdateInput = {
  readonly id: { readonly id: string }["id"]
  readonly action?: { readonly action?: string | undefined; readonly resource?: string | undefined }["action"]
  readonly resource?: { readonly action?: string | undefined; readonly resource?: string | undefined }["resource"]
}

export type PermissionSavedUpdateOutput = { data: PermissionSavedInfo }["data"]

export type PermissionSavedRemoveInput = { readonly id: { readonly id: string }["id"] }

export type PermissionSavedRemoveOutput = void

export type PermissionCreateInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly id?: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["id"]
  readonly action: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["action"]
  readonly resources: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["resources"]
  readonly save?: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["save"]
  readonly metadata?: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["metadata"]
  readonly source?: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["source"]
  readonly agent?: {
    readonly id?: string | null
    readonly action: string
    readonly resources: ReadonlyArray<string>
    readonly save?: ReadonlyArray<string>
    readonly metadata?: { readonly [x: string]: JsonValue }
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly agent?: string | null
  }["agent"]
}

export type PermissionCreateOutput = { data: { id: PermissionID; effect: PermissionEffect } }["data"]

export type PermissionListInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type PermissionListOutput = { data: Array<PermissionRequest> }["data"]

export type PermissionGetInput = {
  readonly sessionID: { readonly sessionID: string; readonly requestID: string }["sessionID"]
  readonly requestID: { readonly sessionID: string; readonly requestID: string }["requestID"]
}

export type PermissionGetOutput = { data: PermissionRequest }["data"]

export type PermissionReplyInput = {
  readonly sessionID: { readonly sessionID: string; readonly requestID: string }["sessionID"]
  readonly requestID: { readonly sessionID: string; readonly requestID: string }["requestID"]
  readonly decision: {
    readonly decision: "once" | "always" | "reject"
    readonly message?: string | undefined
  }["decision"]
  readonly message?: {
    readonly decision: "once" | "always" | "reject"
    readonly message?: string | undefined
  }["message"]
}

export type PermissionReplyOutput = void

export type FileReadInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly path: string
}

export type FileReadOutput = globalThis.Uint8Array

export type FileListInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly path?: string | undefined
  }["location"]
  readonly path?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly path?: string | undefined
  }["path"]
}

export type FileListOutput = { location: LocationPublicRef; data: Array<FileSystemEntry> }

export type FileFindInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly query: string
    readonly type?: "file" | "directory" | undefined
    readonly limit?: number | undefined
  }["location"]
  readonly query: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly query: string
    readonly type?: "file" | "directory" | undefined
    readonly limit?: number | undefined
  }["query"]
  readonly type?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly query: string
    readonly type?: "file" | "directory" | undefined
    readonly limit?: number | undefined
  }["type"]
  readonly limit?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly query: string
    readonly type?: "file" | "directory" | undefined
    readonly limit?: number | undefined
  }["limit"]
}

export type FileFindOutput = { location: LocationPublicRef; data: Array<FileSystemEntry> }

export type FileWriteInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly path: string
  }["location"]
  readonly path: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly path: string
  }["path"]
  readonly payload: globalThis.Uint8Array
}

export type FileWriteOutput = { location: LocationPublicRef; data: FileSystemWrite }

export type CommandListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type CommandListOutput = { location: LocationPublicRef; data: Array<CommandInfo> }

export type SkillListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type SkillListOutput = { location: LocationPublicRef; data: Array<SkillInfo> }

export type SkillReadInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly path: { readonly path: string }["path"]
}

export type SkillReadOutput = SkillContent

export type SkillCreateInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly scope: {
    readonly scope: "global" | "project"
    readonly name: string
    readonly description: string
    readonly instructions: string
  }["scope"]
  readonly name: {
    readonly scope: "global" | "project"
    readonly name: string
    readonly description: string
    readonly instructions: string
  }["name"]
  readonly description: {
    readonly scope: "global" | "project"
    readonly name: string
    readonly description: string
    readonly instructions: string
  }["description"]
  readonly instructions: {
    readonly scope: "global" | "project"
    readonly name: string
    readonly description: string
    readonly instructions: string
  }["instructions"]
}

export type SkillCreateOutput = void

export type SkillUpdateInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly path: {
    readonly path: string
    readonly name?: string | undefined
    readonly description: string
    readonly instructions: string
    readonly revision: string
  }["path"]
  readonly name?: {
    readonly path: string
    readonly name?: string | undefined
    readonly description: string
    readonly instructions: string
    readonly revision: string
  }["name"]
  readonly description: {
    readonly path: string
    readonly name?: string | undefined
    readonly description: string
    readonly instructions: string
    readonly revision: string
  }["description"]
  readonly instructions: {
    readonly path: string
    readonly name?: string | undefined
    readonly description: string
    readonly instructions: string
    readonly revision: string
  }["instructions"]
  readonly revision: {
    readonly path: string
    readonly name?: string | undefined
    readonly description: string
    readonly instructions: string
    readonly revision: string
  }["revision"]
}

export type SkillUpdateOutput = void

export type SkillDeleteInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly path: { readonly path: string }["path"]
}

export type SkillDeleteOutput = void

export type SkillExportInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly path: { readonly path: string; readonly destination: string }["path"]
  readonly destination: { readonly path: string; readonly destination: string }["destination"]
}

export type SkillExportOutput = SkillExportResult

export type SkillImportPreviewInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly source: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
  }["source"]
  readonly scope: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
  }["scope"]
}

export type SkillImportPreviewOutput = SkillImportPreview

export type SkillImportApprovalInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly source: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
  }["source"]
  readonly scope: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
  }["scope"]
  readonly names: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
  }["names"]
}

export type SkillImportApprovalOutput = { location: LocationPublicRef; data: ExtensionApprovalView }

export type SkillImportInstallInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly source: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
    readonly replace: ReadonlyArray<string>
    readonly approval: string
  }["source"]
  readonly scope: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
    readonly replace: ReadonlyArray<string>
    readonly approval: string
  }["scope"]
  readonly names: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
    readonly replace: ReadonlyArray<string>
    readonly approval: string
  }["names"]
  readonly replace: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
    readonly replace: ReadonlyArray<string>
    readonly approval: string
  }["replace"]
  readonly approval: {
    readonly source:
      | { readonly type: "file"; readonly path: string }
      | { readonly type: "folder"; readonly path: string }
      | { readonly type: "zip"; readonly path: string }
      | {
          readonly type: "git"
          readonly url: string
          readonly subdirectory?: string | undefined
          readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string } | undefined
        }
    readonly scope: "global" | "project"
    readonly names: ReadonlyArray<string>
    readonly replace: ReadonlyArray<string>
    readonly approval: string
  }["approval"]
}

export type SkillImportInstallOutput = Array<SkillImportInstalledSkill>

export type RpcCallInput = {
  readonly rpcID: { readonly rpcID: string; readonly method: string }["rpcID"]
  readonly method: { readonly rpcID: string; readonly method: string }["method"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly input?: { readonly input: JsonValue }["input"]
}

export type RpcCallOutput = RpcOutput

export type EventSubscribeOutput = V2Event

export type PtyListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type PtyListOutput = { location: LocationPublicRef; data: Array<Pty> }

export type PtyCreateInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly command?: {
    readonly command?: string
    readonly args?: ReadonlyArray<string>
    readonly cwd?: string
    readonly title?: string
    readonly env?: { readonly [x: string]: string }
  }["command"]
  readonly args?: {
    readonly command?: string
    readonly args?: ReadonlyArray<string>
    readonly cwd?: string
    readonly title?: string
    readonly env?: { readonly [x: string]: string }
  }["args"]
  readonly cwd?: {
    readonly command?: string
    readonly args?: ReadonlyArray<string>
    readonly cwd?: string
    readonly title?: string
    readonly env?: { readonly [x: string]: string }
  }["cwd"]
  readonly title?: {
    readonly command?: string
    readonly args?: ReadonlyArray<string>
    readonly cwd?: string
    readonly title?: string
    readonly env?: { readonly [x: string]: string }
  }["title"]
  readonly env?: {
    readonly command?: string
    readonly args?: ReadonlyArray<string>
    readonly cwd?: string
    readonly title?: string
    readonly env?: { readonly [x: string]: string }
  }["env"]
}

export type PtyCreateOutput = { location: LocationPublicRef; data: Pty }

export type PtyGetInput = {
  readonly ptyID: { readonly ptyID: string }["ptyID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type PtyGetOutput = { location: LocationPublicRef; data: Pty }

export type PtyUpdateInput = {
  readonly ptyID: { readonly ptyID: string }["ptyID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly title?: {
    readonly title?: string
    readonly size?: { readonly rows: number; readonly cols: number }
  }["title"]
  readonly size?: { readonly title?: string; readonly size?: { readonly rows: number; readonly cols: number } }["size"]
}

export type PtyUpdateOutput = { location: LocationPublicRef; data: Pty }

export type PtyRemoveInput = {
  readonly ptyID: { readonly ptyID: string }["ptyID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type PtyRemoveOutput = void

export type PtyConnectTokenInput = {
  readonly ptyID: { readonly ptyID: string }["ptyID"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly "x-openbots-ticket"?: { readonly "x-openbots-ticket"?: string | undefined }["x-openbots-ticket"]
}

export type PtyConnectTokenOutput = { location: LocationPublicRef; data: PtyTicketConnectToken }

export type ExperimentalPersistentPtyReadInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly lines?: { readonly lines?: number | undefined }["lines"]
}

export type ExperimentalPersistentPtyReadOutput = { data: PersistentPtyReadResult | null }["data"]

export type ExperimentalPersistentPtyListInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type ExperimentalPersistentPtyListOutput = { data: Array<PersistentPtyInfo> }["data"]

export type ExperimentalPersistentPtyCreateInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly command?: {
    readonly command?: string
    readonly args: ReadonlyArray<string>
    readonly cwd?: string
    readonly title: string
    readonly env: { readonly [x: string]: string }
    readonly size?: { readonly cols: number; readonly rows: number }
  }["command"]
  readonly args: {
    readonly command?: string
    readonly args: ReadonlyArray<string>
    readonly cwd?: string
    readonly title: string
    readonly env: { readonly [x: string]: string }
    readonly size?: { readonly cols: number; readonly rows: number }
  }["args"]
  readonly cwd?: {
    readonly command?: string
    readonly args: ReadonlyArray<string>
    readonly cwd?: string
    readonly title: string
    readonly env: { readonly [x: string]: string }
    readonly size?: { readonly cols: number; readonly rows: number }
  }["cwd"]
  readonly title: {
    readonly command?: string
    readonly args: ReadonlyArray<string>
    readonly cwd?: string
    readonly title: string
    readonly env: { readonly [x: string]: string }
    readonly size?: { readonly cols: number; readonly rows: number }
  }["title"]
  readonly env: {
    readonly command?: string
    readonly args: ReadonlyArray<string>
    readonly cwd?: string
    readonly title: string
    readonly env: { readonly [x: string]: string }
    readonly size?: { readonly cols: number; readonly rows: number }
  }["env"]
  readonly size?: {
    readonly command?: string
    readonly args: ReadonlyArray<string>
    readonly cwd?: string
    readonly title: string
    readonly env: { readonly [x: string]: string }
    readonly size?: { readonly cols: number; readonly rows: number }
  }["size"]
}

export type ExperimentalPersistentPtyCreateOutput = { data: PersistentPtyInfo }["data"]

export type ExperimentalPersistentPtyShutdownOutput = void

export type ExperimentalPersistentPtyHandoffOutput = { handoff: PersistentPtyHandoff | null }

export type ExperimentalPersistentPtyGetInput = { readonly ptyID: { readonly ptyID: string }["ptyID"] }

export type ExperimentalPersistentPtyGetOutput = { data: PersistentPtyInfo }["data"]

export type ExperimentalPersistentPtyUpdateInput = {
  readonly ptyID: { readonly ptyID: string }["ptyID"]
  readonly attachmentID?: {
    readonly attachmentID?: string
    readonly size: { readonly cols: number; readonly rows: number }
  }["attachmentID"]
  readonly size: {
    readonly attachmentID?: string
    readonly size: { readonly cols: number; readonly rows: number }
  }["size"]
}

export type ExperimentalPersistentPtyUpdateOutput = { data: PersistentPtyInfo }["data"]

export type ExperimentalPersistentPtySnapshotInput = { readonly ptyID: { readonly ptyID: string }["ptyID"] }

export type ExperimentalPersistentPtySnapshotOutput = { data: PersistentPtySnapshot }["data"]

export type ExperimentalPersistentPtyRemoveInput = { readonly ptyID: { readonly ptyID: string }["ptyID"] }

export type ExperimentalPersistentPtyRemoveOutput = void

export type ExperimentalPersistentPtyConnectTokenInput = {
  readonly ptyID: { readonly ptyID: string }["ptyID"]
  readonly "x-openbots-ticket"?: { readonly "x-openbots-ticket"?: string | undefined }["x-openbots-ticket"]
}

export type ExperimentalPersistentPtyConnectTokenOutput = { data: PtyTicketConnectToken }["data"]

export type ShellListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ShellListOutput = { location: LocationPublicRef; data: Array<ShellInfo1> }

export type ShellCreateInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly command: {
    readonly command: string
    readonly cwd?: string
    readonly timeout?: number
    readonly metadata?: { readonly [x: string]: JsonValue }
  }["command"]
  readonly cwd?: {
    readonly command: string
    readonly cwd?: string
    readonly timeout?: number
    readonly metadata?: { readonly [x: string]: JsonValue }
  }["cwd"]
  readonly timeout?: {
    readonly command: string
    readonly cwd?: string
    readonly timeout?: number
    readonly metadata?: { readonly [x: string]: JsonValue }
  }["timeout"]
  readonly metadata?: {
    readonly command: string
    readonly cwd?: string
    readonly timeout?: number
    readonly metadata?: { readonly [x: string]: JsonValue }
  }["metadata"]
}

export type ShellCreateOutput = { location: LocationPublicRef; data: ShellInfo1 }

export type ShellGetInput = {
  readonly id: { readonly id: string }["id"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ShellGetOutput = { location: LocationPublicRef; data: ShellInfo1 }

export type ShellOutputInput = {
  readonly id: { readonly id: string }["id"]
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly cursor?: number | undefined
    readonly limit?: number | undefined
  }["location"]
  readonly cursor?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly cursor?: number | undefined
    readonly limit?: number | undefined
  }["cursor"]
  readonly limit?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly cursor?: number | undefined
    readonly limit?: number | undefined
  }["limit"]
}

export type ShellOutputOutput = {
  location: LocationPublicRef
  data: { output: string; cursor: number; size: number; truncated: boolean }
}

export type ShellRemoveInput = {
  readonly id: { readonly id: string }["id"]
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ShellRemoveOutput = void

export type TaskListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type TaskListOutput = { location: LocationPublicRef; data: TaskSnapshot }

export type RequirementGetInput = { readonly sessionID: { readonly sessionID: string }["sessionID"] }

export type RequirementGetOutput = { location: LocationPublicRef; data: RequirementClarification | null }

export type RequirementAnswerInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly specID: {
    readonly specID: string
    readonly expectedVersion: number
    readonly answers: ReadonlyArray<{
      readonly questionID: string
      readonly values: ReadonlyArray<string>
      readonly skipped: boolean
    }>
  }["specID"]
  readonly expectedVersion: {
    readonly specID: string
    readonly expectedVersion: number
    readonly answers: ReadonlyArray<{
      readonly questionID: string
      readonly values: ReadonlyArray<string>
      readonly skipped: boolean
    }>
  }["expectedVersion"]
  readonly answers: {
    readonly specID: string
    readonly expectedVersion: number
    readonly answers: ReadonlyArray<{
      readonly questionID: string
      readonly values: ReadonlyArray<string>
      readonly skipped: boolean
    }>
  }["answers"]
}

export type RequirementAnswerOutput = { location: LocationPublicRef; data: RequirementClarification }

export type RequirementCancelInput = {
  readonly sessionID: { readonly sessionID: string }["sessionID"]
  readonly specID: { readonly specID: string }["specID"]
}

export type RequirementCancelOutput = { location: LocationPublicRef; data: RequirementClarification }

export type ReferenceListInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ReferenceListOutput = { location: LocationPublicRef; data: Array<ReferenceInfo> }

export type WorktreeListInput = { readonly projectID: { readonly projectID: string }["projectID"] }

export type WorktreeListOutput = WorktreeList

export type WorktreeCreateInput = {
  readonly projectID: {
    readonly projectID: string
    readonly from?: string
    readonly branch?: string
    readonly directory?: string
    readonly name?: string
  }["projectID"]
  readonly from?: {
    readonly projectID: string
    readonly from?: string
    readonly branch?: string
    readonly directory?: string
    readonly name?: string
  }["from"]
  readonly branch?: {
    readonly projectID: string
    readonly from?: string
    readonly branch?: string
    readonly directory?: string
    readonly name?: string
  }["branch"]
  readonly directory?: {
    readonly projectID: string
    readonly from?: string
    readonly branch?: string
    readonly directory?: string
    readonly name?: string
  }["directory"]
  readonly name?: {
    readonly projectID: string
    readonly from?: string
    readonly branch?: string
    readonly directory?: string
    readonly name?: string
  }["name"]
}

export type WorktreeCreateOutput = WorktreeInfo

export type WorktreeRemoveInput = {
  readonly projectID: { readonly projectID: string; readonly directory: string; readonly force: boolean }["projectID"]
  readonly directory: { readonly projectID: string; readonly directory: string; readonly force: boolean }["directory"]
  readonly force: { readonly projectID: string; readonly directory: string; readonly force: boolean }["force"]
}

export type WorktreeRemoveOutput = void

export type WorktreeRefreshInput = { readonly projectID: { readonly projectID: string }["projectID"] }

export type WorktreeRefreshOutput = void

export type VcsInitInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly provider?: string | undefined
  }["location"]
  readonly provider?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly provider?: string | undefined
  }["provider"]
}

export type VcsInitOutput = void

export type VcsGetInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type VcsGetOutput = { location: LocationPublicRef; data: VcsInfo }

export type VcsBaseInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type VcsBaseOutput = { location: LocationPublicRef; data: VcsBase | null }

export type VcsStatusInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type VcsStatusOutput = { location: LocationPublicRef; data: Array<VcsFileStatus> }

export type VcsBranchListInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly search?: string | undefined
    readonly limit?: number | undefined
  }["location"]
  readonly search?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly search?: string | undefined
    readonly limit?: number | undefined
  }["search"]
  readonly limit?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly search?: string | undefined
    readonly limit?: number | undefined
  }["limit"]
}

export type VcsBranchListOutput = { location: LocationPublicRef; data: VcsBranchList }

export type VcsDiffInput = {
  readonly location?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly mode: "working" | "branch" | "committed"
    readonly base?: string | undefined
    readonly context?: number | undefined
  }["location"]
  readonly mode: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly mode: "working" | "branch" | "committed"
    readonly base?: string | undefined
    readonly context?: number | undefined
  }["mode"]
  readonly base?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly mode: "working" | "branch" | "committed"
    readonly base?: string | undefined
    readonly context?: number | undefined
  }["base"]
  readonly context?: {
    readonly location?: { readonly directory?: string | undefined } | undefined
    readonly mode: "working" | "branch" | "committed"
    readonly base?: string | undefined
    readonly context?: number | undefined
  }["context"]
}

export type VcsDiffOutput = { location: LocationPublicRef; data: Array<FileDiffInfo> }

export type DebugHeapDumpInput = { readonly directory?: { readonly directory?: string | undefined }["directory"] }

export type DebugHeapDumpOutput = {
  path: string
  pid: number
  memory: { rss: number; heapTotal: number; heapUsed: number; external: number; arrayBuffers: number }
}

export type DebugLocationListOutput = Array<LocationPublicRef>

export type DebugLocationEvictInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type DebugLocationEvictOutput = void

export type DebugProcessTableOutput = DebugProcessTable

export type MigrationV1StatusOutput =
  | { status: "required" | "completed" }
  | { status: "running"; progress: { label: string; numerator?: number | undefined; denominator?: number | undefined } }
  | { status: "error"; error: string }

export type ServerNamespaceMigrationExperimentalMigrationNamespaceStatusInput = {
  readonly directory?: { readonly directory?: string | undefined }["directory"]
}

export type ServerNamespaceMigrationExperimentalMigrationNamespaceStatusOutput = {
  phase: "none" | "available" | "running" | "conflict" | "completed" | "failed"
  required: boolean
  legacy: { config: boolean; data: boolean }
  counts: { config: number; skills: number; plans: number; databases: number; projects: number }
  copies: Array<{ kind: "config" | "skill" | "plan" | "database" | "project"; from: string; to: string }>
  conflicts: Array<{
    kind?: "config" | "skill" | "plan" | "database" | "project" | undefined
    from: string
    to: string
    reason: string
  }>
  backup?: { config: string; data: string } | undefined
  completedAt?: string | undefined
  integrity?: { path: string; status: "ok" | "failed" | "unavailable"; detail?: string | undefined } | undefined
}

export type ServerNamespaceMigrationExperimentalMigrationNamespaceApplyInput = {
  readonly directory?: { readonly directory?: string | undefined }["directory"]
  readonly confirm: { readonly confirm: true }["confirm"]
}

export type ServerNamespaceMigrationExperimentalMigrationNamespaceApplyOutput = {
  migration: {
    phase: "none" | "available" | "running" | "conflict" | "completed" | "failed"
    required: boolean
    legacy: { config: boolean; data: boolean }
    counts: { config: number; skills: number; plans: number; databases: number; projects: number }
    copies: Array<{ kind: "config" | "skill" | "plan" | "database" | "project"; from: string; to: string }>
    conflicts: Array<{
      kind?: "config" | "skill" | "plan" | "database" | "project" | undefined
      from: string
      to: string
      reason: string
    }>
    backup?: { config: string; data: string } | undefined
    completedAt?: string | undefined
    integrity?: { path: string; status: "ok" | "failed" | "unavailable"; detail?: string | undefined } | undefined
  }
  v1:
    | { status: "required" | "completed" }
    | {
        status: "running"
        progress: { label: string; numerator?: number | undefined; denominator?: number | undefined }
      }
    | { status: "error"; error: string }
  copied: Array<string>
  conflicts: Array<{
    kind?: "config" | "skill" | "plan" | "database" | "project" | undefined
    from: string
    to: string
    reason: string
  }>
  restartRequired: boolean
}

export type WebsearchProvidersInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type WebsearchProvidersOutput = { location: LocationPublicRef; data: Array<WebSearchProvider> }

export type WebsearchQueryInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
  readonly query: { readonly query: string; readonly providerID?: string }["query"]
  readonly providerID?: { readonly query: string; readonly providerID?: string }["providerID"]
}

export type WebsearchQueryOutput = {
  location: LocationPublicRef
  data: { providerID: WebSearchID; results: Array<WebSearchResult> }
}

export type ConfigGetInput = {
  readonly location?: { readonly location?: { readonly directory?: string | undefined } | undefined }["location"]
}

export type ConfigGetOutput = Array<ConfigEntry>

export type ConfigShellsOutput = Array<ConfigShellOption>

export type ConfigUpdateInput = { readonly shell: { readonly shell: string | null }["shell"] }

export type ConfigUpdateOutput = void
