import assert from "node:assert/strict"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { digest, scan, verify, type Files, type Manifest } from "./insurer/contract.js"
import { originality } from "./originality.js"
import type { Emit } from "./insurer/importer.js"
import type { Pin, projectViews } from "./insurer/views.js"

const json = (data: unknown) => JSON.stringify(data) + "\n"

export function loadInputs(root:string) {
  const read = (path:string) => readFileSync(join(root,path),"utf8")
  const approved: Record<string,string> = JSON.parse(read("inputs.json"))
  const names = readdirSync(join(root,"seeds")).sort()
  assert.deepEqual(names, Object.keys(approved).sort(), "untracked seed")
  const seeds: Files = {}
  for (const name of names) {
    seeds[name] = read("seeds/" + name)
    assert.equal(digest(seeds[name]), approved[name], "unreviewed seed " + name)
  }
  scan(seeds)
  const coverage = originality(seeds)
  const seedBytes = Object.values(seeds).reduce((s,f) => s + Buffer.byteLength(f), 0)
  return { seeds, seedBytes, seedDigest: digest(json(approved)), approved, coverage }
}

export function release({ seedDigest, seedBytes, approved }:ReturnType<typeof loadInputs>, pin:Pin,
                        views:ReturnType<typeof projectViews>, entryView:string, origin:string) {
  const files: Files = {}
  const manifest: Manifest = { format: "loomyard/1", digestEncoding: "sha256-hex", ...pin, seedDigest, seedBytes,
    entryView, files: {}, views: views.map(v => v.view) }
  const emit: Emit = (id, path, purpose, data) => {
    assert(!Object.hasOwn(files,path) && !Object.hasOwn(manifest.files,id), "duplicate asset " + id)
    const text = typeof data === "string" ? data : json(data)
    manifest.files[id] = { path, bytes: Buffer.byteLength(text), digest: digest(text), purpose }
    files[path] = text
  }
  function includeSources(details = {}) {
    const lineage = Object.entries(approved).map(([path, digest]) => ({
      path, digest, origin, author: "Engram examples contributors",
      rights: "CC0-1.0", review: "Pinned for fixture generation",
    }))
    emit("lineage", "lineage.json", "Synthetic inputs", { inputs: lineage, rule: pin.release, ...details })
    for (const { view, asset } of views) emit(view.file, "views/" + view.id + ".json", view.title, asset)
  }
  function finish() {
    files["manifest.json"] = json(manifest)
    verify(files)
    scan(files)
    return files
  }
  return { emit, includeSources, finish }
}

export function writeFiles(dir:string, files:Files) {
  for (const path of Object.keys(files).sort()) {
    const dest = join(dir, path)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, files[path])
  }
}
