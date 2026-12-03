/**
 * lib/google-drive-proto.js — Read a title and dates out of a DriveFS item proto
 *
 * Drive for desktop keeps Google Docs and Sheets as tiny shortcut files.
 * The creation time lives in the local metadata database, in the item proto:
 * field 3 is the title, field 10 is created (ms), field 11 is modified (ms).
 * CommonJS so Electron and the local API can require it.
 */

/** @param {Uint8Array | Buffer} buf @param {number} i */
function readVarint(buf, i) {
  let v = 0
  let shift = 0
  while (i < buf.length && shift <= 49) {
    const b = buf[i++]
    v += (b & 0x7f) * 2 ** shift
    if (b < 128) return [v, i]
    shift += 7
  }
  return [v, i]
}

/**
 * @param {Uint8Array | Buffer | null | undefined} buf
 * @returns {{ title: string, createdMs: number, modifiedMs: number }}
 */
function parseDriveProto(buf) {
  const out = { title: "", createdMs: 0, modifiedMs: 0 }
  if (!buf || !buf.length) return out
  let i = 0
  while (i < buf.length) {
    const keyAt = i
    const [key, next] = readVarint(buf, i)
    if (next === keyAt) break
    i = next
    const field = key >> 3
    const wire = key & 7
    if (field === 0 || field > 200) break
    if (wire === 0) {
      const [v, n2] = readVarint(buf, i)
      if (n2 === i) break
      i = n2
      const ms = v > 0 && v < 1e11 ? v * 1000 : v
      if (field === 10 && ms > 1e11) out.createdMs = ms
      if (field === 11 && ms > 1e11) out.modifiedMs = ms
      continue
    }
    if (wire === 1) {
      i += 8
      continue
    }
    if (wire === 5) {
      i += 4
      continue
    }
    if (wire !== 2) break
    const [len, n2] = readVarint(buf, i)
    if (n2 === i || len < 0 || n2 + len > buf.length) break
    i = n2
    const chunk = buf.subarray(i, i + len)
    i += len
    if (field === 3 && !out.title) {
      const text = Buffer.from(chunk).toString("utf8").trim()
      if (text && !text.startsWith("application/")) out.title = text
    }
  }
  return out
}

/**
 * Folder labels from the item up to My Drive, joined with "/".
 * @param {number} stableId
 * @param {Map<number, number>} parentOf
 * @param {Map<number, string>} titleOf
 */
function driveFolderPath(stableId, parentOf, titleOf) {
  const parts = []
  const seen = new Set()
  let id = parentOf.get(stableId)
  while (id && !seen.has(id)) {
    seen.add(id)
    const name = (titleOf.get(id) || "").trim()
    if (name && name !== "My Drive") parts.push(name)
    id = parentOf.get(id)
  }
  return parts.reverse().join("/")
}

module.exports = { parseDriveProto, driveFolderPath }
