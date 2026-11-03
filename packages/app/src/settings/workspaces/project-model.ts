import { getFilename } from "@openbots/util/path"
import type { ProjectUpdateInput } from "@openbots/client/promise"
import { createMemo, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { useGlobal } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import type { LocalProject } from "@/shell/state/layout"
import { ServerConnection } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"
import { listingProbe } from "./folder-availability"
import { createProjectFolders } from "./project-folders"

type ProjectPatch = Pick<ProjectUpdateInput, "name" | "icon" | "commands">

export function createEditProjectModel(props: { project: LocalProject; server: ServerConnection.Any }) {
  const language = useLanguage()
  const global = useGlobal()
  const serverCtx = createMemo(() => global.ensureServerCtx(props.server))
  const folderName = createMemo(() => getFilename(props.project.worktree))
  const defaultName = createMemo(() => props.project.name || folderName())

  const [store, setStore] = createStore({
    color: props.project.icon?.color,
    iconOverride: props.project.icon?.override,
    startup: props.project.commands?.start ?? "",
    instructions: "",
    instructionsSaving: false,
    dragOver: false,
    iconHover: false,
    saving: 0,
  })

  /** Undefined until the stored value is known, so an unread field is never saved as an empty one. */
  let savedInstructions: string | undefined

  const saved = {
    startup: store.startup.trim(),
    color: store.color,
    iconOverride: store.iconOverride,
  }

  let iconInput: HTMLInputElement | undefined
  let queue = Promise.resolve()

  // The name and the source folders are one draft so Cancel can discard both; icon, colour and the
  // startup script keep their existing per-field autosave.
  const folders = createProjectFolders({
    // A project opened before it has a folder has no directory to match, so it is found by its stable ID.
    projectID: props.project.worktree ? undefined : props.project.id,
    directory: props.project.worktree,
    fallbackName: defaultName(),
    deps: {
      load: () => serverCtx().sdk.api.project.projectV2.list(),
      save: (input) => serverCtx().sdk.api.project.projectV2.update(input),
      // The project's own directory stays the location, so a root on another drive is probed by
      // absolute path instead of booting a second location for it.
      probe: listingProbe((directory) =>
        serverCtx().sdk.api.file.list({ location: { directory: props.project.worktree }, path: directory }),
      ),
      mirror: async (name) => {
        if (!props.project.worktree || !props.project.id || props.project.id === "global") return
        // The directory-based project record still supplies names to the settings list and dialogs.
        const project = await serverCtx().sdk.api.project.update({
          projectID: props.project.id,
          name: name === folderName() ? "" : name,
        })
        serverCtx().sync.project.update(project)
      },
      warn: (message) =>
        showToast({
          variant: "error",
          title: language.t("project.folders.error.save"),
          description: message,
        }),
    },
  })

  // Instructions belong to the project record rather than to the folder draft, so they load after the
  // record is resolved and save on their own.
  const loadInstructions = async () => {
    const projectID = folders.state.projectID
    if (!projectID) return
    const info = await serverCtx().sdk.api.project.projectV2.get({ projectID }).catch(() => undefined)
    if (!info) return
    savedInstructions = info.instructions ?? ""
    setStore("instructions", savedInstructions)

    // Only the V2 record describes a project with no folder, so its colour and icon come from there rather
    // than from a directory project row.
    if (!props.project.worktree) {
      setStore({ color: info.color, iconOverride: info.icon })
      saved.color = store.color
      saved.iconOverride = store.iconOverride
    }
  }

  const saveInstructions = () => {
    const projectID = folders.state.projectID
    const value = store.instructions.trim()
    if (!projectID || savedInstructions === undefined || store.instructionsSaving || value === savedInstructions) return
    setStore("instructionsSaving", true)
    void serverCtx()
      .sdk.api.project.projectV2.update({ projectID, instructions: value || null })
      .then(() => {
        savedInstructions = value
      })
      .catch((cause: unknown) =>
        showToast({
          variant: "error",
          title: language.t("project.settings.instructions.saveFailed"),
          description: cause instanceof Error ? cause.message : language.t("common.requestFailed"),
        }),
      )
      .finally(() => setStore("instructionsSaving", false))
  }

  // A disconnected server cannot answer for any folder, and "unavailable" would be a wrong answer
  // about the user's disk rather than about the connection.
  onMount(() =>
    void folders.load().then(() => {
      void loadInstructions()
      if (serverCtx().sdk.connection.status() === "connected") return folders.refreshChecks()
    }),
  )

  const persist = (patch: ProjectPatch, complete: () => void) => {
    setStore("saving", (value) => value + 1)
    queue = queue
      .then(async () => {
        if (!props.project.worktree) {
          // With no folder there is no directory project row to patch: the V2 record stores the icon and
          // colour itself, and a worktree startup script has no folder to belong to.
          const projectID = props.project.id

          if (patch.icon && projectID)
            await serverCtx()
              .sdk.api.project.projectV2.update({
                projectID,
                icon: patch.icon.override || null,
                color: patch.icon.color || null,
              })

          return
        }

        if (props.project.id && props.project.id !== "global") {
          const project = await serverCtx().sdk.api.project.update({ projectID: props.project.id, ...patch })
          serverCtx().sync.project.update(project)

          return
        }

        serverCtx().sync.project.meta(props.project.worktree, patch)
      })
      .then(complete)
      .catch((error: unknown) => {
        showToast({
          variant: "error",
          title: language.t("common.requestFailed"),
          description: error instanceof Error ? error.message : language.t("common.requestFailed"),
        })
      })
      .finally(() => setStore("saving", (value) => value - 1))
  }

  const saveStartup = () => {
    const value = store.startup.trim()

    if (!store.saving && value === saved.startup) return
    persist({ commands: { start: value } }, () => {
      saved.startup = value
    })
  }

  const saveIcon = (color = store.color, override = store.iconOverride) => {
    if (!store.saving && color === saved.color && override === saved.iconOverride) return
    persist({ icon: { color: color ?? "", override: override ?? "" } }, () => {
      saved.color = color
      saved.iconOverride = override
    })
  }

  function selectFile(file: File) {
    if (!file.type.startsWith("image/")) return
    const reader = new FileReader()
    reader.onload = (event) => {
      const result = event.target?.result

      if (typeof result !== "string") return
      setStore("iconOverride", result)
      setStore("iconHover", false)
      saveIcon(store.color, result)
    }

    reader.readAsDataURL(file)
  }

  return {
    store,
    setStore,
    folders,
    folderName,
    defaultName,
    saveStartup,
    saveInstructions,
    /** A workspace with no V2 record cannot use the folder draft's Save, so its name keeps autosaving. */
    saveName() {
      if (folders.state.status !== "missing") return
      const name = folders.state.name.trim()
      if (name === (props.project.name ?? "")) return
      persist({ name: name === folderName() ? "" : name }, () => {})
    },
    setColor(value: string | undefined) {
      setStore("color", value)
      saveIcon(value, store.iconOverride)
    },
    drop(event: DragEvent) {
      event.preventDefault()
      setStore("dragOver", false)
      const file = event.dataTransfer?.files[0]
      if (file) selectFile(file)
    },
    dragOver(event: DragEvent) {
      event.preventDefault()
      setStore("dragOver", true)
    },
    dragLeave() {
      setStore("dragOver", false)
    },
    inputChange(input: HTMLInputElement) {
      const file = input.files?.[0]
      if (file) selectFile(file)
    },
    iconClick() {
      if (store.iconOverride && store.iconHover) {
        setStore("iconOverride", "")
        saveIcon(store.color, "")

        return
      }

      iconInput?.click()
    },
    setIconInput(input: HTMLInputElement) {
      iconInput = input
    },
  }
}
