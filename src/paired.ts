import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { build as aircraft } from "./airframe/build.js"
import { build as insurer } from "./insurer/build.js"
import { evaluate, replay, type Answer, type Case } from "./insurer/evaluate.js"
import { safe } from "./insurer/importer.js"
import { writeFiles } from "./release.js"
import { digest, limits, scan, verify, verifyAsset, type Files } from "./insurer/contract.js"

export function checkKeys(airframe:string[], insurer:string[]) {
  const seen = new Set<string>()
  for (const key of [...airframe,...insurer]) {
    const id = safe(key)
    assert(!seen.has(id),"ID collision " + key)
    seen.add(id)
  }
  assert(airframe.every(k => k.startsWith("a.")) && insurer.every(k => k.startsWith("b.")),"scenario namespace")
}

export function compareSnapshots(first:Files, second:Files) {
  for (const path of new Set([...Object.keys(first),...Object.keys(second)]))
    assert(Object.hasOwn(first,path) && Object.hasOwn(second,path) && digest(first[path]) === digest(second[path]),
      "changed output " + path)
}

export function checkBudget(seedBytes:number, releaseBytes:number) {
  assert(seedBytes <= limits.seedBytes,"combined seedBytes")
  assert(releaseBytes <= limits.releaseBytes,"combined releaseBytes")
}

const roots = ["airframe","insurer"] as const
const notices = ["RELEASE.md","NOTICES.md","insurer/CC0-1.0.txt"]
const indexName = "release-index.json"
const bytes = (files:Files) => Object.values(files).reduce((n,f) => n+Buffer.byteLength(f),0)
const read = (path:string) => readFileSync(path,"utf8")

export function paired() {
  const scenarios = { airframe:aircraft(), insurer:insurer() }
  const keys = (files:Files) => Object.keys(JSON.parse(files["index.json"]))
  checkKeys(keys(scenarios.airframe),keys(scenarios.insurer))
  const cases:Case[] = roots.flatMap(root => JSON.parse(scenarios[root]["cases.json"]))
  const predictions = cases.map(replay)
  const gold:Answer[] = []
  const files:Files = {}
  let seedBytes = 0
  const manifests:Record<string,string> = {}
  for (const root of roots) {
    const assets = scenarios[root]
    const path = root+"/gold/answers.json"
    const raw = read(path)
    scan({ [path]:raw })
    gold.push(...JSON.parse(raw))
    seedBytes += verify(assets).seedBytes + Buffer.byteLength(raw) + Buffer.byteLength(read(root+"/inputs.json"))
    const prefix = root+"/release/"
    manifests[root] = prefix+"manifest.json"
    for (const [name,content] of Object.entries(assets)) files[prefix+name] = content
  }
  assert.equal(new Set(gold.map(g => g.id)).size,21)
  const scores = evaluate(gold,predictions,cases)
  assert.deepEqual(scores.byArchitecture,{ airframe:8, insurer:13 })
  for (const path of notices) files[path] = read(path)
  const entries = Object.keys(files).sort().map(path => [path,{ bytes:Buffer.byteLength(files[path]), digest:digest(files[path]) }])
  const index = { format:"loomyard-pair/1", release:"1.0.0", digestEncoding:"sha256-hex", manifests,
    files:Object.fromEntries(entries) }
  files[indexName] = JSON.stringify(index,null,2)+"\n"
  scan({ [indexName]:files[indexName], "NOTICES.md":files["NOTICES.md"], "RELEASE.md":files["RELEASE.md"] })
  const releaseBytes = bytes(files)
  checkBudget(seedBytes,releaseBytes)
  return { files, scores, seedBytes, releaseBytes, pin:digest(files[indexName]) }
}

export function readPair(dir:string) {
  const paths = [...notices,indexName]
  for (const root of roots) {
    const path = join(dir,root,"release")
    for (const f of readdirSync(path,{ recursive:true, withFileTypes:true, encoding:"utf8" })) {
      if (f.isFile()) paths.push(root+"/release/"+join(f.parentPath,f.name).slice(path.length+1).replaceAll("\\","/"))
    }
  }
  return Object.fromEntries(paths.map(p => [p,read(join(dir,p))]))
}

export function writePair(dir:string) {
  const { files,pin } = paired()
  writeFiles(dir,files)
  const snapshot = readPair(dir)
  compareSnapshots(files,snapshot)
  verifyPair(snapshot,pin)
  return pin
}

export function verifyPair(files:Files, pin:string) {
  const raw = files[indexName]
  assert.equal(digest(raw),pin,"paired pin mismatch")
  const index = JSON.parse(raw)
  assert.equal(index.format,"loomyard-pair/1")
  assert.equal(index.release,"1.0.0")
  assert.equal(index.digestEncoding,"sha256-hex")
  assert.deepEqual(Object.keys(index.files).sort(),Object.keys(files).filter(p => p !== indexName).sort())
  for (const path of notices) assert(Object.hasOwn(index.files,path),"missing notice")
  const keys = roots.map(root => {
    const prefix = root+"/release/"
    assert.equal(index.manifests[root],prefix+"manifest.json","wrong manifest")
    const subset:Files = {}
    for (const [path,raw] of Object.entries(files)) if (path.startsWith(prefix)) subset[path.slice(prefix.length)] = raw
    verify(subset)
    assert.equal(JSON.parse(subset["manifest.json"]).modelId,root === "airframe" ? "veyrill-nine" : "velquill-book")
    return Object.keys(JSON.parse(subset["index.json"]))
  })
  checkKeys(keys[0],keys[1])
  for (const path of Object.keys(index.files)) {
    assert(notices.includes(path) || roots.some(root => path.startsWith(root+"/release/")),"unknown paired asset")
    verifyAsset(index.files[path],files[path])
  }
  checkBudget(0,bytes(files))
}
