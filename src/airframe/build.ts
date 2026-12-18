import assert from "node:assert/strict"
import { loadInputs, release, writeFiles } from "../release.js"
import { digest, type Files } from "../insurer/contract.js"
import { projectViews } from "../insurer/views.js"
import { architecture } from "../insurer/architecture.js"
import { snapshots } from "../insurer/evaluate.js"
import { importer } from "../insurer/importer.js"
import { erdProfile } from "../insurer/schema.js"
import { graph, type Landscape } from "./graph.js"
import { logicalModel, schema, type Records } from "./schema.js"
import { generateRun, validateRun, targets } from "./run.js"

export function build():Files {
  const inputs = loadInputs("airframe")
  const read = (name:string) => JSON.parse(inputs.seeds[name+".json"])
  const run = generateRun(read("programme"))
  validateRun(run)
  const records:Records = read("records")
  const systems:Landscape = read("systems")
  const threads = read("promises")
  const scene = logicalModel(records)
  const facts = read("evidence")
  for (const [i,key] of ["a.part.stopsix","a.obs.stopseven"].entries()) {
    const { offsetMicrons,revision,first,last } = run.routes[i]
    facts[key] = { origin:"stop schedule", revision, offsetMicrons, first, last }
  }
  const cases = snapshots(read("cases"),facts)
  const model = graph(scene,records,threads,systems,run,cases)
  const schemaText = JSON.stringify(scene,null,2)+"\n"
  const pin = { modelId:scene.id, release:"1.0.0", schemaDigest:digest(schemaText) }
  const views = projectViews(model,scene,read("views"),pin,"a.")
  const { emit, includeSources, finish } = release(inputs,pin,views,"retrofit-review","Original fictional aircraft programme")
  emit("schema",schema,"Full logical model",schemaText)
  emit("erd","erd-profile.json","ERD importer",erdProfile(scene,pin.schemaDigest,pin.release,"a.",schema))
  const { lines,stock,postings,deliveries,report,change,tasks,acknowledgements,...production } = run
  emit("production","production.json","Original and replacement fits",production)
  emit("purchasing","purchasing.json","Receipts, inventory and labour charges",{
    lines:lines.map(l => ({ ...l, invoice:"a.invoice."+l.batch })), stock, postings,
  })
  emit("support","support.json","Delivery, fleet survey and corrective work",{
    deliveries,report,change,tasks,acknowledgements,...targets(run),
  })
  emit("cases","cases.json","Unreviewed evidence snapshots",cases)
  emit("promises","promises.json","Operating threads",threads)
  emit("systems","systems.json","Applications and handoffs",systems)
  emit("architecture",".engram/architecture/architecture.mmd","Application deployment",architecture(systems,true))
  const source:Record<string,string> = {
    [schema]:"records.json", "production.json":"programme.json", "support.json":"programme.json",
    "purchasing.json":"programme.json", "cases.json":"evidence.json",
  }
  const factsById = Object.fromEntries(Object.values(model.nodes).map(node => {
    const file = node.evidence.split("#")[0]
    const seed = node.id === "a.obs.stopseven" ? "programme.json" : source[file] ?? file
    assert(Object.hasOwn(inputs.approved,seed),"untracked fact "+node.id)
    return [node.id,{ seed, ordinal:node.id }]
  }))
  includeSources({ facts:factsById, coverage:inputs.coverage })
  importer(model,scene,null,emit,"a.")
  const files = finish()
  for (const node of Object.values(model.nodes)) assert(files[node.evidence.split("#")[0]],node.evidence)
  return files
}

export function writeRelease(dir:string) {
  const files = build()
  writeFiles(dir,files)
  return digest(files["manifest.json"])
}
