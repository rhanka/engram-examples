import { validateBook } from "./validate-book.js"
import assert from "node:assert/strict"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { generateBook } from "./book.js"
import { digest, scan, verify, type Files, type Manifest } from "./contract.js"
import { corePolicy, erdProfile, validateScene, type Scene, type SeedScene, type SubjectArea } from "./schema.js"
import { graph, type Systems } from "./graph.js"
import { importer, type Emit } from "./importer.js"
import { projectViews } from "./views.js"
import { makeCases } from "./evaluate.js"
import { architecture } from "./architecture.js"

const json = (data: unknown) => JSON.stringify(data) + "\n"
const read = (path: string) => readFileSync(join("insurer", path), "utf8")

function loadInputs() {
  const approved: Record<string,string> = JSON.parse(read("inputs.json"))
  const names = readdirSync("insurer/seeds").sort()
  assert.deepEqual(names, Object.keys(approved).sort(), "untracked seed")
  const seeds: Files = {}
  for (const name of names) {
    seeds[name] = read("seeds/" + name)
    assert.equal(digest(seeds[name]), approved[name], "unreviewed seed " + name)
  }
  scan(seeds)
  const seedBytes = Object.values(seeds).reduce((s,f) => s + Buffer.byteLength(f), 0)
  return { seeds, seedBytes, seedDigest: digest(json(approved)), approved }
}

export function build(): Files {
  const { seeds, seedDigest, seedBytes, approved } = loadInputs()
  const schema = "insurer-logical-model.erd.json"
  const seed: SeedScene = JSON.parse(seeds[schema])
  const areas: Record<string, SubjectArea> = JSON.parse(seeds["subject-areas.json"])
  assert.equal(Object.keys(areas).length, seed.classes.length)
  const scene: Scene = {
    ...seed, classes: seed.classes.map(c => ({ ...c, subjectArea: areas[c.name] })),
  }
  validateScene(scene)
  const fields = scene.classes.flatMap(c => c.fields)
  assert.deepEqual([scene.classes.length, fields.length, scene.relations.length, fields.filter(f => f.fk && f.nullable).length,
    fields.filter(f => f.type.startsWith("enum(")).length], [40,408,82,25,67])
  const book = generateBook(JSON.parse(seeds["book.json"]))
  validateBook(book)
  const cases = makeCases(JSON.parse(seeds["cases.json"]), JSON.parse(seeds["evidence.json"]), book)
  const systems: Systems = JSON.parse(seeds["systems.json"])
  const promises = JSON.parse(seeds["promises.json"])
  const model = graph(scene, book, cases, promises, systems)
  const schemaText = JSON.stringify(scene, null, 2) + "\n"
  const pin = { modelId: scene.id, release: "1.0.0", schemaDigest: digest(schemaText) }
  const views = projectViews(model, scene, JSON.parse(seeds["views.json"]), pin)
  const files: Files = {}
  const manifest: Manifest = { format: "loomyard/1", digestEncoding: "sha256-hex", ...pin, seedDigest, seedBytes,
    entryView: "transfer-review", files: {}, views: views.map(v => v.view) }
  const emit: Emit = (id, path, purpose, data) => {
    assert(!Object.hasOwn(files,path) && !Object.hasOwn(manifest.files,id), "duplicate asset " + id)
    const text = typeof data === "string" ? data : json(data)
    manifest.files[id] = { path, bytes: Buffer.byteLength(text), digest: digest(text), purpose }
    files[path] = text
  }
  emit("schema", schema, "Full logical model", schemaText)
  const core = corePolicy(scene)
  emit("core", "core-policy.erd.json", "Core policy model", core)
  emit("areas", "subject-areas.json", "Subject area by class name", areas)
  emit("erd", "erd-profile.json", "ERD importer", erdProfile(scene, pin.schemaDigest, pin.release))
  emit("cases", "cases.json", "Unreviewed evidence snapshots", cases)
  const { claims, reserves, cessions, settlements, journal, billing, invoices, invoiceLines, receipt, ...transfer } = book
  emit("transfer", "transfer.json", "Frozen population and replacement outcomes", transfer)
  emit("claims", "claims.json", "Loss history", { claims, reserves, settlements, cessions })
  emit("billing", "billing.json", "Cash and journal", { invoices, invoiceLines, receipt, journal, ...billing })
  emit("promises", "promises.json", "Operating promises", promises)
  emit("systems", "systems.json", "Applications and handoffs", systems)
  emit("architecture", ".engram/architecture/architecture.mmd", "Application deployment", architecture(systems))
  const lineage = Object.entries(approved).map(([path, digest]) => ({
    path, digest, origin: "Original fictional insurer", author: "Engram examples contributors",
    rights: "CC0-1.0", review: "Pinned for fixture generation",
  }))
  emit("lineage", "lineage.json", "Synthetic inputs", { inputs: lineage, rule: pin.release })
  for (const { view, asset } of views) emit(view.file, "views/" + view.id + ".json", view.title, asset)
  importer(model, scene, core, emit)
  files["manifest.json"] = json(manifest)
  verify(files)
  scan(files)
  return files
}

export function writeRelease(dir: string) {
  const files = build()
  for (const path of Object.keys(files).sort()) {
    const dest = join(dir, path)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, files[path])
  }
  return digest(files["manifest.json"])
}
