import { expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { scan } from "../src/insurer/contract.js"
import { fingerprints, checkOriginality } from "../src/originality.js"

const promises = JSON.parse(readFileSync("airframe/seeds/promises.json","utf8"))
test("block a copied process branch after renaming the parent and changing local keys", () => {
  const copy = structuredClone(promises)
  copy.baseline.capabilities.renamed = structuredClone(copy.baseline.capabilities.needs)
  const renamed = copy.baseline.capabilities.renamed
  renamed[0] = "Intake"
  for (const step of renamed.slice(3)) step[0] = "alternate"+step[0]
  expect(() => checkOriginality(copy,[])).toThrow(/sibling/)
})

test("exclude a folded eight-word span and a near-duplicate sibling list", () => {
  const sample = "Fit the witness plate before starting the latch trial"
  const sets = fingerprints([sample])
  expect(sets).toHaveLength(2)
  expect(() => checkOriginality(promises,sets,["FIT the wítness-plate before starting the latch once"])).toThrow(/span/)
  const partial = structuredClone(promises)
  partial.baseline.capabilities.renamed = structuredClone(partial.baseline.capabilities.needs)
  partial.baseline.capabilities.renamed[4][1] = "Choose another fastener"
  expect(() => checkOriginality(partial,[])).toThrow(/sibling/)
})

test("aircraft assets block disguised contacts and embedded links", () => {
  expect(() => scan({ "seed.json":"www.example.invalid" })).toThrow(/contact/)
  expect(() => scan({ "seed.json":"+1 (212) 555-0182" })).toThrow(/contact/)
})

test("shared stores with separate record writers require explicit write arrows", () => {
  const text = readFileSync("airframe/release/.engram/architecture/architecture.mmd","utf8")
  expect(text.includes("%% @dl edge write-yarnspire accesses")).toBe(true)
})
