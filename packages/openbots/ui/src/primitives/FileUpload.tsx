import {
  createSignal,
  For,
  Show,
  splitProps,
  type ComponentProps,
} from "solid-js"

export interface FileUploadFile {
  id: string
  name: string
  size: number
  type: string
  progress?: number
  error?: string
}

export interface FileUploadProps
  extends Omit<ComponentProps<"div">, "onDrop" | "onChange"> {
  accept?: string
  maxSize?: number // in bytes
  multiple?: boolean
  disabled?: boolean
  files?: FileUploadFile[]
  onFilesSelected?: (files: File[]) => void
  onFileRemove?: (fileId: string) => void
}

export function FileUpload(props: FileUploadProps) {
  const [local, rest] = splitProps(props, [
    "accept",
    "maxSize",
    "multiple",
    "disabled",
    "files",
    "onFilesSelected",
    "onFileRemove",
    "class",
    "classList",
  ])

  const [isDragging, setIsDragging] = createSignal(false)
  let inputRef: HTMLInputElement | undefined

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault()
    if (local.disabled) return
    setIsDragging(true)
  }

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const validateAndEmit = (fileList: FileList | null) => {
    if (!fileList || local.disabled) return
    const validFiles: File[] = []
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i]
      if (local.maxSize && file.size > local.maxSize) {
        continue
      }
      validFiles.push(file)
    }
    if (validFiles.length > 0) {
      local.onFilesSelected?.(validFiles)
    }
  }

  const handleDrop = (e: DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (local.disabled) return
    validateAndEmit(e.dataTransfer?.files ?? null)
  }

  return (
    <div
      data-component="file-upload"
      data-disabled={local.disabled ? "" : undefined}
      data-dragging={isDragging() ? "" : undefined}
      class="w-full flex flex-col gap-2 font-sans"
      classList={{
        ...(local.classList ?? {}),
        [local.class ?? ""]: !!local.class,
      }}
      {...rest}
    >
      <input
        ref={inputRef}
        type="file"
        accept={local.accept}
        multiple={local.multiple}
        disabled={local.disabled}
        tabIndex={-1}
        class="sr-only"
        onChange={(e) => validateAndEmit(e.currentTarget.files)}
      />

      <div
        role="button"
        tabIndex={local.disabled ? -1 : 0}
        onClick={() => !local.disabled && inputRef?.click()}
        onKeyDown={(e) => {
          if (!local.disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault()
            inputRef?.click()
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        class={`border-2 border-dashed rounded-[var(--ob-radius-lg,12px)] p-4 text-center flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer select-none ${
          local.disabled
            ? "border-[var(--ob-border-subtle,#e2e6f0)] bg-[var(--ob-surface-hover,#f0f5ff)] opacity-50 cursor-not-allowed"
            : isDragging()
              ? "border-[var(--ob-primary,#1263f1)] bg-[var(--ob-surface-soft,#f0f5ff)]"
              : "border-[var(--ob-border,#e2e6f0)] bg-[var(--ob-surface-card,#ffffff)] hover:border-[var(--ob-primary,#1263f1)] hover:bg-[var(--ob-surface-hover,#f0f5ff)]"
        }`}
      >
        <svg
          class="w-6 h-6 text-[var(--ob-primary,#1263f1)]"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          viewBox="0 0 24 24"
        >
          <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
          <polyline points="12 12 12 16 12 12" />
          <polyline points="9 15 12 12 15 15" />
        </svg>
        <div class="text-xs font-medium text-[var(--ob-text-primary,#131b2e)]">
          Drag and drop files here
        </div>
        <div class="text-[11px] text-[var(--ob-text-muted,#8e9bae)]">
          or <span class="text-[var(--ob-primary,#1263f1)] underline">click to browse</span>
        </div>
      </div>

      <Show when={local.files && local.files.length > 0}>
        <div class="flex flex-col gap-1.5">
          <For each={local.files}>
            {(file) => (
              <div class="flex items-center justify-between p-2 rounded-[var(--ob-radius-md,8px)] border border-[var(--ob-border-subtle,#e2e6f0)] bg-[var(--ob-surface-card,#ffffff)] text-xs">
                <div class="flex flex-col min-w-0 flex-1 mr-2">
                  <span class="truncate font-medium text-[var(--ob-text-primary,#131b2e)]">
                    {file.name}
                  </span>
                  <span class="text-[10px] text-[var(--ob-text-muted,#8e9bae)]">
                    {(file.size / 1024).toFixed(1)} KB
                  </span>
                  <Show when={file.progress !== undefined}>
                    <div class="w-full bg-[var(--ob-border-subtle,#e2e6f0)] h-1 rounded-full mt-1 overflow-hidden">
                      <div
                        class="bg-[var(--ob-primary,#1263f1)] h-full transition-all duration-150"
                        style={{ width: `${file.progress}%` }}
                      />
                    </div>
                  </Show>
                </div>
                <Show when={local.onFileRemove}>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => local.onFileRemove?.(file.id)}
                    class="text-[var(--ob-text-muted,#8e9bae)] hover:text-[var(--ob-state-error,#ef4444)] cursor-pointer p-1 leading-none text-sm"
                  >
                    ×
                  </button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}
