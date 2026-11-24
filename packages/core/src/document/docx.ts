/**
 * DOCX authoring without a model in the loop. The package is ordinary OOXML built from the same
 * section model the tool validates, so generated documents open as real Word documents rather than
 * text files with a DOCX extension.
 */
export * as Docx from "./docx.js"

import { ElementType, parseDocument } from "htmlparser2"
import type { DocxInspection, Inspection, ListItem, Paragraph, Run, Spec, Table } from "./report.js"
import * as Zip from "./zip.js"

type XmlDocument = ReturnType<typeof parseDocument>
type XmlNode = XmlDocument["children"][number]
type XmlTag = {
  readonly name: string
  readonly attribs: Readonly<Record<string, string>>
  readonly children: ReadonlyArray<XmlNode>
}

const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8")
const LINK = /^(https?:|mailto:)/i
const MAX_IMAGE_REFERENCES = 100

export function build(spec: Spec): Uint8Array {
  const links = new Map<string, string>()
  const body: string[] = []
  body.push(paragraphElement([{ text: spec.title }], "Title", "left"))
  if (spec.subtitle) body.push(paragraphElement([{ text: spec.subtitle }], "Subtitle", "left"))

  for (const section of spec.sections) {
    if (section.pageBreakBefore) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
    if (section.heading)
      body.push(paragraphElement([{ text: section.heading }], `Heading${section.headingLevel ?? 1}`, "left"))
    if (section.note) body.push(paragraphElement([{ text: section.note }], "Normal", "left"))
    for (const item of section.paragraphs ?? []) body.push(paragraphXml(item, links))
    for (const item of section.bullets ?? []) body.push(listParagraph(item, 1))
    for (const item of section.numbered ?? []) body.push(listParagraph(item, 2))
    if (section.table) body.push(tableXml(section.table))
  }

  const createdAt = spec.created ?? new Date().toISOString()
  const entries: Zip.Entry[] = [
    { name: "[Content_Types].xml", data: bytes(contentTypes()) },
    { name: "_rels/.rels", data: bytes(packageRelationships()) },
    { name: "docProps/core.xml", data: bytes(coreProperties(spec, createdAt)) },
    { name: "docProps/app.xml", data: bytes(appProperties()) },
    { name: "word/document.xml", data: bytes(documentXml(body, spec)) },
    { name: "word/styles.xml", data: bytes(styles()) },
    { name: "word/numbering.xml", data: bytes(numbering()) },
    { name: "word/settings.xml", data: bytes(settings()) },
    { name: "word/header1.xml", data: bytes(headerXml(spec.header ?? "")) },
    { name: "word/footer1.xml", data: bytes(footerXml(spec.footer ?? "", spec.pageNumbers ?? true)) },
    { name: "word/_rels/document.xml.rels", data: bytes(documentRelationships(links)) },
  ]
  return Zip.write(entries)
}

function bytes(value: string) {
  return encoder.encode(value)
}

function documentXml(body: ReadonlyArray<string>, spec: Spec) {
  const margins = spec.margins ?? {}
  const top = Math.round((margins.top ?? 1) * 1440)
  const right = Math.round((margins.right ?? 1) * 1440)
  const bottom = Math.round((margins.bottom ?? 1) * 1440)
  const left = Math.round((margins.left ?? 1) * 1440)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>${body.join("")}<w:sectPr><w:headerReference w:type="default" r:id="rId4"/><w:footerReference w:type="default" r:id="rId5"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="708" w:footer="708" w:gutter="0"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr></w:body></w:document>`
}

function paragraphXml(value: Paragraph, links: Map<string, string>) {
  if (typeof value === "string") return paragraphElement([{ text: value }], "Normal", "left", links)
  return paragraphElement(value.runs, "Normal", value.align ?? "left", links)
}

function paragraphElement(runs: ReadonlyArray<Run>, style: string, align: string, links?: Map<string, string>) {
  const properties = [`<w:pStyle w:val="${style}"/>`]
  if (align !== "left") properties.push(`<w:jc w:val="${align}"/>`)
  const content = runs.map((run) => runXml(run, links)).join("")
  return `<w:p><w:pPr>${properties.join("")}</w:pPr>${content}</w:p>`
}

function runXml(run: Run, links?: Map<string, string>) {
  const properties: string[] = []
  if (run.href) properties.push('<w:rStyle w:val="Hyperlink"/>')
  if (run.bold) properties.push("<w:b/>")
  if (run.italic) properties.push("<w:i/>")
  if (run.underline) properties.push('<w:u w:val="single"/>')
  const text = `<w:r>${properties.length > 0 ? `<w:rPr>${properties.join("")}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`
  if (!run.href) return text
  if (!LINK.test(run.href)) throw new Error(`Unsupported document link: ${run.href}`)
  if (links === undefined) throw new Error("A link needs the document relationship map")
  let id = links.get(run.href)
  if (id === undefined) {
    id = `rId${links.size + 6}`
    links.set(run.href, id)
  }
  return `<w:hyperlink r:id="${id}" w:history="1">${text}</w:hyperlink>`
}

function listParagraph(text: string, numId: number) {
  return `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
}

function tableXml(table: Table) {
  const columns = table.columns.length
  const width = Math.max(1, Math.floor(9360 / columns))
  const grid = table.columns.map(() => `<w:gridCol w:w="${width}"/>`).join("")
  const rows = [
    `<w:tr>${table.columns
      .map(
        (cell) =>
          `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/></w:tcPr>${paragraphElement([{ text: cell, bold: true }], "Normal", "left")}</w:tc>`,
      )
      .join("")}</w:tr>`,
    ...table.rows.map((row) => {
      const cells = Array.from({ length: columns }, (_, index) => row[index] ?? "")
      return `<w:tr>${cells
        .map(
          (cell) =>
            `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraphElement([{ text: cell }], "Normal", "left")}</w:tc>`,
        )
        .join("")}</w:tr>`
    }),
  ].join("")
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
}

function headerXml(text: string) {
  const body = text ? paragraphElement([{ text }], "Header", "right") : '<w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr></w:p>'
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${body}</w:hdr>`
}

function footerXml(text: string, pageNumbers: boolean) {
  const runs: string[] = []
  if (text) runs.push(`<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`)
  if (pageNumbers) {
    if (text) runs.push('<w:r><w:t xml:space="preserve">  ·  Page </w:t></w:r>')
    else runs.push('<w:r><w:t xml:space="preserve">Page </w:t></w:r>')
    runs.push('<w:r><w:fldChar w:fldCharType="begin"/></w:r>')
    runs.push('<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>')
    runs.push('<w:r><w:fldChar w:fldCharType="end"/></w:r>')
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="center"/></w:pPr>${runs.join("")}</w:p></w:ftr>`
}

function contentTypes() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`
}

function packageRelationships() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`
}

function documentRelationships(links: Map<string, string>) {
  const base = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>',
    '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
    '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
  ]
  const external = [...links].map(
    ([href, id]) =>
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(href)}" TargetMode="External"/>`,
  )
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[...base, ...external].join("")}</Relationships>`
}

function coreProperties(spec: Spec, created: string) {
  const keyword = spec.keywords?.length ? `<cp:keywords>${escapeXml(spec.keywords.join(", "))}</cp:keywords>` : ""
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(spec.title)}</dc:title><dc:creator>${escapeXml(spec.author ?? "OpenBots")}</dc:creator><cp:lastModifiedBy>OpenBots</cp:lastModifiedBy>${spec.subject ? `<dc:subject>${escapeXml(spec.subject)}</dc:subject>` : ""}${keyword}<dcterms:created xsi:type="dcterms:W3CDTF">${escapeXml(created)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${escapeXml(created)}</dcterms:modified></cp:coreProperties>`
}

function appProperties() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>OpenBots</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><Company></Company><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>1.0</AppVersion></Properties>`
}

function styles() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Subtitle"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="360"/></w:pPr><w:rPr><w:color w:val="595959"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5597"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5597"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:i/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="80"/><w:ind w:left="720" w:hanging="360"/></w:pPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="666666"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:color w:val="666666"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/><w:left w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/><w:right w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`
}

function numbering() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`
}

function settings() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:zoom w:percent="100"/><w:updateFields w:val="true"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/** Reads the generated package back into structure the tool can verify and the agent can inspect. */
export function inspect(bytes: Uint8Array): Inspection {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("This file is not a DOCX package")
  const documentPart = Zip.readEntry(bytes, "word/document.xml")
  if (!documentPart) throw new Error("This DOCX package has no document.xml")
  const root = parseDocument(decoder.decode(documentPart), { xmlMode: true })
  const body = findTag(root.children, "w:body")
  if (!body) throw new Error("This DOCX package has no document body")
  const relationships = relations(Zip.readEntry(bytes, "word/_rels/document.xml.rels"))
  const headings: DocxInspection["headings"][number][] = []
  const paragraphs: string[] = []
  const lists: ListItem[] = []
  const tables: DocxInspection["tables"][number][] = []
  const hyperlinks: DocxInspection["hyperlinks"][number][] = []
  let title: string | undefined
  let subtitle: string | undefined
  const ordered = numberingKinds(Zip.readEntry(bytes, "word/numbering.xml"))

  for (const child of body.children) {
    if (!isTag(child)) continue
    if (child.name === "w:p") {
      const text = textOfTag(child)
      if (!text) continue
      const style = attribute(findTag(child.children, "w:pStyle"), "w:val")
      const heading = style?.match(/^Heading([1-9])$/i)
      if (heading) headings.push({ level: Number(heading[1]), text })
      else if (style === "Title" && title === undefined) title = text
      else if (style === "Subtitle" && subtitle === undefined) subtitle = text
      else {
        const list = listItem(child, ordered)
        if (list) lists.push(list)
        else paragraphs.push(text)
      }
      for (const link of findTags(child.children, "w:hyperlink")) {
        const href = relationships.get(attribute(link, "r:id") ?? "")
        if (href) hyperlinks.push({ text: textOfTag(link), href })
      }
      continue
    }
    if (child.name === "w:tbl") {
      const rows = findTags(child.children, "w:tr").map((row) =>
        findTags(row.children, "w:tc").map((cell) => textOfTag(cell)),
      )
      tables.push({ columns: rows[0]?.length ?? 0, rows })
    }
  }

  const metadata = coreMetadata(Zip.readEntry(bytes, "docProps/core.xml"))
  const headers = partText(Zip.readEntry(bytes, "word/header1.xml"))
  const footers = partText(Zip.readEntry(bytes, "word/footer1.xml"))
  const images = findTags(body.children, "a:blip")
    .map((blip) => relationships.get(attribute(blip, "r:embed") ?? ""))
    .filter((value): value is string => value !== undefined)
    .slice(0, MAX_IMAGE_REFERENCES)
  const xml = decoder.decode(documentPart)
  const unsupported: string[] = []
  if (/<w:(ins|del)\b/.test(xml)) unsupported.push("tracked changes")
  if (/<w:commentReference\b/.test(xml)) unsupported.push("comments")
  if (/<w:object\b/.test(xml)) unsupported.push("embedded objects")

  return {
    format: "docx",
    title: title ?? metadata.title,
    metadata,
    headings,
    paragraphs: subtitle ? [subtitle, ...paragraphs] : paragraphs,
    lists,
    tables,
    hyperlinks,
    headers,
    footers,
    images,
    warnings: [],
    unsupported,
  }
}

function listItem(paragraph: XmlTag, ordered: ReadonlyMap<string, boolean>): ListItem | undefined {
  const numbering = findTag(paragraph.children, "w:numPr")
  if (!numbering) return undefined
  const numId = attribute(findTag(numbering.children, "w:numId"), "w:val")
  const text = textOfTag(paragraph)
  if (!text) return undefined
  return { text, ordered: ordered.get(numId ?? "") ?? false }
}

function numberingKinds(part: Uint8Array | undefined): Map<string, boolean> {
  const result = new Map<string, boolean>()
  if (!part) return result
  const root = parseDocument(decoder.decode(part), { xmlMode: true })
  const formats = new Map<string, boolean>()
  for (const abstract of findTags(root.children, "w:abstractNum")) {
    const id = attribute(abstract, "w:abstractNumId")
    const level = findTag(abstract.children, "w:lvl")
    const format = attribute(findTag(level?.children ?? [], "w:numFmt"), "w:val")
    if (id) formats.set(id, format === "decimal")
  }
  for (const num of findTags(root.children, "w:num")) {
    const id = attribute(num, "w:numId")
    const abstract = attribute(findTag(num.children, "w:abstractNumId"), "w:val")
    if (id && abstract) result.set(id, formats.get(abstract) ?? false)
  }
  return result
}

function coreMetadata(part: Uint8Array | undefined): DocxInspection["metadata"] {
  if (!part) return {}
  const root = parseDocument(decoder.decode(part), { xmlMode: true })
  const title = textContent(findTag(root.children, "dc:title"))
  const author = textContent(findTag(root.children, "dc:creator"))
  const subject = textContent(findTag(root.children, "dc:subject"))
  const keywords = textContent(findTag(root.children, "cp:keywords"))
  return {
    title: title || undefined,
    author: author || undefined,
    subject: subject || undefined,
    keywords: keywords ? keywords.split(",").map((value) => value.trim()) : undefined,
  }
}

function partText(part: Uint8Array | undefined) {
  if (!part) return []
  const root = parseDocument(decoder.decode(part), { xmlMode: true })
  return findTags(root.children, "w:p")
    .map((paragraph) => textOfTag(paragraph))
    .filter(Boolean)
}

function relations(part: Uint8Array | undefined) {
  const result = new Map<string, string>()
  if (!part) return result
  const root = parseDocument(decoder.decode(part), { xmlMode: true })
  for (const relation of findTags(root.children, "Relationship")) {
    const id = attribute(relation, "Id")
    const target = attribute(relation, "Target")
    if (id && target) result.set(id, target)
  }
  return result
}

function isTag(node: XmlNode): node is XmlNode & XmlTag {
  return node.type === ElementType.Tag
}

function findTag(nodes: ReadonlyArray<XmlNode>, name: string): XmlTag | undefined {
  for (const node of nodes) {
    if (!isTag(node)) continue
    if (node.name === name) return node
    const nested = findTag(node.children, name)
    if (nested) return nested
  }
  return undefined
}

function findTags(nodes: ReadonlyArray<XmlNode>, name: string): XmlTag[] {
  const result: XmlTag[] = []
  for (const node of nodes) {
    if (!isTag(node)) continue
    if (node.name === name) result.push(node)
    result.push(...findTags(node.children, name))
  }
  return result
}

function attribute(tag: XmlTag | undefined, name: string): string | undefined {
  return tag?.attribs[name]
}

function textOf(node: XmlNode): string {
  if (node.type === ElementType.Text) return node.data
  if (!isTag(node)) return ""
  return textOfTag(node)
}

function textOfTag(node: XmlTag): string {
  if (node.name === "w:instrText" || node.name === "w:fldChar") return ""
  if (node.name === "w:tab") return "\t"
  if (node.name === "w:br" || node.name === "w:cr") return "\n"
  return node.children.map((child) => textOf(child)).join("")
}

function textContent(tag: XmlTag | undefined): string {
  return tag ? textOfTag(tag).trim() : ""
}
