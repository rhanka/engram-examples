import { validateBook } from "./validate-book.js"
import assert from "node:assert/strict"
import { loadInputs, release, writeFiles } from "../release.js"
import { generateBook } from "./book.js"
import { digest, type Files } from "./contract.js"
import { corePolicy, erdProfile, validateScene, type Scene, type SeedScene, type SubjectArea } from "./schema.js"
import { graph, type Systems } from "./graph.js"
import { importer } from "./importer.js"
import { projectViews } from "./views.js"
import { makeCases } from "./evaluate.js"
import { architecture } from "./architecture.js"

export function build(): Files {
  const inputs = loadInputs("insurer")
  const { seeds } = inputs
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
  const { emit, includeSources, finish } = release(inputs, pin, views, "transfer-review", "Original fictional insurer")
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
  includeSources()
  importer(model, scene, core, emit)
  return finish()
}

export function writeRelease(dir: string) {
  const files = build()
  writeFiles(dir,files)
  return digest(files["manifest.json"])
}
