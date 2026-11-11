import type {
  ContentPart,
  ImageAttachmentPart,
  PasteAttachmentPart,
  PathAttachmentPart,
  Prompt,
  QuotePart,
} from "./state"

export type ComposerAttachmentPart = ImageAttachmentPart | PathAttachmentPart | PasteAttachmentPart

/** File, image, and pasted-text parts that carry attachment identity. */
export function isAttachment(part: ContentPart): part is ComposerAttachmentPart {
  return part.type === "image" || part.type === "path" || part.type === "paste"
}

/** Parts that sit beside the text rather than inside it, including structured quotes. */
export function isBesideText(part: ContentPart): part is ComposerAttachmentPart | QuotePart {
  return isAttachment(part) || part.type === "quote"
}

export function clonePrompt(prompt: Prompt): Prompt {
  return prompt.map((part) =>
    part.type === "file" ? { ...part, selection: part.selection ? { ...part.selection } : undefined } : { ...part },
  )
}

export function promptLength(prompt: Prompt) {
  return prompt.reduce((length, part) => length + ("content" in part ? part.content.length : 0), 0)
}

export function appendPrompt(prompt: Prompt, following: Prompt): Prompt {
  const start = promptLength(prompt)
  const offset = start + 2

  return [
    ...clonePrompt(prompt),
    { type: "text", content: "\n\n", start, end: offset },
    ...clonePrompt(following).map((part) =>
      isBesideText(part) ? part : { ...part, start: part.start + offset, end: part.end + offset },
    ),
  ]
}
