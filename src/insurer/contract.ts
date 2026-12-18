import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { gzipSync } from "node:zlib"
import type { Pin, View } from "./views.js"
export { scan } from "./distance.js"

export const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex")
export function verifyAsset(meta: { bytes: number, digest: string }, content: string) {
  assert.equal(Buffer.byteLength(content), meta.bytes, "byte length mismatch")
  assert.equal(digest(content), meta.digest, "digest mismatch")
}

export type Files = Record<string, string>
export type Manifest = Pin & {
  format: string, digestEncoding: "sha256-hex", seedDigest: string, entryView: string, views: View[], seedBytes: number,
  files: Record<string, { path: string, bytes: number, digest: string, purpose: string }>
}
export const limits = {
  seedBytes: 1024 ** 2, releaseBytes: 16 * 1024 ** 2, nodes: 2000, edges: 6000, transactions: 2500,
  entryBytes: 200 * 1024, sceneBytes: 128 * 1024 - 1,
}

export function checkLimits(metrics: typeof limits) {
  for (const key of Object.keys(limits) as (keyof typeof limits)[])
    assert(metrics[key] <= limits[key], key + " exceeds release limit")
}

function parseManifest(raw: string) {
  const m: Manifest = JSON.parse(raw)
  assert.equal(m.format, "loomyard/1")
  assert.equal(m.digestEncoding, "sha256-hex")
  assert.equal(m.release, "1.0.0")
  assert(m.views.some(v => v.id === m.entryView))
  assert.equal(new Set(m.views.map(v => v.id)).size, m.views.length)
  const paths = new Set(["manifest.json"])
  for (const asset of Object.values(m.files)) {
    assert(/^[\w.-]+(\/[\w.-]+)*$/.test(asset.path) && !asset.path.split("/").some(s => s === "." || s === ".."))
    assert(!paths.has(asset.path))
    paths.add(asset.path)
  }
  assert.equal(m.schemaDigest, m.files.schema.digest)
  for (const v of m.views) for (const id of [v.file, "index", ...v.requires])
    assert(Object.hasOwn(m.files, id), "unknown asset " + id)
  return m
}

export function openView(read: (path: string) => string, pin: string, id?: string) {
  const raw = read("manifest.json")
  assert.equal(digest(raw), pin, "invalid manifest pin")
  const m = parseManifest(raw)
  const view = m.views.find(v => v.id === (id ?? m.entryView))
  assert(view, "unknown view")
  const assets: Files = {}
  for (const key of new Set([view.file, "index", ...view.requires])) {
    const descriptor = m.files[key]
    assets[key] = read(descriptor.path)
    verifyAsset(descriptor, assets[key])
  }
  assert(Object.hasOwn(JSON.parse(assets.index), view.focusId))
  const entry = JSON.parse(assets[view.file])
  assert(entry.focusId === view.focusId && entry.view.viewId === "view:" + view.id)
  for (const field of ["modelId","release","schemaDigest"] as const) assert.equal(entry[field], m[field])
  return { view, assets }
}

export function verify(files: Files) {
  const raw = files["manifest.json"]
  const m = parseManifest(raw)
  const get = (id: string) => files[m.files[id].path]
  for (const asset of Object.values(m.files)) {
    assert(Object.hasOwn(files, asset.path))
    verifyAsset(asset, files[asset.path])
  }
  assert.equal(Object.keys(m.files).length + 1, Object.keys(files).length, "untracked asset")
  const index = JSON.parse(get("index"))
  let entryBytes = 0
  const sizes = new Map<string,number>()
  for (const v of m.views) {
    const asset = JSON.parse(get(v.file))
    assert.equal(asset.view.viewId, "view:" + v.id)
    assert.equal(asset.focusId, v.focusId)
    assert(Object.hasOwn(index, v.focusId))
    for (const field of ["modelId","release","schemaDigest"] as const) assert.equal(asset[field], m[field])
    const keys = Object.keys(asset.document.entities)
    const relations = Object.values<{ endpoints: { target: string }[] }>(asset.document.relations)
    assert(keys.includes("entity:" + v.focusId) && keys.length <= 16 && relations.length <= 24)
    for (const key of keys) assert(Object.hasOwn(index, key.slice(7)))
    for (const edge of relations) for (const end of edge.endpoints) assert(keys.includes(end.target))
    let bytes = gzipSync(raw).length
    for (const id of new Set(["index", v.file, ...v.requires])) {
      if (!sizes.has(id)) sizes.set(id, gzipSync(get(id)).length)
      bytes += sizes.get(id)!
    }
    entryBytes = Math.max(entryBytes, bytes)
  }
  const { nodes, edges } = JSON.parse(get("extraction"))
  const tables = m.modelId === "veyrill-nine" ? ["production","support","purchasing"] : ["transfer", "claims", "billing"]
  const transactions = tables.reduce((sum, id) => {
    const rows = Object.entries(JSON.parse(get(id)))
    return sum + rows.reduce((count, [name, value]) => {
      if (Array.isArray(value)) return count + value.length
      if (["products", "invoices", "open"].includes(name)) return count + Object.keys(value as object).length
      return count + 1
    }, 0)
  }, 0)
  const metrics = { seedBytes: m.seedBytes, releaseBytes: Object.values(files).reduce((s,f) => s + Buffer.byteLength(f), 0),
    sceneBytes: m.files.schema.bytes, nodes: nodes.length, edges: edges.length, transactions, entryBytes }
  checkLimits(metrics)
  return metrics
}

// Call after manifest verification. The release consumer supplies its pinned
// source revision, so a rebuild never depends on the local checkout's HEAD.
export function projectionEnvelope(files: Files, viewId: string, revision: string) {
  const manifest = parseManifest(files["manifest.json"])
  const view = manifest.views.find(v => v.id === viewId)
  assert(view && revision.trim())
  const descriptor = manifest.files[view.file]
  const raw = files[descriptor.path]
  verifyAsset(descriptor, raw)
  const asset = JSON.parse(raw)
  return {
    semanticSubgraph: asset.document, viewDocument: asset.view,
    metadata: { label: view.title, kind: view.kind },
    pin: { sourcePin: { commitOid: revision, sourceGraphDigestSha256: manifest.files.extraction.digest } },
    projectionDigestSha256: descriptor.digest,
  }
}
