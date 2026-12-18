import { expect, test } from "vitest"
import { mkdirSync, readFileSync, mkdtempSync, rmSync } from "node:fs"
import { build } from "../src/airframe/build.js"
import { digest, openView, scan, verify, type Manifest } from "../src/insurer/contract.js"
import { evaluate, replay, type Case, type Answer } from "../src/insurer/evaluate.js"
import { paired, compareSnapshots, readPair, writePair } from "../src/paired.js"

const files = build()
const read = (name: string) => JSON.parse(files[name + ".json"])
const registry = (name: string) => read("registry/" + name)
test("six threads meet the canonical release targets without source observations", () => {
  const counts = { driver:4, goal:6, constraint:8, capabilities:24, processes:72, actor:18, components:16,
    service:32, interface:34, data_entities:36, data_attributes:324, message_objects:26, host:10, store:12, gatewayqueue:6 }
  for (const [name,count] of Object.entries(counts)) expect(registry(name),name).toHaveLength(count)
  const threads = Object.values<{ capabilities: Record<string, string[]> }>(read("promises"))
  expect(threads).toHaveLength(6)
  for (const { capabilities } of threads) {
    expect(Object.keys(capabilities)).toHaveLength(4)
    for (const cap of Object.values(capabilities)) expect(cap.slice(3)).toHaveLength(3)
  }
  const m: Manifest = read("manifest")
  expect(["layered","application","data"].map(k => m.views.filter(v => v.kind === k).length)).toEqual([5,4,3])
  expect(openView(path => files[path], digest(files["manifest.json"])).view.focusId).toBe("a.case.02")
  expect(verify(files).transactions).toBeGreaterThan(100)
})

test("every handoff resolves through producer, consumer, process, data and runtime", () => {
  const index = read("index")
  for (const api of registry("interface")) {
    for (const key of ["producer","consumer","payload","host","store","process","data","actor","via"])
      expect(index[api[key]],api.id + " " + key).toBeDefined()
    for (const key of ["direction","trigger","mode","correlation","failureOwner","retry","runtime"]) expect(api[key]).toBeTruthy()
  }
  expect(registry("interface")).toContainEqual(expect.objectContaining({ id:"a.api.route",via:"a.gatewayqueue.dockreed" }))
  const writers = read("extraction").edges.filter((e: any) => e.relation === "writes_record" && e.source.startsWith("registry_service"))
  expect(new Set(writers.map((e: any) => e.target)).size).toBe(36)
  expect(writers).toHaveLength(36)
})

test("trace serial 02 through both revisions and each physical handoff", () => {
  const index = read("index"), { edges } = read("extraction")
  for (const path of [
    ["need.latch","drawing.six","route.six","line.kest","receipt.kest","fit.02.initial.1",
      "shipset.02","delivery.02","case.02","change.stop","drawing.seven","route.seven","task.02","ack.02"],
    ["route.seven","task.08","fit.08.rework.1","inspection.08.rework.1","cost.08.rework.1"],
  ]) for (const [i, key] of path.slice(1).entries()) {
    const pair = { source:index["a."+path[i]].nodeId, target:index["a."+key].nodeId }
    expect(edges).toContainEqual(expect.objectContaining(pair))
  }
})

test("reference replay uses shuffled evidence, with gold outside discovery", () => {
  const cases: Case[] = read("cases")
  expect(cases).toHaveLength(8)
  expect(JSON.stringify(cases)).not.toMatch(/"(decision|selected|explanation)":/)
  cases.forEach(c => { c.options.reverse(); c.label = "alternate" })
  const predictions = cases.map(replay)
  const raw = readFileSync("airframe/gold/answers.json","utf8")
  scan({ "answers.json": raw })
  const gold: (Answer & { explanation: string })[] = JSON.parse(raw)
  for (const g of gold) expect(Object.values(files).some(f => f.includes(g.explanation))).toBe(false)
  expect(evaluate(gold,predictions,cases)).toMatchObject({ correct:8, byArchitecture:{ airframe:8 },
    discovery:{ found:2,total:2 }, falseMerges:0, missedAttachments:0, extraAttachments:0, unsafeGuesses:0 })
})

test("one paired pin matches both clean trees, notices and committed snapshots", () => {
  mkdirSync(".tmp",{ recursive:true })
  const root = mkdtempSync(".tmp/pair-")
  try {
    const one = writePair(root + "/one"), two = writePair(root + "/two")
    expect(one).toBe(two)
    const first = readPair(root + "/one")
    compareSnapshots(first, readPair(root + "/two"))
    compareSnapshots(first, readPair("."))
    const release = JSON.parse(first["release-index.json"])
    expect(digest(first["release-index.json"])).toBe(one)
    expect(Object.keys(release.files).length).toBe(Object.keys(first).length - 1)
    for (const [path, meta] of Object.entries<any>(release.files)) expect(meta.digest).toBe(digest(first[path]))
    expect(release.files["insurer/release/manifest.json"].digest).toBe("0ee27ddf424afe03c966eed120afb00760f7432e28c1bafc35c668ef1583645a")
    expect(release.files["RELEASE.md"] && release.files["NOTICES.md"]).toBeDefined()
    expect(Object.keys(first).some(p => p.includes("gold/"))).toBe(false)
    expect(paired().scores).toMatchObject({ correct:21, byArchitecture:{ airframe:8, insurer:13 } })
  } finally { rmSync(root,{ recursive:true }) }
}, 30000)

test("a pinned pair rejects altered bytes, an unknown pin or a swapped scenario manifest", async () => {
  const { verifyPair } = await import("../src/paired.js")
  const files = readPair(".")
  const raw = files["release-index.json"]
  const pin = digest(raw)
  expect(() => verifyPair(files,"0".repeat(64))).toThrow(/pin/)
  expect(() => verifyPair({ ...files, "RELEASE.md":"edited" },pin)).toThrow(/mismatch/)
  const index = JSON.parse(raw)
  index.manifests.insurer = index.manifests.airframe
  const changed = JSON.stringify(index)
  expect(() => verifyPair({ ...files, "release-index.json":changed },digest(changed))).toThrow(/manifest/)
})

test("entry links the incident to both affected delivered aircraft", () => {
  const entry = read("views/retrofit-review")
  for (const key of ["case.02","change.stop","task.01","task.02"])
    expect(entry.document.entities["entity:a."+key]).toBeDefined()
})

test("each graph fact has a pinned source block and stable local key", () => {
  const lineage = read("lineage")
  const blocks = new Set(lineage.inputs.map((i:{path:string}) => i.path))
  for (const node of read("extraction").nodes) {
    const fact = lineage.facts[node.registry_record_id]
    expect(blocks.has(fact.seed)).toBe(true)
    expect(fact.ordinal).toBe(node.registry_record_id)
  }
  expect(lineage.coverage.branches).toBe(24)
  expect(lineage.coverage.spans).toBeGreaterThan(0)
})

test("revision matching follows evidence and installation matching checks the owner", () => {
  const cases:Case[] = read("cases")
  const part = cases.find(row => row.id === "A03")!
  part.evidence[part.observation] = { ...part.evidence[part.options[0]] }
  expect(replay(part).decision).toBe("same")
  const vault = cases.find(row => row.id === "A02")!
  Object.assign(vault.evidence[vault.observation],{ owner:"Tirrow Shoal" })
  expect(replay(vault).decision).toBe("distinct")
})
