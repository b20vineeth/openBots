import type { ContentPart, ImageAttachmentPart, PathAttachmentPart, Prompt, QuotePart } from "./state"

/** File and image parts that carry attachment identity. */
export function isAttachment(part: ContentPart): part is ImageAttachmentPart | PathAttachmentPart {
  return part.type === "image" || part.type === "path"
}

/** Parts that sit beside the text rather than inside it, including structured quotes. */
export function isBesideText(part: ContentPart): part is ImageAttachmentPart | PathAttachmentPart | QuotePart {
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
