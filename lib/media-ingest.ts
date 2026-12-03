/**
 * lib/media-ingest.ts — Turn a dropped or chosen File into Photo / Document
 * attributes. Bytes go to the attachments store; the item keeps `idb:` refs.
 * Best effort: a failed preview never blocks the add.
 */
import { putAttachment } from "@/lib/attachments"
import { DOCUMENT_ATTR, DOCUMENT_TYPE_ID } from "@/lib/document-types"
import { extractText } from "@/lib/file-extract"
import { listAllowedTypeIds } from "@/lib/list-item-types"
import { PHOTO_ATTR, PHOTO_TYPE_ID } from "@/lib/photo-types"
import type { AttributeValue, FileValue, ItemTypeDefinition } from "@/lib/types"

type Attrs = Record<string, AttributeValue>

const EXCERPT_CHARS = 700

function fileValue(uri: string, f: File): FileValue {
  return { id: crypto.randomUUID(), name: f.name, mime: f.type, uri, size: f.size }
}

export function titleFromFileName(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || name
}

export async function photoAttrsFromFile(file: File): Promise<Attrs> {
  const uri = await putAttachment(`img_${crypto.randomUUID()}`, file, { name: file.name, mime: file.type })
  const attrs: Attrs = { [PHOTO_ATTR.image]: uri, [PHOTO_ATTR.takenAt]: new Date(file.lastModified).toISOString() }
  try {
    const bmp = await createImageBitmap(file)
    attrs[PHOTO_ATTR.width] = bmp.width
    attrs[PHOTO_ATTR.height] = bmp.height
    bmp.close()
  } catch {}
  return attrs
}

async function pdfPreview(file: File): Promise<{ cover?: Blob; text: string; pages: number } | null> {
  try {
    const pdfjs = await import("pdfjs-dist")
    pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 360 / base.width })
    const canvas = document.createElement("canvas")
    canvas.width = viewport.width
    canvas.height = viewport.height
    const ctx = canvas.getContext("2d")
    let cover: Blob | undefined
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport } as never).promise
      cover = await new Promise<Blob | undefined>((r) => canvas.toBlob((b) => r(b ?? undefined), "image/jpeg", 0.8))
    }
    const content = await page.getTextContent()
    const text = content.items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ").trim()
    return { cover, text, pages: doc.numPages }
  } catch {
    return null
  }
}

export async function documentAttrsFromFile(file: File): Promise<Attrs> {
  const uri = await putAttachment(`doc_${crypto.randomUUID()}`, file, { name: file.name, mime: file.type })
  const attrs: Attrs = { [DOCUMENT_ATTR.file]: fileValue(uri, file) }
  let excerpt = ""
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const pv = await pdfPreview(file)
    if (pv) {
      excerpt = pv.text
      attrs[DOCUMENT_ATTR.pages] = pv.pages
      if (pv.cover) {
        attrs[DOCUMENT_ATTR.cover] = await putAttachment(`img_${crypto.randomUUID()}`, pv.cover, {
          name: `${file.name}.jpg`,
          mime: "image/jpeg",
        })
      }
    }
  } else {
    excerpt = (await extractText(file)).replace(/^#+\s*/gm, "").replace(/\s+/g, " ")
  }
  if (excerpt) attrs[DOCUMENT_ATTR.excerpt] = excerpt.slice(0, EXCERPT_CHARS)
  return attrs
}

type ListTypes = { itemTypeId?: string; itemTypeIds?: string[] }

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|heic|heif|avif|bmp|tiff?)$/i.test(file.name)
}

/** First image (for pictures) or file attribute on a type: where a dropped file lands. */
function fileSlot(type: ItemTypeDefinition | undefined, image: boolean): { id: string; kind: "image" | "file" } | null {
  const attrs = type?.attributes ?? []
  const img = image ? attrs.find((a) => a.type === "image") : undefined
  if (img) return { id: img.id, kind: "image" }
  const file = attrs.find((a) => a.type === "file")
  return file ? { id: file.id, kind: "file" } : null
}

/**
 * Whether files dropped on this list become items: it allows Photo or Document,
 * or its default type has an image or file attribute.
 */
export function listTakesFiles(list: ListTypes | null | undefined, types: ItemTypeDefinition[]): boolean {
  if (!list) return false
  const allowed = listAllowedTypeIds(list).map(String)
  if (allowed.includes(PHOTO_TYPE_ID) || allowed.includes(DOCUMENT_TYPE_ID)) return true
  const def = types.find((t) => t.id === list.itemTypeId)
  return !!fileSlot(def, true)
}

/**
 * Item type and attributes for one dropped file. Pictures go to Photo when the
 * list takes photos; other files to Document; else into the default type's own
 * image or file attribute. `typeId` is set only when it differs from the list's
 * default. Null when the list cannot hold this file.
 */
export async function attrsForDroppedFile(
  file: File,
  list: ListTypes,
  types: ItemTypeDefinition[],
): Promise<{ typeId?: string; attrs: Attrs } | null> {
  const allowed = listAllowedTypeIds(list).map(String)
  const image = isImageFile(file)
  const pick = (id: string) => (id === list.itemTypeId ? undefined : id)
  if (image && allowed.includes(PHOTO_TYPE_ID)) {
    return { typeId: pick(PHOTO_TYPE_ID), attrs: await photoAttrsFromFile(file) }
  }
  if (allowed.includes(DOCUMENT_TYPE_ID)) {
    return { typeId: pick(DOCUMENT_TYPE_ID), attrs: await documentAttrsFromFile(file) }
  }
  const slot = fileSlot(types.find((t) => t.id === list.itemTypeId), image)
  if (!slot) return null
  const uri = await putAttachment(`${slot.kind === "image" ? "img" : "file"}_${crypto.randomUUID()}`, file, {
    name: file.name,
    mime: file.type,
  })
  return { attrs: { [slot.id]: slot.kind === "image" ? uri : fileValue(uri, file) } }
}
