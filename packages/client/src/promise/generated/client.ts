import type {
  ServerInfoOutput,
  ServerPairOutput,
  ServerConnectInput,
  ServerConnectOutput,
  LocationGetInput,
  LocationGetOutput,
  LocationReloadOutput,
  AgentListInput,
  AgentListOutput,
  AgentManagedInput,
  AgentManagedOutput,
  AgentGetInput,
  AgentGetOutput,
  AgentManagedGetInput,
  AgentManagedGetOutput,
  AgentCreateInput,
  AgentCreateOutput,
  AgentUpdateInput,
  AgentUpdateOutput,
  AgentDuplicateInput,
  AgentDuplicateOutput,
  AgentEnableInput,
  AgentEnableOutput,
  AgentDisableInput,
  AgentDisableOutput,
  AgentResetInput,
  AgentResetOutput,
  AgentDeleteInput,
  AgentDeleteOutput,
  AgentHistoryInput,
  AgentHistoryOutput,
  PluginListInput,
  PluginListOutput,
  PluginCheckInput,
  PluginCheckOutput,
  PluginUpdateInput,
  PluginUpdateOutput,
  PluginPreviewInput,
  PluginPreviewOutput,
  PluginApprovalInput,
  PluginApprovalOutput,
  PluginInstallInput,
  PluginInstallOutput,
  PluginRemoveInput,
  PluginRemoveOutput,
  PluginEnabledInput,
  PluginEnabledOutput,
  PluginConfigureInput,
  PluginConfigureOutput,
  ServerExtensionApprovalListInput,
  ServerExtensionApprovalListOutput,
  ServerExtensionApprovalDecideInput,
  ServerExtensionApprovalDecideOutput,
  ServerExtensionApprovalCancelInput,
  ServerExtensionApprovalCancelOutput,
  ServerExtensionAuditInput,
  ServerExtensionAuditOutput,
  SessionListInput,
  SessionListOutput,
  SessionStatsInput,
  SessionStatsOutput,
  SessionCreateInput,
  SessionCreateOutput,
  SessionImportInput,
  SessionImportOutput,
  SessionExportInput,
  SessionExportOutput,
  SessionActiveOutput,
  SessionGetInput,
  SessionGetOutput,
  SessionRemoveInput,
  SessionRemoveOutput,
  SessionForkInput,
  SessionForkOutput,
  SessionSwitchAgentInput,
  SessionSwitchAgentOutput,
  SessionSwitchModelInput,
  SessionSwitchModelOutput,
  SessionUpdateInput,
  SessionUpdateOutput,
  SessionQueueInput,
  SessionQueueOutput,
  SessionMoveInput,
  SessionMoveOutput,
  SessionPromptInput,
  SessionPromptOutput,
  SessionCommandInput,
  SessionCommandOutput,
  SessionSkillInput,
  SessionSkillOutput,
  SessionSyntheticInput,
  SessionSyntheticOutput,
  SessionShellInput,
  SessionShellOutput,
  SessionCompactInput,
  SessionCompactOutput,
  SessionWaitInput,
  SessionWaitOutput,
  SessionRevertStageInput,
  SessionRevertStageOutput,
  SessionRevertClearInput,
  SessionRevertClearOutput,
  SessionRevertCommitInput,
  SessionRevertCommitOutput,
  SessionRevertUndoInput,
  SessionRevertUndoOutput,
  SessionContextInput,
  SessionContextOutput,
  SessionDiffInput,
  SessionDiffOutput,
  SessionInboxListInput,
  SessionInboxListOutput,
  SessionInboxCancelInput,
  SessionInboxCancelOutput,
  SessionInboxUpdateInput,
  SessionInboxUpdateOutput,
  SessionInboxReorderInput,
  SessionInboxReorderOutput,
  SessionInstructionsEntryListInput,
  SessionInstructionsEntryListOutput,
  SessionInstructionsEntryPutInput,
  SessionInstructionsEntryPutOutput,
  SessionInstructionsEntryRemoveInput,
  SessionInstructionsEntryRemoveOutput,
  SessionGenerateInput,
  SessionGenerateOutput,
  SessionLogInput,
  SessionLogOutput,
  SessionInterruptInput,
  SessionInterruptOutput,
  SessionTaskListInput,
  SessionTaskListOutput,
  SessionTaskControlInput,
  SessionTaskControlOutput,
  SessionTaskReviseInput,
  SessionTaskReviseOutput,
  SessionTaskHistoryInput,
  SessionTaskHistoryOutput,
  SessionTaskVerificationInput,
  SessionTaskVerificationOutput,
  SessionTaskInvestigationsInput,
  SessionTaskInvestigationsOutput,
  SessionTaskRemediateInput,
  SessionTaskRemediateOutput,
  SessionTaskReplayInput,
  SessionTaskReplayOutput,
  SessionTaskRestartInput,
  SessionTaskRestartOutput,
  SessionTaskCorrectInput,
  SessionTaskCorrectOutput,
  SessionTaskExportInput,
  SessionTaskExportOutput,
  SessionBackgroundInput,
  SessionBackgroundOutput,
  SessionMessageGetInput,
  SessionMessageGetOutput,
  SessionFormListInput,
  SessionFormListOutput,
  SessionFormCreateInput,
  SessionFormCreateOutput,
  SessionFormGetInput,
  SessionFormGetOutput,
  SessionFormReplyInput,
  SessionFormReplyOutput,
  SessionFormCancelInput,
  SessionFormCancelOutput,
  SessionEnvironmentInput,
  SessionEnvironmentOutput,
  SessionViewInput,
  SessionViewOutput,
  MessageListInput,
  MessageListOutput,
  ModelListInput,
  ModelListOutput,
  ModelDefaultInput,
  ModelDefaultOutput,
  GenerateTextInput,
  GenerateTextOutput,
  VoiceModelsOutput,
  VoiceSessionInput,
  VoiceSessionOutput,
  ProviderListInput,
  ProviderListOutput,
  ProviderHealthInput,
  ProviderHealthOutput,
  ProviderGetInput,
  ProviderGetOutput,
  IntegrationListInput,
  IntegrationListOutput,
  IntegrationGetInput,
  IntegrationGetOutput,
  IntegrationWellknownAddInput,
  IntegrationWellknownAddOutput,
  IntegrationConnectKeyInput,
  IntegrationConnectKeyOutput,
  IntegrationConnectExternalInput,
  IntegrationConnectExternalOutput,
  IntegrationOauthConnectInput,
  IntegrationOauthConnectOutput,
  IntegrationOauthStatusInput,
  IntegrationOauthStatusOutput,
  IntegrationOauthCompleteInput,
  IntegrationOauthCompleteOutput,
  IntegrationOauthCancelInput,
  IntegrationOauthCancelOutput,
  IntegrationCommandConnectInput,
  IntegrationCommandConnectOutput,
  IntegrationCommandStatusInput,
  IntegrationCommandStatusOutput,
  IntegrationCommandCancelInput,
  IntegrationCommandCancelOutput,
  McpListInput,
  McpListOutput,
  McpAddInput,
  McpAddOutput,
  McpRemoveInput,
  McpRemoveOutput,
  McpConnectInput,
  McpConnectOutput,
  McpDisconnectInput,
  McpDisconnectOutput,
  McpToolsInput,
  McpToolsOutput,
  McpSaveInput,
  McpSaveOutput,
  McpDeleteInput,
  McpDeleteOutput,
  McpResourceCatalogInput,
  McpResourceCatalogOutput,
  McpClientTokenInput,
  McpClientTokenOutput,
  CredentialListOutput,
  CredentialCreateInput,
  CredentialCreateOutput,
  CredentialUpdateInput,
  CredentialUpdateOutput,
  CredentialActivateInput,
  CredentialActivateOutput,
  CredentialRemoveInput,
  CredentialRemoveOutput,
  EnvironmentListInput,
  EnvironmentListOutput,
  EnvironmentGetInput,
  EnvironmentGetOutput,
  EnvironmentCreateInput,
  EnvironmentCreateOutput,
  EnvironmentUpdateInput,
  EnvironmentUpdateOutput,
  EnvironmentRemoveInput,
  EnvironmentRemoveOutput,
  EnvironmentOptionsInput,
  EnvironmentOptionsOutput,
  EnvironmentDefaultsInput,
  EnvironmentDefaultsOutput,
  EnvironmentSetDefaultsInput,
  EnvironmentSetDefaultsOutput,
  EnvironmentExportInput,
  EnvironmentExportOutput,
  EnvironmentImportInput,
  EnvironmentImportOutput,
  EnvironmentRevealInput,
  EnvironmentRevealOutput,
  ScheduleListOutput,
  ScheduleCreateInput,
  ScheduleCreateOutput,
  ScheduleUpdateInput,
  ScheduleUpdateOutput,
  ScheduleRemoveInput,
  ScheduleRemoveOutput,
  SchedulePauseInput,
  SchedulePauseOutput,
  ScheduleResumeInput,
  ScheduleResumeOutput,
  ScheduleRunInput,
  ScheduleRunOutput,
  ScheduleCancelInput,
  ScheduleCancelOutput,
  ScheduleRunsInput,
  ScheduleRunsOutput,
  ScheduleRetryInput,
  ScheduleRetryOutput,
  ScheduleHealthOutput,
  KnowledgeListInput,
  KnowledgeListOutput,
  KnowledgeCreateInput,
  KnowledgeCreateOutput,
  KnowledgeUpdateInput,
  KnowledgeUpdateOutput,
  KnowledgeRemoveInput,
  KnowledgeRemoveOutput,
  KnowledgeSearchInput,
  KnowledgeSearchOutput,
  KnowledgeStatsInput,
  KnowledgeStatsOutput,
  KnowledgeFilesInput,
  KnowledgeFilesOutput,
  KnowledgeUploadInput,
  KnowledgeUploadOutput,
  KnowledgeReindexInput,
  KnowledgeReindexOutput,
  KnowledgeRemoveFileInput,
  KnowledgeRemoveFileOutput,
  CliListInput,
  CliListOutput,
  CliConfigureInput,
  CliConfigureOutput,
  CliRemoveInput,
  CliRemoveOutput,
  CliLoginStartInput,
  CliLoginStartOutput,
  CliLoginStatusInput,
  CliLoginStatusOutput,
  CliLoginCancelInput,
  CliLoginCancelOutput,
  CliModelsInput,
  CliModelsOutput,
  ServerCatalogReadOutput,
  ServerCatalogRefreshOutput,
  ProjectListInput,
  ProjectListOutput,
  ProjectProjectV2CreateInput,
  ProjectProjectV2CreateOutput,
  ProjectProjectV2ListInput,
  ProjectProjectV2ListOutput,
  ProjectProjectV2GetInput,
  ProjectProjectV2GetOutput,
  ProjectProjectV2UpdateInput,
  ProjectProjectV2UpdateOutput,
  ProjectProjectV2ArchiveInput,
  ProjectProjectV2ArchiveOutput,
  ProjectProjectV2RestoreInput,
  ProjectProjectV2RestoreOutput,
  ProjectApprovalGetInput,
  ProjectApprovalGetOutput,
  ProjectApprovalUpdateInput,
  ProjectApprovalUpdateOutput,
  ProjectAuditListInput,
  ProjectAuditListOutput,
  ProjectUpdateInput,
  ProjectUpdateOutput,
  FormListInput,
  FormListOutput,
  PermissionRequestListInput,
  PermissionRequestListOutput,
  PermissionSavedListInput,
  PermissionSavedListOutput,
  PermissionSavedUpdateInput,
  PermissionSavedUpdateOutput,
  PermissionSavedRemoveInput,
  PermissionSavedRemoveOutput,
  PermissionCreateInput,
  PermissionCreateOutput,
  PermissionListInput,
  PermissionListOutput,
  PermissionGetInput,
  PermissionGetOutput,
  PermissionReplyInput,
  PermissionReplyOutput,
  FileReadInput,
  FileReadOutput,
  FileListInput,
  FileListOutput,
  FileFindInput,
  FileFindOutput,
  FileWriteInput,
  FileWriteOutput,
  CommandListInput,
  CommandListOutput,
  SkillListInput,
  SkillListOutput,
  SkillReadInput,
  SkillReadOutput,
  SkillCreateInput,
  SkillCreateOutput,
  SkillUpdateInput,
  SkillUpdateOutput,
  SkillDeleteInput,
  SkillDeleteOutput,
  SkillExportInput,
  SkillExportOutput,
  SkillImportPreviewInput,
  SkillImportPreviewOutput,
  SkillImportApprovalInput,
  SkillImportApprovalOutput,
  SkillImportInstallInput,
  SkillImportInstallOutput,
  RpcCallInput,
  RpcCallOutput,
  EventSubscribeOutput,
  PtyListInput,
  PtyListOutput,
  PtyCreateInput,
  PtyCreateOutput,
  PtyGetInput,
  PtyGetOutput,
  PtyUpdateInput,
  PtyUpdateOutput,
  PtyRemoveInput,
  PtyRemoveOutput,
  PtyConnectTokenInput,
  PtyConnectTokenOutput,
  ExperimentalPersistentPtyReadInput,
  ExperimentalPersistentPtyReadOutput,
  ExperimentalPersistentPtyListInput,
  ExperimentalPersistentPtyListOutput,
  ExperimentalPersistentPtyCreateInput,
  ExperimentalPersistentPtyCreateOutput,
  ExperimentalPersistentPtyShutdownOutput,
  ExperimentalPersistentPtyHandoffOutput,
  ExperimentalPersistentPtyGetInput,
  ExperimentalPersistentPtyGetOutput,
  ExperimentalPersistentPtyUpdateInput,
  ExperimentalPersistentPtyUpdateOutput,
  ExperimentalPersistentPtySnapshotInput,
  ExperimentalPersistentPtySnapshotOutput,
  ExperimentalPersistentPtyRemoveInput,
  ExperimentalPersistentPtyRemoveOutput,
  ExperimentalPersistentPtyConnectTokenInput,
  ExperimentalPersistentPtyConnectTokenOutput,
  ShellListInput,
  ShellListOutput,
  ShellCreateInput,
  ShellCreateOutput,
  ShellGetInput,
  ShellGetOutput,
  ShellOutputInput,
  ShellOutputOutput,
  ShellRemoveInput,
  ShellRemoveOutput,
  TaskListInput,
  TaskListOutput,
  RequirementGetInput,
  RequirementGetOutput,
  RequirementAnswerInput,
  RequirementAnswerOutput,
  RequirementCancelInput,
  RequirementCancelOutput,
  ReferenceListInput,
  ReferenceListOutput,
  WorktreeListInput,
  WorktreeListOutput,
  WorktreeCreateInput,
  WorktreeCreateOutput,
  WorktreeRemoveInput,
  WorktreeRemoveOutput,
  WorktreeRefreshInput,
  WorktreeRefreshOutput,
  VcsInitInput,
  VcsInitOutput,
  VcsGetInput,
  VcsGetOutput,
  VcsBaseInput,
  VcsBaseOutput,
  VcsStatusInput,
  VcsStatusOutput,
  VcsBranchListInput,
  VcsBranchListOutput,
  VcsDiffInput,
  VcsDiffOutput,
  DebugHeapDumpInput,
  DebugHeapDumpOutput,
  DebugLocationListOutput,
  DebugLocationEvictInput,
  DebugLocationEvictOutput,
  DebugProcessTableOutput,
  MigrationV1StatusOutput,
  ServerNamespaceMigrationExperimentalMigrationNamespaceStatusInput,
  ServerNamespaceMigrationExperimentalMigrationNamespaceStatusOutput,
  ServerNamespaceMigrationExperimentalMigrationNamespaceApplyInput,
  ServerNamespaceMigrationExperimentalMigrationNamespaceApplyOutput,
  WebsearchProvidersInput,
  WebsearchProvidersOutput,
  WebsearchQueryInput,
  WebsearchQueryOutput,
  ConfigGetInput,
  ConfigGetOutput,
  ConfigShellsOutput,
  ConfigUpdateInput,
  ConfigUpdateOutput,
} from "./types.js"
import { ClientError } from "./client-error.js"

export interface ClientOptions {
  readonly baseUrl: string
  readonly fetch?: typeof globalThis.fetch
  readonly headers?: RequestInit["headers"]
}

export interface RequestOptions {
  readonly signal?: AbortSignal
  readonly headers?: RequestInit["headers"]
  /** Reports every chunk a streaming response receives, including keepalive comments that yield no event. */
  readonly onActivity?: () => void
}

interface RequestDescriptor {
  readonly method: string
  readonly path: string
  readonly query?: Record<string, unknown>
  readonly headers?: Record<string, unknown>
  readonly body?: unknown
  readonly binaryBody?: true
  readonly successStatus: number
  readonly declaredStatuses: ReadonlyArray<number>
  readonly empty: boolean
  readonly binary?: true
}

const maxSseEventBytes = 16 * 1024 * 1024

export function make(options: ClientOptions) {
  const fetch = options.fetch ?? globalThis.fetch

  const prepare = (descriptor: RequestDescriptor, requestOptions?: RequestOptions) => {
    // A leading slash would replace any path prefix on baseUrl, so join relative to it.
    const baseUrl = new URL(options.baseUrl)
    if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/"
    const url = new URL(descriptor.path.slice(1), baseUrl)
    for (const [key, value] of Object.entries(descriptor.query ?? {})) appendQuery(url.searchParams, key, value)
    const headers = new Headers(options.headers)
    for (const [key, value] of Object.entries(descriptor.headers ?? {})) {
      if (value !== undefined && value !== null) headers.set(key, String(value))
    }
    for (const [key, value] of new Headers(requestOptions?.headers)) headers.set(key, value)
    if (descriptor.body !== undefined && !headers.has("content-type"))
      headers.set("content-type", descriptor.binaryBody ? "application/octet-stream" : "application/json")
    return {
      url,
      init: {
        method: descriptor.method,
        signal: requestOptions?.signal,
        headers,
        body:
          descriptor.body === undefined
            ? undefined
            : descriptor.binaryBody
              ? (descriptor.body as RequestInit["body"])
              : JSON.stringify(descriptor.body),
      } satisfies RequestInit,
    }
  }

  const execute = async (descriptor: RequestDescriptor, requestOptions?: RequestOptions) => {
    try {
      const prepared = prepare(descriptor, requestOptions)
      return await fetch(prepared.url, prepared.init)
    } catch (cause) {
      throw new ClientError("Transport", { cause })
    }
  }

  const responseError = async (response: Response, descriptor: RequestDescriptor): Promise<never> => {
    if (descriptor.declaredStatuses.includes(response.status))
      throw declared((await json(response)) as DeclaredErrorBody)
    try {
      await response.body?.cancel()
    } catch {}
    throw new ClientError("UnexpectedStatus", { cause: { status: response.status }, detail: String(response.status) })
  }

  const request = async <A>(descriptor: RequestDescriptor, requestOptions?: RequestOptions): Promise<A> => {
    const response = await execute(descriptor, requestOptions)
    if (response.status !== descriptor.successStatus) return responseError(response, descriptor)
    if (descriptor.binary) return new Uint8Array(await response.arrayBuffer()) as A
    if (descriptor.empty) {
      try {
        await response.body?.cancel()
      } catch {}
      return undefined as A
    }
    return (await json(response)) as A
  }

  const sse = <A>(descriptor: RequestDescriptor, requestOptions?: RequestOptions): AsyncIterable<A> => ({
    async *[Symbol.asyncIterator]() {
      const response = await execute(descriptor, requestOptions)
      if (response.status !== descriptor.successStatus) await responseError(response, descriptor)
      if (!isContentType(response, "text/event-stream")) {
        try {
          await response.body?.cancel()
        } catch {}
        throw new ClientError("UnsupportedContentType", { detail: response.headers.get("content-type") })
      }
      if (response.body === null) throw new ClientError("MalformedResponse")
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      try {
        while (true) {
          let next
          try {
            next = await reader.read()
          } catch (cause) {
            throw new ClientError("Transport", { cause })
          }
          if (!next.done) requestOptions?.onActivity?.()
          buffer += decoder.decode(next.value, { stream: !next.done })
          if (buffer.length > maxSseEventBytes) throw new ClientError("SseEventTooLarge")
          const trailingCarriageReturn = !next.done && buffer.endsWith("\r")
          if (trailingCarriageReturn) buffer = buffer.slice(0, -1)
          buffer = buffer.replaceAll("\r\n", "\n").replaceAll("\r", "\n")
          if (trailingCarriageReturn) buffer += "\r"
          if (next.done && buffer !== "") buffer += "\n\n"
          let boundary = buffer.indexOf("\n\n")
          while (boundary >= 0) {
            const block = buffer.slice(0, boundary)
            buffer = buffer.slice(boundary + 2)
            const data = block
              .split("\n")
              .flatMap((line) => (line.startsWith("data:") ? [line.slice(5).trimStart()] : []))
              .join("\n")
            if (data !== "") {
              try {
                yield JSON.parse(data) as A
              } catch (cause) {
                throw new ClientError("MalformedResponse", { cause })
              }
            }
            boundary = buffer.indexOf("\n\n")
          }
          if (next.done) return
        }
      } finally {
        try {
          await reader.cancel()
        } catch {}
        reader.releaseLock()
      }
    },
  })

  return {
    server: {
      info: (requestOptions?: RequestOptions) =>
        request<ServerInfoOutput>(
          { method: "GET", path: `/api/info`, successStatus: 200, declaredStatuses: [400, 401], empty: false },
          requestOptions,
        ),
      pair: (requestOptions?: RequestOptions) =>
        request<ServerPairOutput>(
          { method: "POST", path: `/api/pair`, successStatus: 200, declaredStatuses: [400, 401], empty: false },
          requestOptions,
        ),
      connect: (input: ServerConnectInput, requestOptions?: RequestOptions) =>
        request<ServerConnectOutput>(
          {
            method: "GET",
            path: `/auth/connect/${encodeURIComponent(input.code)}`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ),
    },
    location: {
      get: (input?: LocationGetInput, requestOptions?: RequestOptions) =>
        request<LocationGetOutput>(
          {
            method: "GET",
            path: `/api/location`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      reload: (requestOptions?: RequestOptions) =>
        request<LocationReloadOutput>(
          {
            method: "POST",
            path: `/api/location/reload`,
            successStatus: 204,
            declaredStatuses: [400, 401, 503],
            empty: true,
          },
          requestOptions,
        ),
    },
    agent: {
      list: (input?: AgentListInput, requestOptions?: RequestOptions) =>
        request<AgentListOutput>(
          {
            method: "GET",
            path: `/api/agent`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      managed: (input?: AgentManagedInput, requestOptions?: RequestOptions) =>
        request<AgentManagedOutput>(
          {
            method: "GET",
            path: `/api/agent/managed`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      get: (input: AgentGetInput, requestOptions?: RequestOptions) =>
        request<AgentGetOutput>(
          {
            method: "GET",
            path: `/api/agent/${encodeURIComponent(input.agentID)}`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      managedGet: (input: AgentManagedGetInput, requestOptions?: RequestOptions) =>
        request<AgentManagedGetOutput>(
          {
            method: "GET",
            path: `/api/agent/${encodeURIComponent(input.agentID)}/managed`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      create: (input: AgentCreateInput, requestOptions?: RequestOptions) =>
        request<AgentCreateOutput>(
          {
            method: "POST",
            path: `/api/agent`,
            query: { location: input["location"] },
            body: {
              id: input["id"],
              scope: input["scope"],
              description: input["description"],
              mode: input["mode"],
              system: input["system"],
              hidden: input["hidden"],
              color: input["color"],
              steps: input["steps"],
              routing: input["routing"],
              permissions: input["permissions"],
              icon: input["icon"],
              capabilities: input["capabilities"],
              tools: input["tools"],
              skills: input["skills"],
              delegation: input["delegation"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      update: (input: AgentUpdateInput, requestOptions?: RequestOptions) =>
        request<AgentUpdateOutput>(
          {
            method: "PATCH",
            path: `/api/agent/${encodeURIComponent(input.agentID)}`,
            query: { location: input["location"] },
            body: {
              description: input["description"],
              mode: input["mode"],
              system: input["system"],
              hidden: input["hidden"],
              color: input["color"],
              steps: input["steps"],
              routing: input["routing"],
              permissions: input["permissions"],
              icon: input["icon"],
              capabilities: input["capabilities"],
              tools: input["tools"],
              skills: input["skills"],
              delegation: input["delegation"],
              revision: input["revision"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      duplicate: (input: AgentDuplicateInput, requestOptions?: RequestOptions) =>
        request<AgentDuplicateOutput>(
          {
            method: "POST",
            path: `/api/agent/${encodeURIComponent(input.agentID)}/duplicate`,
            query: { location: input["location"] },
            body: { id: input["id"], scope: input["scope"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      enable: (input: AgentEnableInput, requestOptions?: RequestOptions) =>
        request<AgentEnableOutput>(
          {
            method: "POST",
            path: `/api/agent/${encodeURIComponent(input.agentID)}/enable`,
            query: { location: input["location"] },
            body: { revision: input["revision"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      disable: (input: AgentDisableInput, requestOptions?: RequestOptions) =>
        request<AgentDisableOutput>(
          {
            method: "POST",
            path: `/api/agent/${encodeURIComponent(input.agentID)}/disable`,
            query: { location: input["location"] },
            body: { revision: input["revision"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      reset: (input: AgentResetInput, requestOptions?: RequestOptions) =>
        request<AgentResetOutput>(
          {
            method: "POST",
            path: `/api/agent/${encodeURIComponent(input.agentID)}/reset`,
            query: { location: input["location"] },
            body: { revision: input["revision"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      delete: (input: AgentDeleteInput, requestOptions?: RequestOptions) =>
        request<AgentDeleteOutput>(
          {
            method: "DELETE",
            path: `/api/agent/${encodeURIComponent(input.agentID)}`,
            query: { location: input["location"], revision: input["revision"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: true,
          },
          requestOptions,
        ),
      history: (input: AgentHistoryInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: AgentHistoryOutput }>(
          {
            method: "GET",
            path: `/api/agent/${encodeURIComponent(input.agentID)}/history`,
            query: { location: input["location"], limit: input["limit"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
    },
    plugin: {
      list: (input?: PluginListInput, requestOptions?: RequestOptions) =>
        request<PluginListOutput>(
          {
            method: "GET",
            path: `/api/plugin`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      check: (input?: PluginCheckInput, requestOptions?: RequestOptions) =>
        request<PluginCheckOutput>(
          {
            method: "POST",
            path: `/api/plugin/check`,
            query: { location: input?.["location"] },
            body: { target: input?.["target"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      update: (input: PluginUpdateInput, requestOptions?: RequestOptions) =>
        request<PluginUpdateOutput>(
          {
            method: "POST",
            path: `/api/plugin/update`,
            query: { location: input["location"] },
            body: { targets: input["targets"], approvals: input["approvals"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: true,
          },
          requestOptions,
        ),
      preview: (input: PluginPreviewInput, requestOptions?: RequestOptions) =>
        request<PluginPreviewOutput>(
          {
            method: "POST",
            path: `/api/plugin/preview`,
            query: { location: input["location"] },
            body: { source: input["source"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: false,
          },
          requestOptions,
        ),
      approval: (input: PluginApprovalInput, requestOptions?: RequestOptions) =>
        request<PluginApprovalOutput>(
          {
            method: "POST",
            path: `/api/plugin/approval`,
            query: { location: input["location"] },
            body: {
              action: input["action"],
              source: input["source"],
              options: input["options"],
              target: input["target"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: false,
          },
          requestOptions,
        ),
      install: (input: PluginInstallInput, requestOptions?: RequestOptions) =>
        request<PluginInstallOutput>(
          {
            method: "POST",
            path: `/api/plugin/install`,
            query: { location: input["location"] },
            body: { source: input["source"], options: input["options"], approval: input["approval"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: true,
          },
          requestOptions,
        ),
      remove: (input: PluginRemoveInput, requestOptions?: RequestOptions) =>
        request<PluginRemoveOutput>(
          {
            method: "POST",
            path: `/api/plugin/remove`,
            query: { location: input["location"] },
            body: { target: input["target"], approval: input["approval"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: true,
          },
          requestOptions,
        ),
      enabled: (input: PluginEnabledInput, requestOptions?: RequestOptions) =>
        request<PluginEnabledOutput>(
          {
            method: "POST",
            path: `/api/plugin/enabled`,
            query: { location: input["location"] },
            body: { target: input["target"], enabled: input["enabled"], approval: input["approval"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: true,
          },
          requestOptions,
        ),
      configure: (input: PluginConfigureInput, requestOptions?: RequestOptions) =>
        request<PluginConfigureOutput>(
          {
            method: "POST",
            path: `/api/plugin/configure`,
            query: { location: input["location"] },
            body: { target: input["target"], options: input["options"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409, 503],
            empty: true,
          },
          requestOptions,
        ),
    },
    "server.extension": {
      approval: {
        list: (input?: ServerExtensionApprovalListInput, requestOptions?: RequestOptions) =>
          request<ServerExtensionApprovalListOutput>(
            {
              method: "GET",
              path: `/api/extension/approval`,
              query: { location: input?.["location"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 403, 404],
              empty: false,
            },
            requestOptions,
          ),
        decide: (input: ServerExtensionApprovalDecideInput, requestOptions?: RequestOptions) =>
          request<ServerExtensionApprovalDecideOutput>(
            {
              method: "POST",
              path: `/api/extension/approval/${encodeURIComponent(input.approvalID)}/decide`,
              query: { location: input["location"] },
              body: { decision: input["decision"], reason: input["reason"], proof: input["proof"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 403, 404, 409],
              empty: false,
            },
            requestOptions,
          ),
        cancel: (input: ServerExtensionApprovalCancelInput, requestOptions?: RequestOptions) =>
          request<ServerExtensionApprovalCancelOutput>(
            {
              method: "POST",
              path: `/api/extension/approval/${encodeURIComponent(input.approvalID)}/cancel`,
              query: { location: input["location"] },
              body: {},
              successStatus: 200,
              declaredStatuses: [400, 401, 403, 404, 409],
              empty: false,
            },
            requestOptions,
          ),
      },
      audit: (input?: ServerExtensionAuditInput, requestOptions?: RequestOptions) =>
        request<ServerExtensionAuditOutput>(
          {
            method: "GET",
            path: `/api/extension/audit`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    session: {
      list: (input?: SessionListInput, requestOptions?: RequestOptions) =>
        request<SessionListOutput>(
          {
            method: "GET",
            path: `/api/session`,
            query: {
              limit: input?.["limit"],
              order: input?.["order"],
              search: input?.["search"],
              parentID: input?.["parentID"],
              archived: input?.["archived"],
              projectV2: input?.["projectV2"],
              directory: input?.["directory"],
              project: input?.["project"],
              subpath: input?.["subpath"],
              cursor: input?.["cursor"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ),
      stats: (input?: SessionStatsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionStatsOutput }>(
          {
            method: "GET",
            path: `/api/experimental/session/stats`,
            query: {
              from: input?.["from"],
              to: input?.["to"],
              project: input?.["project"],
              timezone: input?.["timezone"],
              tools: input?.["tools"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      create: (input?: SessionCreateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionCreateOutput }>(
          {
            method: "POST",
            path: `/api/session`,
            body: {
              id: input?.["id"],
              parentID: input?.["parentID"],
              title: input?.["title"],
              agent: input?.["agent"],
              model: input?.["model"],
              location: input?.["location"],
              metadata: input?.["metadata"],
              permissions: input?.["permissions"],
              projectV2ID: input?.["projectV2ID"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      import: (input: SessionImportInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionImportOutput }>(
          {
            method: "POST",
            path: `/api/experimental/session/import`,
            body: { info: input["info"], messages: input["messages"], location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 409],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      export: (input: SessionExportInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionExportOutput }>(
          {
            method: "GET",
            path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/export`,
            query: { sanitize: input["sanitize"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 500],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      active: (requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionActiveOutput }>(
          {
            method: "GET",
            path: `/api/session/active`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      get: (input: SessionGetInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionGetOutput }>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      remove: (input: SessionRemoveInput, requestOptions?: RequestOptions) =>
        request<SessionRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/session/${encodeURIComponent(input.sessionID)}`,
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      fork: (input: SessionForkInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionForkOutput }>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/fork`,
            body: { before: input["before"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      switchAgent: (input: SessionSwitchAgentInput, requestOptions?: RequestOptions) =>
        request<SessionSwitchAgentOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/agent`,
            body: { agent: input["agent"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      switchModel: (input: SessionSwitchModelInput, requestOptions?: RequestOptions) =>
        request<SessionSwitchModelOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/model`,
            body: { model: input["model"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      update: (input: SessionUpdateInput, requestOptions?: RequestOptions) =>
        request<SessionUpdateOutput>(
          {
            method: "PATCH",
            path: `/api/session/${encodeURIComponent(input.sessionID)}`,
            body: {
              title: input["title"],
              metadata: input["metadata"],
              permissions: input["permissions"],
              archived: input["archived"],
              projectV2ID: input["projectV2ID"],
            },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      queue: (input: SessionQueueInput, requestOptions?: RequestOptions) =>
        request<SessionQueueOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/queue`,
            body: { held: input["held"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      move: (input: SessionMoveInput, requestOptions?: RequestOptions) =>
        request<SessionMoveOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/move`,
            body: { directory: input["directory"], delivery: input["delivery"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      prompt: (input: SessionPromptInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionPromptOutput }>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/prompt`,
            body: {
              id: input["id"],
              text: input["text"],
              files: input["files"],
              agents: input["agents"],
              skills: input["skills"],
              quotes: input["quotes"],
              metadata: input["metadata"],
              delivery: input["delivery"],
              resume: input["resume"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 409],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      command: (input: SessionCommandInput, requestOptions?: RequestOptions) =>
        request<SessionCommandOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/command`,
            body: {
              name: input["name"],
              text: input["text"],
              files: input["files"],
              agents: input["agents"],
              skills: input["skills"],
              quotes: input["quotes"],
              delivery: input["delivery"],
            },
            successStatus: 204,
            declaredStatuses: [400, 401, 404, 500],
            empty: true,
          },
          requestOptions,
        ),
      skill: (input: SessionSkillInput, requestOptions?: RequestOptions) =>
        request<SessionSkillOutput>(
          {
            method: "POST",
            path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/skill`,
            body: { id: input["id"], resume: input["resume"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      synthetic: (input: SessionSyntheticInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionSyntheticOutput }>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/synthetic`,
            body: {
              id: input["id"],
              text: input["text"],
              description: input["description"],
              metadata: input["metadata"],
              delivery: input["delivery"],
              resume: input["resume"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 409],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      shell: (input: SessionShellInput, requestOptions?: RequestOptions) =>
        request<SessionShellOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/shell`,
            body: { id: input["id"], command: input["command"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      compact: (input: SessionCompactInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionCompactOutput }>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/compact`,
            body: { id: input["id"], delivery: input["delivery"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 409],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      wait: (input: SessionWaitInput, requestOptions?: RequestOptions) =>
        request<SessionWaitOutput>(
          {
            method: "POST",
            path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/wait`,
            successStatus: 204,
            declaredStatuses: [400, 401, 404, 503],
            empty: true,
          },
          requestOptions,
        ),
      revert: {
        stage: (input: SessionRevertStageInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionRevertStageOutput }>(
            {
              method: "POST",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/revert/stage`,
              body: { messageID: input["messageID"], files: input["files"], paths: input["paths"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 409, 500],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        clear: (input: SessionRevertClearInput, requestOptions?: RequestOptions) =>
          request<SessionRevertClearOutput>(
            {
              method: "DELETE",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/revert`,
              successStatus: 204,
              declaredStatuses: [400, 401, 404, 409, 500],
              empty: true,
            },
            requestOptions,
          ),
        commit: (input: SessionRevertCommitInput, requestOptions?: RequestOptions) =>
          request<SessionRevertCommitOutput>(
            {
              method: "POST",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/revert/commit`,
              successStatus: 204,
              declaredStatuses: [400, 401, 404, 409],
              empty: true,
            },
            requestOptions,
          ),
        undo: (input: SessionRevertUndoInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionRevertUndoOutput }>(
            {
              method: "POST",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/revert/undo`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 409, 500],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
      },
      context: (input: SessionContextInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionContextOutput }>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/context`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 500],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      diff: (input: SessionDiffInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionDiffOutput }>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/diff`,
            query: { from: input["from"], to: input["to"], context: input["context"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 500],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      inbox: {
        list: (input: SessionInboxListInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionInboxListOutput }>(
            {
              method: "GET",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/inbox`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        cancel: (input: SessionInboxCancelInput, requestOptions?: RequestOptions) =>
          request<SessionInboxCancelOutput>(
            {
              method: "DELETE",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/inbox/${encodeURIComponent(input.inboxID)}`,
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
        update: (input: SessionInboxUpdateInput, requestOptions?: RequestOptions) =>
          request<SessionInboxUpdateOutput>(
            {
              method: "PATCH",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/inbox/${encodeURIComponent(input.inboxID)}`,
              body: { delivery: input["delivery"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404, 409],
              empty: true,
            },
            requestOptions,
          ),
        reorder: (input: SessionInboxReorderInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionInboxReorderOutput }>(
            {
              method: "PUT",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/inbox`,
              body: { ids: input["ids"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 409],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
      },
      instructions: {
        entry: {
          list: (input: SessionInstructionsEntryListInput, requestOptions?: RequestOptions) =>
            request<{ readonly data: SessionInstructionsEntryListOutput }>(
              {
                method: "GET",
                path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/instructions/entries`,
                successStatus: 200,
                declaredStatuses: [400, 401, 404],
                empty: false,
              },
              requestOptions,
            ).then((value) => value.data),
          put: (input: SessionInstructionsEntryPutInput, requestOptions?: RequestOptions) =>
            request<SessionInstructionsEntryPutOutput>(
              {
                method: "PUT",
                path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/instructions/entries/${encodeURIComponent(input.key)}`,
                body: { value: input["value"] },
                successStatus: 204,
                declaredStatuses: [400, 401, 404, 413],
                empty: true,
              },
              requestOptions,
            ),
          remove: (input: SessionInstructionsEntryRemoveInput, requestOptions?: RequestOptions) =>
            request<SessionInstructionsEntryRemoveOutput>(
              {
                method: "DELETE",
                path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/instructions/entries/${encodeURIComponent(input.key)}`,
                successStatus: 204,
                declaredStatuses: [400, 401, 404],
                empty: true,
              },
              requestOptions,
            ),
        },
      },
      generate: (input: SessionGenerateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SessionGenerateOutput }>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/generate`,
            body: { prompt: input["prompt"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      log: (input: SessionLogInput, requestOptions?: RequestOptions): AsyncIterable<SessionLogOutput> =>
        sse<SessionLogOutput>(
          {
            method: "GET",
            path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/log`,
            query: { after: input["after"], follow: input["follow"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      interrupt: (input: SessionInterruptInput, requestOptions?: RequestOptions) =>
        request<SessionInterruptOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/interrupt`,
            query: { resume: input["resume"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      task: {
        list: (input: SessionTaskListInput, requestOptions?: RequestOptions) =>
          request<SessionTaskListOutput>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-plans`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        control: (input: SessionTaskControlInput, requestOptions?: RequestOptions) =>
          request<SessionTaskControlOutput>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-control`,
              body: {
                planID: input["planID"],
                taskID: input["taskID"],
                action: input["action"],
                reason: input["reason"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        revise: (input: SessionTaskReviseInput, requestOptions?: RequestOptions) =>
          request<SessionTaskReviseOutput>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-revise`,
              body: {
                planID: input["planID"],
                baseRevision: input["baseRevision"],
                operations: input["operations"],
                apply: input["apply"],
                reason: input["reason"],
                actor: input["actor"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        history: (input: SessionTaskHistoryInput, requestOptions?: RequestOptions) =>
          request<SessionTaskHistoryOutput>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-history`,
              query: { planID: input["planID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        verification: (input: SessionTaskVerificationInput, requestOptions?: RequestOptions) =>
          request<SessionTaskVerificationOutput>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-verification`,
              query: { planID: input["planID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        investigations: (input: SessionTaskInvestigationsInput, requestOptions?: RequestOptions) =>
          request<SessionTaskInvestigationsOutput>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-investigations`,
              query: { planID: input["planID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        remediate: (input: SessionTaskRemediateInput, requestOptions?: RequestOptions) =>
          request<SessionTaskRemediateOutput>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-remediate`,
              body: { planID: input["planID"], investigationID: input["investigationID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        replay: (input: SessionTaskReplayInput, requestOptions?: RequestOptions) =>
          request<SessionTaskReplayOutput>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-replay`,
              query: {
                planID: input["planID"],
                cursor: input["cursor"],
                direction: input["direction"],
                limit: input["limit"],
                left: input["left"],
                right: input["right"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        restart: (input: SessionTaskRestartInput, requestOptions?: RequestOptions) =>
          request<SessionTaskRestartOutput>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-restart`,
              body: { planID: input["planID"], checkpointID: input["checkpointID"], approve: input["approve"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        correct: (input: SessionTaskCorrectInput, requestOptions?: RequestOptions) =>
          request<SessionTaskCorrectOutput>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-correct`,
              body: { planID: input["planID"], taskID: input["taskID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        export: (input: SessionTaskExportInput, requestOptions?: RequestOptions) =>
          request<SessionTaskExportOutput>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/task-export`,
              body: { planID: input["planID"], format: input["format"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
      background: (input: SessionBackgroundInput, requestOptions?: RequestOptions) =>
        request<SessionBackgroundOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/background`,
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      message: {
        get: (input: SessionMessageGetInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionMessageGetOutput }>(
            {
              method: "GET",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/message/${encodeURIComponent(input.messageID)}`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
      },
      form: {
        list: (input: SessionFormListInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionFormListOutput }>(
            {
              method: "GET",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/form`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        create: (input: SessionFormCreateInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionFormCreateOutput }>(
            {
              method: "POST",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/form`,
              body: { id: input["id"], title: input["title"], metadata: input["metadata"], fields: input["fields"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 409],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        get: (input: SessionFormGetInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: SessionFormGetOutput }>(
            {
              method: "GET",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/form/${encodeURIComponent(input.formID)}`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        reply: (input: SessionFormReplyInput, requestOptions?: RequestOptions) =>
          request<SessionFormReplyOutput>(
            {
              method: "POST",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/form/${encodeURIComponent(input.formID)}/reply`,
              body: { answer: input["answer"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404, 409],
              empty: true,
            },
            requestOptions,
          ),
        cancel: (input: SessionFormCancelInput, requestOptions?: RequestOptions) =>
          request<SessionFormCancelOutput>(
            {
              method: "DELETE",
              path: `/api/session/${encodeURIComponent(input.sessionID)}/form/${encodeURIComponent(input.formID)}`,
              query: { message: input["message"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404, 409],
              empty: true,
            },
            requestOptions,
          ),
      },
      environment: (input: SessionEnvironmentInput, requestOptions?: RequestOptions) =>
        request<SessionEnvironmentOutput>(
          {
            method: "PUT",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/environment`,
            body: { variables: input["variables"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      view: (input: SessionViewInput, requestOptions?: RequestOptions) =>
        request<SessionViewOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/view`,
            body: { idle: input["idle"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
    },
    message: {
      list: (input: MessageListInput, requestOptions?: RequestOptions) =>
        request<MessageListOutput>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/message`,
            query: { limit: input["limit"], order: input["order"], cursor: input["cursor"], type: input["type"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 500],
            empty: false,
          },
          requestOptions,
        ),
    },
    model: {
      list: (input?: ModelListInput, requestOptions?: RequestOptions) =>
        request<ModelListOutput>(
          {
            method: "GET",
            path: `/api/model`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
      default: (input?: ModelDefaultInput, requestOptions?: RequestOptions) =>
        request<ModelDefaultOutput>(
          {
            method: "GET",
            path: `/api/model/default`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
    },
    generate: {
      text: (input: GenerateTextInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: GenerateTextOutput }>(
          {
            method: "POST",
            path: `/api/experimental/generate`,
            body: { prompt: input["prompt"], model: input["model"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
    },
    voice: {
      models: (requestOptions?: RequestOptions) =>
        request<{ readonly data: VoiceModelsOutput }>(
          {
            method: "GET",
            path: `/api/experimental/voice/models`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      session: (input: VoiceSessionInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: VoiceSessionOutput }>(
          {
            method: "POST",
            path: `/api/experimental/voice/session`,
            body: { model: input["model"], session: input["session"], transport: input["transport"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
    },
    provider: {
      list: (input?: ProviderListInput, requestOptions?: RequestOptions) =>
        request<ProviderListOutput>(
          {
            method: "GET",
            path: `/api/provider`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
      health: (input?: ProviderHealthInput, requestOptions?: RequestOptions) =>
        request<ProviderHealthOutput>(
          {
            method: "GET",
            path: `/api/provider/health`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
      get: (input: ProviderGetInput, requestOptions?: RequestOptions) =>
        request<ProviderGetOutput>(
          {
            method: "GET",
            path: `/api/provider/${encodeURIComponent(input.providerID)}`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
    },
    integration: {
      list: (input?: IntegrationListInput, requestOptions?: RequestOptions) =>
        request<IntegrationListOutput>(
          {
            method: "GET",
            path: `/api/integration`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      get: (input: IntegrationGetInput, requestOptions?: RequestOptions) =>
        request<IntegrationGetOutput>(
          {
            method: "GET",
            path: `/api/integration/${encodeURIComponent(input.integrationID)}`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      wellknown: {
        add: (input: IntegrationWellknownAddInput, requestOptions?: RequestOptions) =>
          request<IntegrationWellknownAddOutput>(
            {
              method: "POST",
              path: `/api/experimental/integration/wellknown`,
              query: { location: input["location"] },
              body: { url: input["url"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
      },
      connect: {
        key: (input: IntegrationConnectKeyInput, requestOptions?: RequestOptions) =>
          request<IntegrationConnectKeyOutput>(
            {
              method: "POST",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/key`,
              query: { location: input["location"] },
              body: { key: input["key"], answer: input["answer"], label: input["label"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
        external: (input: IntegrationConnectExternalInput, requestOptions?: RequestOptions) =>
          request<IntegrationConnectExternalOutput>(
            {
              method: "POST",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/external`,
              query: { location: input["location"] },
              body: { methodID: input["methodID"], answer: input["answer"], label: input["label"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
      },
      oauth: {
        connect: (input: IntegrationOauthConnectInput, requestOptions?: RequestOptions) =>
          request<IntegrationOauthConnectOutput>(
            {
              method: "POST",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/oauth`,
              query: { location: input["location"] },
              body: { methodID: input["methodID"], answer: input["answer"], label: input["label"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        status: (input: IntegrationOauthStatusInput, requestOptions?: RequestOptions) =>
          request<IntegrationOauthStatusOutput>(
            {
              method: "GET",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/oauth/${encodeURIComponent(input.attemptID)}`,
              query: { location: input["location"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        complete: (input: IntegrationOauthCompleteInput, requestOptions?: RequestOptions) =>
          request<IntegrationOauthCompleteOutput>(
            {
              method: "POST",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/oauth/${encodeURIComponent(input.attemptID)}/complete`,
              query: { location: input["location"] },
              body: { code: input["code"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
        cancel: (input: IntegrationOauthCancelInput, requestOptions?: RequestOptions) =>
          request<IntegrationOauthCancelOutput>(
            {
              method: "DELETE",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/oauth/${encodeURIComponent(input.attemptID)}`,
              query: { location: input["location"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
      },
      command: {
        connect: (input: IntegrationCommandConnectInput, requestOptions?: RequestOptions) =>
          request<IntegrationCommandConnectOutput>(
            {
              method: "POST",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/command`,
              query: { location: input["location"] },
              body: { methodID: input["methodID"], label: input["label"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        status: (input: IntegrationCommandStatusInput, requestOptions?: RequestOptions) =>
          request<IntegrationCommandStatusOutput>(
            {
              method: "GET",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/command/${encodeURIComponent(input.attemptID)}`,
              query: { location: input["location"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        cancel: (input: IntegrationCommandCancelInput, requestOptions?: RequestOptions) =>
          request<IntegrationCommandCancelOutput>(
            {
              method: "DELETE",
              path: `/api/integration/${encodeURIComponent(input.integrationID)}/connect/command/${encodeURIComponent(input.attemptID)}`,
              query: { location: input["location"] },
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
      },
    },
    mcp: {
      list: (input?: McpListInput, requestOptions?: RequestOptions) =>
        request<McpListOutput>(
          {
            method: "GET",
            path: `/api/mcp`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      add: (input: McpAddInput, requestOptions?: RequestOptions) =>
        request<McpAddOutput>(
          {
            method: "PUT",
            path: `/api/experimental/mcp/${encodeURIComponent(input.server)}`,
            query: { location: input["location"] },
            body: { config: input["config"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      remove: (input: McpRemoveInput, requestOptions?: RequestOptions) =>
        request<McpRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/experimental/mcp/${encodeURIComponent(input.server)}`,
            query: { location: input["location"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      connect: (input: McpConnectInput, requestOptions?: RequestOptions) =>
        request<McpConnectOutput>(
          {
            method: "POST",
            path: `/api/experimental/mcp/${encodeURIComponent(input.server)}/connect`,
            query: { location: input["location"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      disconnect: (input: McpDisconnectInput, requestOptions?: RequestOptions) =>
        request<McpDisconnectOutput>(
          {
            method: "POST",
            path: `/api/experimental/mcp/${encodeURIComponent(input.server)}/disconnect`,
            query: { location: input["location"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      tools: (input?: McpToolsInput, requestOptions?: RequestOptions) =>
        request<McpToolsOutput>(
          {
            method: "GET",
            path: `/api/mcp/tools`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      save: (input: McpSaveInput, requestOptions?: RequestOptions) =>
        request<McpSaveOutput>(
          {
            method: "PUT",
            path: `/api/mcp/${encodeURIComponent(input.server)}`,
            query: { location: input["location"] },
            body: { config: input["config"], scope: input["scope"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      delete: (input: McpDeleteInput, requestOptions?: RequestOptions) =>
        request<McpDeleteOutput>(
          {
            method: "DELETE",
            path: `/api/mcp/${encodeURIComponent(input.server)}`,
            query: { location: input["location"], scope: input["scope"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      resource: {
        catalog: (input?: McpResourceCatalogInput, requestOptions?: RequestOptions) =>
          request<McpResourceCatalogOutput>(
            {
              method: "GET",
              path: `/api/mcp/resource`,
              query: { location: input?.["location"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
      client: {
        token: (input: McpClientTokenInput, requestOptions?: RequestOptions) =>
          request<McpClientTokenOutput>(
            {
              method: "POST",
              path: `/api/experimental/client-mcp/token`,
              query: { location: input["location"], name: input["name"] },
              headers: { "x-openbots-ticket": input["x-openbots-ticket"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 403, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
    },
    credential: {
      list: (requestOptions?: RequestOptions) =>
        request<{ readonly data: CredentialListOutput }>(
          { method: "GET", path: `/api/credential`, successStatus: 200, declaredStatuses: [400, 401], empty: false },
          requestOptions,
        ).then((value) => value.data),
      create: (input: CredentialCreateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: CredentialCreateOutput }>(
          {
            method: "POST",
            path: `/api/credential`,
            body: {
              id: input["id"],
              integrationID: input["integrationID"],
              label: input["label"],
              value: input["value"],
              activate: input["activate"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 409],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      update: (input: CredentialUpdateInput, requestOptions?: RequestOptions) =>
        request<CredentialUpdateOutput>(
          {
            method: "PATCH",
            path: `/api/credential/${encodeURIComponent(input.credentialID)}`,
            body: { label: input["label"] },
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      activate: (input: CredentialActivateInput, requestOptions?: RequestOptions) =>
        request<CredentialActivateOutput>(
          {
            method: "POST",
            path: `/api/credential/${encodeURIComponent(input.credentialID)}/activate`,
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      remove: (input: CredentialRemoveInput, requestOptions?: RequestOptions) =>
        request<CredentialRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/credential/${encodeURIComponent(input.credentialID)}`,
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
    },
    environment: {
      list: (input?: EnvironmentListInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentListOutput }>(
          {
            method: "GET",
            path: `/api/environment`,
            query: {
              search: input?.["search"],
              type: input?.["type"],
              filter: input?.["filter"],
              projectID: input?.["projectID"],
              profile: input?.["profile"],
              integration: input?.["integration"],
              page: input?.["page"],
              pageSize: input?.["pageSize"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      get: (input: EnvironmentGetInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentGetOutput }>(
          {
            method: "GET",
            path: `/api/environment/${encodeURIComponent(input.variableID)}`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      create: (input: EnvironmentCreateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentCreateOutput }>(
          {
            method: "POST",
            path: `/api/environment`,
            body: {
              id: input["id"],
              key: input["key"],
              type: input["type"],
              value: input["value"],
              description: input["description"],
              scope: input["scope"],
              projectID: input["projectID"],
              profile: input["profile"],
              integration: input["integration"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      update: (input: EnvironmentUpdateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentUpdateOutput }>(
          {
            method: "PATCH",
            path: `/api/environment/${encodeURIComponent(input.variableID)}`,
            body: {
              type: input["type"],
              value: input["value"],
              description: input["description"],
              scope: input["scope"],
              projectID: input["projectID"],
              profile: input["profile"],
              integration: input["integration"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      remove: (input: EnvironmentRemoveInput, requestOptions?: RequestOptions) =>
        request<EnvironmentRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/environment/${encodeURIComponent(input.variableID)}`,
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      options: (input?: EnvironmentOptionsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentOptionsOutput }>(
          {
            method: "GET",
            path: `/api/environment/options`,
            query: { projectID: input?.["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      defaults: (input?: EnvironmentDefaultsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentDefaultsOutput }>(
          {
            method: "GET",
            path: `/api/environment/defaults`,
            query: { projectID: input?.["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      setDefaults: (input?: EnvironmentSetDefaultsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentSetDefaultsOutput }>(
          {
            method: "PUT",
            path: `/api/environment/defaults`,
            body: {
              projectID: input?.["projectID"],
              environment: input?.["environment"],
              integrations: input?.["integrations"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      export: (input?: EnvironmentExportInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentExportOutput }>(
          {
            method: "POST",
            path: `/api/environment/export`,
            body: { projectID: input?.["projectID"], profile: input?.["profile"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      import: (input: EnvironmentImportInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentImportOutput }>(
          {
            method: "POST",
            path: `/api/environment/import`,
            body: {
              content: input["content"],
              format: input["format"],
              scope: input["scope"],
              projectID: input["projectID"],
              profile: input["profile"],
              integration: input["integration"],
              overwrite: input["overwrite"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      reveal: (input: EnvironmentRevealInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: EnvironmentRevealOutput }>(
          {
            method: "POST",
            path: `/api/environment/${encodeURIComponent(input.variableID)}/reveal`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
    },
    schedule: {
      list: (requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleListOutput }>(
          { method: "GET", path: `/api/schedule`, successStatus: 200, declaredStatuses: [400, 401], empty: false },
          requestOptions,
        ).then((value) => value.data),
      create: (input: ScheduleCreateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleCreateOutput }>(
          {
            method: "POST",
            path: `/api/schedule`,
            body: {
              title: input["title"],
              prompt: input["prompt"],
              agent: input["agent"],
              model: input["model"],
              projectID: input["projectID"],
              kind: input["kind"],
              at: input["at"],
              everyMinutes: input["everyMinutes"],
              cron: input["cron"],
              timezone: input["timezone"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      update: (input: ScheduleUpdateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleUpdateOutput }>(
          {
            method: "PATCH",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}`,
            body: {
              id: input["id"],
              title: input["title"],
              prompt: input["prompt"],
              agent: input["agent"],
              model: input["model"],
              projectID: input["projectID"],
              kind: input["kind"],
              at: input["at"],
              everyMinutes: input["everyMinutes"],
              cron: input["cron"],
              timezone: input["timezone"],
              enabled: input["enabled"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      remove: (input: ScheduleRemoveInput, requestOptions?: RequestOptions) =>
        request<ScheduleRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}`,
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      pause: (input: SchedulePauseInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: SchedulePauseOutput }>(
          {
            method: "POST",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}/pause`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      resume: (input: ScheduleResumeInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleResumeOutput }>(
          {
            method: "POST",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}/resume`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      run: (input: ScheduleRunInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleRunOutput }>(
          {
            method: "POST",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}/run`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      cancel: (input: ScheduleCancelInput, requestOptions?: RequestOptions) =>
        request<ScheduleCancelOutput>(
          {
            method: "POST",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}/cancel`,
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      runs: (input: ScheduleRunsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleRunsOutput }>(
          {
            method: "GET",
            path: `/api/schedule/${encodeURIComponent(input.scheduleID)}/runs`,
            query: { limit: input["limit"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      retry: (input: ScheduleRetryInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleRetryOutput }>(
          {
            method: "POST",
            path: `/api/schedule/runs/${encodeURIComponent(input.runID)}/retry`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      health: (requestOptions?: RequestOptions) =>
        request<{ readonly data: ScheduleHealthOutput }>(
          {
            method: "GET",
            path: `/api/scheduler/health`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
    },
    knowledge: {
      list: (input?: KnowledgeListInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeListOutput }>(
          {
            method: "GET",
            path: `/api/knowledge`,
            query: { projectID: input?.["projectID"], search: input?.["search"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      create: (input: KnowledgeCreateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeCreateOutput }>(
          {
            method: "POST",
            path: `/api/knowledge`,
            body: {
              title: input["title"],
              content: input["content"],
              contentType: input["contentType"],
              category: input["category"],
              tags: input["tags"],
              scope: input["scope"],
              projectID: input["projectID"],
              source: input["source"],
              sourceReference: input["sourceReference"],
              sensitivity: input["sensitivity"],
              credentialID: input["credentialID"],
              expiresAt: input["expiresAt"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      update: (input: KnowledgeUpdateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeUpdateOutput }>(
          {
            method: "PATCH",
            path: `/api/knowledge/${encodeURIComponent(input.entryID)}`,
            body: {
              id: input["id"],
              projectID: input["projectID"],
              title: input["title"],
              content: input["content"],
              contentType: input["contentType"],
              category: input["category"],
              tags: input["tags"],
              sensitivity: input["sensitivity"],
              credentialID: input["credentialID"],
              expiresAt: input["expiresAt"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      remove: (input: KnowledgeRemoveInput, requestOptions?: RequestOptions) =>
        request<KnowledgeRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/knowledge/${encodeURIComponent(input.entryID)}`,
            query: { projectID: input["projectID"] },
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      search: (input: KnowledgeSearchInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeSearchOutput }>(
          {
            method: "GET",
            path: `/api/knowledge/search`,
            query: { q: input["q"], projectID: input["projectID"], limit: input["limit"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      stats: (input?: KnowledgeStatsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeStatsOutput }>(
          {
            method: "GET",
            path: `/api/knowledge/stats`,
            query: { projectID: input?.["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      files: (input?: KnowledgeFilesInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeFilesOutput }>(
          {
            method: "GET",
            path: `/api/knowledge/files`,
            query: { projectID: input?.["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      upload: (input: KnowledgeUploadInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeUploadOutput }>(
          {
            method: "POST",
            path: `/api/knowledge/files`,
            body: { name: input["name"], data: input["data"], scope: input["scope"], projectID: input["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      reindex: (input: KnowledgeReindexInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: KnowledgeReindexOutput }>(
          {
            method: "POST",
            path: `/api/knowledge/files/${encodeURIComponent(input.fileID)}/reindex`,
            query: { projectID: input["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      removeFile: (input: KnowledgeRemoveFileInput, requestOptions?: RequestOptions) =>
        request<KnowledgeRemoveFileOutput>(
          {
            method: "DELETE",
            path: `/api/knowledge/files/${encodeURIComponent(input.fileID)}`,
            query: { projectID: input["projectID"] },
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
    },
    cli: {
      list: (input?: CliListInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: CliListOutput }>(
          {
            method: "GET",
            path: `/api/cli`,
            query: { refresh: input?.["refresh"] },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      configure: (input: CliConfigureInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: CliConfigureOutput }>(
          {
            method: "PUT",
            path: `/api/cli/${encodeURIComponent(input.cliID)}/config`,
            body: {
              name: input["name"],
              executable: input["executable"],
              documentation: input["documentation"],
              versionArgs: input["versionArgs"],
              loginArgs: input["loginArgs"],
              statusArgs: input["statusArgs"],
              chatArgs: input["chatArgs"],
              environment: input["environment"],
              transport: input["transport"],
              approve: input["approve"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      remove: (input: CliRemoveInput, requestOptions?: RequestOptions) =>
        request<CliRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/cli/${encodeURIComponent(input.cliID)}`,
            successStatus: 204,
            declaredStatuses: [400, 401],
            empty: true,
          },
          requestOptions,
        ),
      login: {
        start: (input: CliLoginStartInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: CliLoginStartOutput }>(
            {
              method: "POST",
              path: `/api/cli/${encodeURIComponent(input.cliID)}/login`,
              successStatus: 200,
              declaredStatuses: [400, 401],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        status: (input: CliLoginStatusInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: CliLoginStatusOutput }>(
            {
              method: "GET",
              path: `/api/cli/${encodeURIComponent(input.cliID)}/login/${encodeURIComponent(input.attemptID)}`,
              successStatus: 200,
              declaredStatuses: [400, 401],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        cancel: (input: CliLoginCancelInput, requestOptions?: RequestOptions) =>
          request<CliLoginCancelOutput>(
            {
              method: "DELETE",
              path: `/api/cli/${encodeURIComponent(input.cliID)}/login/${encodeURIComponent(input.attemptID)}`,
              successStatus: 204,
              declaredStatuses: [400, 401],
              empty: true,
            },
            requestOptions,
          ),
      },
      models: (input: CliModelsInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: CliModelsOutput }>(
          {
            method: "GET",
            path: `/api/cli/${encodeURIComponent(input.cliID)}/models`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
    },
    "server.catalog": {
      read: (requestOptions?: RequestOptions) =>
        request<ServerCatalogReadOutput>(
          { method: "GET", path: `/api/catalog`, successStatus: 200, declaredStatuses: [400, 401], empty: false },
          requestOptions,
        ),
      refresh: (requestOptions?: RequestOptions) =>
        request<ServerCatalogRefreshOutput>(
          {
            method: "POST",
            path: `/api/catalog/refresh`,
            body: {},
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ),
    },
    project: {
      list: (input?: ProjectListInput, requestOptions?: RequestOptions) =>
        request<ProjectListOutput>(
          {
            method: "GET",
            path: `/api/project`,
            query: { archived: input?.["archived"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      projectV2: {
        create: (input: ProjectProjectV2CreateInput, requestOptions?: RequestOptions) =>
          request<ProjectProjectV2CreateOutput>(
            {
              method: "POST",
              path: `/api/project-v2`,
              body: {
                id: input["id"],
                name: input["name"],
                description: input["description"],
                instructions: input["instructions"],
                icon: input["icon"],
                color: input["color"],
                roots: input["roots"],
                defaultRoot: input["defaultRoot"],
                preferences: input["preferences"],
                isPinned: input["isPinned"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        list: (input?: ProjectProjectV2ListInput, requestOptions?: RequestOptions) =>
          request<ProjectProjectV2ListOutput>(
            {
              method: "GET",
              path: `/api/project-v2`,
              query: { archived: input?.["archived"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        get: (input: ProjectProjectV2GetInput, requestOptions?: RequestOptions) =>
          request<ProjectProjectV2GetOutput>(
            {
              method: "GET",
              path: `/api/project-v2/${encodeURIComponent(input.projectID)}`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        update: (input: ProjectProjectV2UpdateInput, requestOptions?: RequestOptions) =>
          request<ProjectProjectV2UpdateOutput>(
            {
              method: "PATCH",
              path: `/api/project-v2/${encodeURIComponent(input.projectID)}`,
              body: {
                name: input["name"],
                description: input["description"],
                instructions: input["instructions"],
                icon: input["icon"],
                color: input["color"],
                roots: input["roots"],
                defaultRoot: input["defaultRoot"],
                removeRoots: input["removeRoots"],
                reassignTo: input["reassignTo"],
                preferences: input["preferences"],
                isPinned: input["isPinned"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        archive: (input: ProjectProjectV2ArchiveInput, requestOptions?: RequestOptions) =>
          request<ProjectProjectV2ArchiveOutput>(
            {
              method: "POST",
              path: `/api/project-v2/${encodeURIComponent(input.projectID)}/archive`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        restore: (input: ProjectProjectV2RestoreInput, requestOptions?: RequestOptions) =>
          request<ProjectProjectV2RestoreOutput>(
            {
              method: "POST",
              path: `/api/project-v2/${encodeURIComponent(input.projectID)}/restore`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
      approval: {
        get: (input: ProjectApprovalGetInput, requestOptions?: RequestOptions) =>
          request<ProjectApprovalGetOutput>(
            {
              method: "GET",
              path: `/api/project/${encodeURIComponent(input.projectID)}/approval`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
        update: (input: ProjectApprovalUpdateInput, requestOptions?: RequestOptions) =>
          request<ProjectApprovalUpdateOutput>(
            {
              method: "PUT",
              path: `/api/project/${encodeURIComponent(input.projectID)}/approval`,
              body: {
                mode: input["mode"],
                categories: input["categories"],
                expectedRevision: input["expectedRevision"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 409],
              empty: false,
            },
            requestOptions,
          ),
      },
      audit: {
        list: (input: ProjectAuditListInput, requestOptions?: RequestOptions) =>
          request<ProjectAuditListOutput>(
            {
              method: "GET",
              path: `/api/project/${encodeURIComponent(input.projectID)}/permission/audit`,
              query: { limit: input["limit"], before: input["before"], beforeID: input["beforeID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
      update: (input: ProjectUpdateInput, requestOptions?: RequestOptions) =>
        request<ProjectUpdateOutput>(
          {
            method: "PATCH",
            path: `/api/project/${encodeURIComponent(input.projectID)}`,
            body: {
              canonical: input["canonical"],
              name: input["name"],
              icon: input["icon"],
              commands: input["commands"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    form: {
      list: (input?: FormListInput, requestOptions?: RequestOptions) =>
        request<FormListOutput>(
          {
            method: "GET",
            path: `/api/form`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    permission: {
      request: {
        list: (input?: PermissionRequestListInput, requestOptions?: RequestOptions) =>
          request<PermissionRequestListOutput>(
            {
              method: "GET",
              path: `/api/permission/request`,
              query: { location: input?.["location"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
      saved: {
        list: (input?: PermissionSavedListInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: PermissionSavedListOutput }>(
            {
              method: "GET",
              path: `/api/permission/saved`,
              query: { projectID: input?.["projectID"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        update: (input: PermissionSavedUpdateInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: PermissionSavedUpdateOutput }>(
            {
              method: "PATCH",
              path: `/api/permission/saved/${encodeURIComponent(input.id)}`,
              body: { action: input["action"], resource: input["resource"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 409],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        remove: (input: PermissionSavedRemoveInput, requestOptions?: RequestOptions) =>
          request<PermissionSavedRemoveOutput>(
            {
              method: "DELETE",
              path: `/api/permission/saved/${encodeURIComponent(input.id)}`,
              successStatus: 204,
              declaredStatuses: [400, 401, 404],
              empty: true,
            },
            requestOptions,
          ),
      },
      create: (input: PermissionCreateInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: PermissionCreateOutput }>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/permission`,
            body: {
              id: input["id"],
              action: input["action"],
              resources: input["resources"],
              save: input["save"],
              metadata: input["metadata"],
              source: input["source"],
              agent: input["agent"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      list: (input: PermissionListInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: PermissionListOutput }>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/permission`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      get: (input: PermissionGetInput, requestOptions?: RequestOptions) =>
        request<{ readonly data: PermissionGetOutput }>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/permission/${encodeURIComponent(input.requestID)}`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ).then((value) => value.data),
      reply: (input: PermissionReplyInput, requestOptions?: RequestOptions) =>
        request<PermissionReplyOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/permission/${encodeURIComponent(input.requestID)}/reply`,
            body: { decision: input["decision"], message: input["message"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
    },
    file: {
      read: (input: FileReadInput, requestOptions?: RequestOptions) =>
        request<FileReadOutput>(
          {
            method: "GET",
            path: `/api/fs/read/${encodePath(input.path)}`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
            binary: true,
          },
          requestOptions,
        ),
      list: (input?: FileListInput, requestOptions?: RequestOptions) =>
        request<FileListOutput>(
          {
            method: "GET",
            path: `/api/fs/list`,
            query: { location: input?.["location"], path: input?.["path"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      find: (input: FileFindInput, requestOptions?: RequestOptions) =>
        request<FileFindOutput>(
          {
            method: "GET",
            path: `/api/fs/find`,
            query: { location: input["location"], query: input["query"], type: input["type"], limit: input["limit"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      write: (input: FileWriteInput, requestOptions?: RequestOptions) =>
        request<FileWriteOutput>(
          {
            method: "POST",
            path: `/api/experimental/fs/write`,
            query: { location: input["location"], path: input["path"] },
            body: input["payload"],
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
            binaryBody: true,
          },
          requestOptions,
        ),
    },
    command: {
      list: (input?: CommandListInput, requestOptions?: RequestOptions) =>
        request<CommandListOutput>(
          {
            method: "GET",
            path: `/api/command`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    skill: {
      list: (input?: SkillListInput, requestOptions?: RequestOptions) =>
        request<SkillListOutput>(
          {
            method: "GET",
            path: `/api/skill`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      read: (input: SkillReadInput, requestOptions?: RequestOptions) =>
        request<SkillReadOutput>(
          {
            method: "POST",
            path: `/api/skill/read`,
            query: { location: input["location"] },
            body: { path: input["path"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      create: (input: SkillCreateInput, requestOptions?: RequestOptions) =>
        request<SkillCreateOutput>(
          {
            method: "POST",
            path: `/api/skill/create`,
            query: { location: input["location"] },
            body: {
              scope: input["scope"],
              name: input["name"],
              description: input["description"],
              instructions: input["instructions"],
            },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: true,
          },
          requestOptions,
        ),
      update: (input: SkillUpdateInput, requestOptions?: RequestOptions) =>
        request<SkillUpdateOutput>(
          {
            method: "POST",
            path: `/api/skill/update`,
            query: { location: input["location"] },
            body: {
              path: input["path"],
              name: input["name"],
              description: input["description"],
              instructions: input["instructions"],
              revision: input["revision"],
            },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: true,
          },
          requestOptions,
        ),
      delete: (input: SkillDeleteInput, requestOptions?: RequestOptions) =>
        request<SkillDeleteOutput>(
          {
            method: "POST",
            path: `/api/skill/delete`,
            query: { location: input["location"] },
            body: { path: input["path"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: true,
          },
          requestOptions,
        ),
      export: (input: SkillExportInput, requestOptions?: RequestOptions) =>
        request<SkillExportOutput>(
          {
            method: "POST",
            path: `/api/skill/export`,
            query: { location: input["location"] },
            body: { path: input["path"], destination: input["destination"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      importPreview: (input: SkillImportPreviewInput, requestOptions?: RequestOptions) =>
        request<SkillImportPreviewOutput>(
          {
            method: "POST",
            path: `/api/skill/import/preview`,
            query: { location: input["location"] },
            body: { source: input["source"], scope: input["scope"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      importApproval: (input: SkillImportApprovalInput, requestOptions?: RequestOptions) =>
        request<SkillImportApprovalOutput>(
          {
            method: "POST",
            path: `/api/skill/import/approval`,
            query: { location: input["location"] },
            body: { source: input["source"], scope: input["scope"], names: input["names"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
      importInstall: (input: SkillImportInstallInput, requestOptions?: RequestOptions) =>
        request<SkillImportInstallOutput>(
          {
            method: "POST",
            path: `/api/skill/import/install`,
            query: { location: input["location"] },
            body: {
              source: input["source"],
              scope: input["scope"],
              names: input["names"],
              replace: input["replace"],
              approval: input["approval"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 403, 404, 409],
            empty: false,
          },
          requestOptions,
        ),
    },
    rpc: {
      call: (input: RpcCallInput, requestOptions?: RequestOptions) =>
        request<RpcCallOutput>(
          {
            method: "POST",
            path: `/api/rpc/${encodeURIComponent(input.rpcID)}/${encodeURIComponent(input.method)}`,
            query: { location: input["location"] },
            body: { input: input["input"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 500],
            empty: false,
          },
          requestOptions,
        ),
    },
    event: {
      subscribe: (requestOptions?: RequestOptions): AsyncIterable<EventSubscribeOutput> =>
        sse<EventSubscribeOutput>(
          { method: "GET", path: `/api/event`, successStatus: 200, declaredStatuses: [400, 401], empty: false },
          requestOptions,
        ),
    },
    pty: {
      list: (input?: PtyListInput, requestOptions?: RequestOptions) =>
        request<PtyListOutput>(
          {
            method: "GET",
            path: `/api/pty`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      create: (input?: PtyCreateInput, requestOptions?: RequestOptions) =>
        request<PtyCreateOutput>(
          {
            method: "POST",
            path: `/api/pty`,
            query: { location: input?.["location"] },
            body: {
              command: input?.["command"],
              args: input?.["args"],
              cwd: input?.["cwd"],
              title: input?.["title"],
              env: input?.["env"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      get: (input: PtyGetInput, requestOptions?: RequestOptions) =>
        request<PtyGetOutput>(
          {
            method: "GET",
            path: `/api/pty/${encodeURIComponent(input.ptyID)}`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      update: (input: PtyUpdateInput, requestOptions?: RequestOptions) =>
        request<PtyUpdateOutput>(
          {
            method: "PUT",
            path: `/api/pty/${encodeURIComponent(input.ptyID)}`,
            query: { location: input["location"] },
            body: { title: input["title"], size: input["size"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      remove: (input: PtyRemoveInput, requestOptions?: RequestOptions) =>
        request<PtyRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/pty/${encodeURIComponent(input.ptyID)}`,
            query: { location: input["location"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      connect: {
        token: (input: PtyConnectTokenInput, requestOptions?: RequestOptions) =>
          request<PtyConnectTokenOutput>(
            {
              method: "POST",
              path: `/api/pty/${encodeURIComponent(input.ptyID)}/connect-token`,
              query: { location: input["location"] },
              headers: { "x-openbots-ticket": input["x-openbots-ticket"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 403, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
    },
    experimental: {
      persistentPty: {
        read: (input: ExperimentalPersistentPtyReadInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtyReadOutput }>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/terminal/read`,
              query: { lines: input["lines"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        list: (input: ExperimentalPersistentPtyListInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtyListOutput }>(
            {
              method: "GET",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/terminal`,
              successStatus: 200,
              declaredStatuses: [400, 401, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        create: (input: ExperimentalPersistentPtyCreateInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtyCreateOutput }>(
            {
              method: "POST",
              path: `/api/experimental/session/${encodeURIComponent(input.sessionID)}/terminal`,
              body: {
                command: input["command"],
                args: input["args"],
                cwd: input["cwd"],
                title: input["title"],
                env: input["env"],
                size: input["size"],
              },
              successStatus: 200,
              declaredStatuses: [400, 401, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        shutdown: (requestOptions?: RequestOptions) =>
          request<ExperimentalPersistentPtyShutdownOutput>(
            {
              method: "POST",
              path: `/api/experimental/persistent-pty/shutdown`,
              successStatus: 204,
              declaredStatuses: [400, 401, 503],
              empty: true,
            },
            requestOptions,
          ),
        handoff: (requestOptions?: RequestOptions) =>
          request<ExperimentalPersistentPtyHandoffOutput>(
            {
              method: "POST",
              path: `/api/experimental/persistent-pty/handoff`,
              successStatus: 200,
              declaredStatuses: [400, 401, 503],
              empty: false,
            },
            requestOptions,
          ),
        get: (input: ExperimentalPersistentPtyGetInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtyGetOutput }>(
            {
              method: "GET",
              path: `/api/experimental/persistent-pty/${encodeURIComponent(input.ptyID)}`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        update: (input: ExperimentalPersistentPtyUpdateInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtyUpdateOutput }>(
            {
              method: "PUT",
              path: `/api/experimental/persistent-pty/${encodeURIComponent(input.ptyID)}`,
              body: { attachmentID: input["attachmentID"], size: input["size"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        snapshot: (input: ExperimentalPersistentPtySnapshotInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtySnapshotOutput }>(
            {
              method: "GET",
              path: `/api/experimental/persistent-pty/${encodeURIComponent(input.ptyID)}/snapshot`,
              successStatus: 200,
              declaredStatuses: [400, 401, 404, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
        remove: (input: ExperimentalPersistentPtyRemoveInput, requestOptions?: RequestOptions) =>
          request<ExperimentalPersistentPtyRemoveOutput>(
            {
              method: "DELETE",
              path: `/api/experimental/persistent-pty/${encodeURIComponent(input.ptyID)}`,
              successStatus: 204,
              declaredStatuses: [400, 401, 404, 503],
              empty: true,
            },
            requestOptions,
          ),
        connectToken: (input: ExperimentalPersistentPtyConnectTokenInput, requestOptions?: RequestOptions) =>
          request<{ readonly data: ExperimentalPersistentPtyConnectTokenOutput }>(
            {
              method: "POST",
              path: `/api/experimental/persistent-pty/${encodeURIComponent(input.ptyID)}/connect-token`,
              headers: { "x-openbots-ticket": input["x-openbots-ticket"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 403, 404, 503],
              empty: false,
            },
            requestOptions,
          ).then((value) => value.data),
      },
    },
    shell: {
      list: (input?: ShellListInput, requestOptions?: RequestOptions) =>
        request<ShellListOutput>(
          {
            method: "GET",
            path: `/api/shell`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      create: (input: ShellCreateInput, requestOptions?: RequestOptions) =>
        request<ShellCreateOutput>(
          {
            method: "POST",
            path: `/api/shell`,
            query: { location: input["location"] },
            body: {
              command: input["command"],
              cwd: input["cwd"],
              timeout: input["timeout"],
              metadata: input["metadata"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      get: (input: ShellGetInput, requestOptions?: RequestOptions) =>
        request<ShellGetOutput>(
          {
            method: "GET",
            path: `/api/shell/${encodeURIComponent(input.id)}`,
            query: { location: input["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      output: (input: ShellOutputInput, requestOptions?: RequestOptions) =>
        request<ShellOutputOutput>(
          {
            method: "GET",
            path: `/api/shell/${encodeURIComponent(input.id)}/output`,
            query: { location: input["location"], cursor: input["cursor"], limit: input["limit"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      remove: (input: ShellRemoveInput, requestOptions?: RequestOptions) =>
        request<ShellRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/shell/${encodeURIComponent(input.id)}`,
            query: { location: input["location"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
    },
    task: {
      list: (input?: TaskListInput, requestOptions?: RequestOptions) =>
        request<TaskListOutput>(
          {
            method: "GET",
            path: `/api/task`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    requirement: {
      get: (input: RequirementGetInput, requestOptions?: RequestOptions) =>
        request<RequirementGetOutput>(
          {
            method: "GET",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/requirement`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      answer: (input: RequirementAnswerInput, requestOptions?: RequestOptions) =>
        request<RequirementAnswerOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/requirement/answer`,
            body: { specID: input["specID"], expectedVersion: input["expectedVersion"], answers: input["answers"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      cancel: (input: RequirementCancelInput, requestOptions?: RequestOptions) =>
        request<RequirementCancelOutput>(
          {
            method: "POST",
            path: `/api/session/${encodeURIComponent(input.sessionID)}/requirement/cancel`,
            body: { specID: input["specID"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    reference: {
      list: (input?: ReferenceListInput, requestOptions?: RequestOptions) =>
        request<ReferenceListOutput>(
          {
            method: "GET",
            path: `/api/reference`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
    },
    worktree: {
      list: (input: WorktreeListInput, requestOptions?: RequestOptions) =>
        request<WorktreeListOutput>(
          {
            method: "GET",
            path: `/api/worktree`,
            query: { projectID: input["projectID"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      create: (input: WorktreeCreateInput, requestOptions?: RequestOptions) =>
        request<WorktreeCreateOutput>(
          {
            method: "POST",
            path: `/api/worktree`,
            body: {
              projectID: input["projectID"],
              from: input["from"],
              branch: input["branch"],
              directory: input["directory"],
              name: input["name"],
            },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      remove: (input: WorktreeRemoveInput, requestOptions?: RequestOptions) =>
        request<WorktreeRemoveOutput>(
          {
            method: "DELETE",
            path: `/api/worktree`,
            body: { projectID: input["projectID"], directory: input["directory"], force: input["force"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
      refresh: (input: WorktreeRefreshInput, requestOptions?: RequestOptions) =>
        request<WorktreeRefreshOutput>(
          {
            method: "POST",
            path: `/api/worktree/refresh`,
            body: { projectID: input["projectID"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
    },
    vcs: {
      init: (input?: VcsInitInput, requestOptions?: RequestOptions) =>
        request<VcsInitOutput>(
          {
            method: "POST",
            path: `/api/vcs/init`,
            query: { location: input?.["location"], provider: input?.["provider"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404, 409, 501, 503],
            empty: true,
          },
          requestOptions,
        ),
      get: (input?: VcsGetInput, requestOptions?: RequestOptions) =>
        request<VcsGetOutput>(
          {
            method: "GET",
            path: `/api/vcs`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      base: (input?: VcsBaseInput, requestOptions?: RequestOptions) =>
        request<VcsBaseOutput>(
          {
            method: "GET",
            path: `/api/vcs/base`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
      status: (input?: VcsStatusInput, requestOptions?: RequestOptions) =>
        request<VcsStatusOutput>(
          {
            method: "GET",
            path: `/api/vcs/status`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      branch: {
        list: (input?: VcsBranchListInput, requestOptions?: RequestOptions) =>
          request<VcsBranchListOutput>(
            {
              method: "GET",
              path: `/api/vcs/branch`,
              query: { location: input?.["location"], search: input?.["search"], limit: input?.["limit"] },
              successStatus: 200,
              declaredStatuses: [400, 401, 404],
              empty: false,
            },
            requestOptions,
          ),
      },
      diff: (input: VcsDiffInput, requestOptions?: RequestOptions) =>
        request<VcsDiffOutput>(
          {
            method: "GET",
            path: `/api/vcs/diff`,
            query: { location: input["location"], mode: input["mode"], base: input["base"], context: input["context"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
    },
    debug: {
      heapDump: (input?: DebugHeapDumpInput, requestOptions?: RequestOptions) =>
        request<DebugHeapDumpOutput>(
          {
            method: "POST",
            path: `/api/debug/heap-dump`,
            query: { directory: input?.["directory"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 500],
            empty: false,
          },
          requestOptions,
        ),
      location: {
        list: (requestOptions?: RequestOptions) =>
          request<DebugLocationListOutput>(
            {
              method: "GET",
              path: `/api/debug/location`,
              successStatus: 200,
              declaredStatuses: [400, 401],
              empty: false,
            },
            requestOptions,
          ),
        evict: (input?: DebugLocationEvictInput, requestOptions?: RequestOptions) =>
          request<DebugLocationEvictOutput>(
            {
              method: "DELETE",
              path: `/api/debug/location`,
              query: { location: input?.["location"] },
              successStatus: 204,
              declaredStatuses: [400, 401],
              empty: true,
            },
            requestOptions,
          ),
      },
      processTable: (requestOptions?: RequestOptions) =>
        request<DebugProcessTableOutput>(
          {
            method: "GET",
            path: `/api/debug/process-table`,
            successStatus: 200,
            declaredStatuses: [400, 401],
            empty: false,
          },
          requestOptions,
        ),
    },
    migration: {
      v1: {
        status: (requestOptions?: RequestOptions) =>
          request<MigrationV1StatusOutput>(
            {
              method: "GET",
              path: `/api/experimental/migration/v1`,
              successStatus: 200,
              declaredStatuses: [400, 401],
              empty: false,
            },
            requestOptions,
          ),
      },
    },
    "server.namespace-migration": {
      experimental: {
        migration: {
          namespace: {
            status: (
              input?: ServerNamespaceMigrationExperimentalMigrationNamespaceStatusInput,
              requestOptions?: RequestOptions,
            ) =>
              request<ServerNamespaceMigrationExperimentalMigrationNamespaceStatusOutput>(
                {
                  method: "GET",
                  path: `/api/experimental/migration/namespace`,
                  query: { directory: input?.["directory"] },
                  successStatus: 200,
                  declaredStatuses: [400, 401],
                  empty: false,
                },
                requestOptions,
              ),
            apply: (
              input: ServerNamespaceMigrationExperimentalMigrationNamespaceApplyInput,
              requestOptions?: RequestOptions,
            ) =>
              request<ServerNamespaceMigrationExperimentalMigrationNamespaceApplyOutput>(
                {
                  method: "POST",
                  path: `/api/experimental/migration/namespace`,
                  query: { directory: input["directory"] },
                  body: { confirm: input["confirm"] },
                  successStatus: 200,
                  declaredStatuses: [400, 401],
                  empty: false,
                },
                requestOptions,
              ),
          },
        },
      },
    },
    websearch: {
      providers: (input?: WebsearchProvidersInput, requestOptions?: RequestOptions) =>
        request<WebsearchProvidersOutput>(
          {
            method: "GET",
            path: `/api/websearch/provider`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
      query: (input: WebsearchQueryInput, requestOptions?: RequestOptions) =>
        request<WebsearchQueryOutput>(
          {
            method: "POST",
            path: `/api/websearch`,
            query: { location: input["location"] },
            body: { query: input["query"], providerID: input["providerID"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404, 503],
            empty: false,
          },
          requestOptions,
        ),
    },
    config: {
      get: (input?: ConfigGetInput, requestOptions?: RequestOptions) =>
        request<ConfigGetOutput>(
          {
            method: "GET",
            path: `/api/config`,
            query: { location: input?.["location"] },
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      shells: (requestOptions?: RequestOptions) =>
        request<ConfigShellsOutput>(
          {
            method: "GET",
            path: `/api/config/shell`,
            successStatus: 200,
            declaredStatuses: [400, 401, 404],
            empty: false,
          },
          requestOptions,
        ),
      update: (input: ConfigUpdateInput, requestOptions?: RequestOptions) =>
        request<ConfigUpdateOutput>(
          {
            method: "PATCH",
            path: `/api/experimental/config`,
            body: { shell: input["shell"] },
            successStatus: 204,
            declaredStatuses: [400, 401, 404],
            empty: true,
          },
          requestOptions,
        ),
    },
  }
}

function encodePath(value: string): string {
  return value.split("/").map(encodeURIComponent).join("/")
}

function appendQuery(params: URLSearchParams, key: string, value: unknown): void {
  if (value === undefined) return
  if (value === null) {
    params.append(key, "null")
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) appendQuery(params, key, item)
    return
  }
  if (typeof value === "object") {
    for (const [child, item] of Object.entries(value)) appendQuery(params, `${key}[${child}]`, item)
    return
  }
  params.append(key, String(value))
}

async function json(response: Response): Promise<unknown> {
  if (!isContentType(response, "application/json") && !response.headers.get("content-type")?.includes("+json")) {
    try {
      await response.body?.cancel()
    } catch {}
    throw new ClientError("UnsupportedContentType", { detail: response.headers.get("content-type") })
  }
  let text: string
  try {
    text = await response.text()
  } catch (cause) {
    throw new ClientError("Transport", { cause })
  }
  if (text === "") throw new ClientError("MalformedResponse")
  try {
    return JSON.parse(text)
  } catch (cause) {
    throw new ClientError("MalformedResponse", { cause })
  }
}

type DeclaredErrorBody = {
  readonly _tag?: string
  readonly message?: string
  readonly data?: { readonly message?: string }
}

/** Throw declared error bodies as Errors. The body's fields stay on the error, so narrowing on `_tag` or `name` still works. */
function declared(body: DeclaredErrorBody) {
  const error = Object.assign(new Error(body.message ?? body.data?.message), body)
  if (body._tag) error.name = body._tag
  return error
}

function isContentType(response: Response, expected: string) {
  return response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() === expected
}
