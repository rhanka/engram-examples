import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
import { validateScene, type SeedScene } from "../src/insurer/schema.js"
import { checkMove, allocate, versionAt } from "../src/insurer/book.js"
import { verifyAsset, scan } from "../src/insurer/contract.js"

function scene(): SeedScene {
  return JSON.parse(readFileSync("insurer/seeds/insurer-logical-model.erd.json", "utf8"))
}

test("missing role", () => {
  const draft = scene()
  draft.relations[0].from.role = ""
  expect(() => validateScene(draft)).toThrow(/role/)
})

test("wrong transfer anchor", () => {
  const draft = scene()
  const source = draft.relations.find(r => r.name === "sourceVersion")!
  source.from.role = "targetVersionId"
  expect(() => validateScene(draft)).toThrow(/anchor/)
})

test("duplicate receipt", () => {
  const receipt = { id: "b.payment.split", amount: 12000 }
  const invoices = { first: 7000, second: 5000 }
  const replay = allocate([receipt, receipt], invoices)
  expect(replay.allocations.map(a => a.amount).sort()).toEqual([5000, 7000])
  expect(replay.unapplied).toBe(0)
  expect(() => allocate([receipt, { ...receipt, amount: 5 }], invoices)).toThrow(/receipt/)
})

test("missing consent", () => {
  expect(() => checkMove({ consentNeeded: true, approved: true }, null)).toThrow(/consent/)
})

test("cutover boundary", () => {
  const cut = "2044-07-01T00:00:00"
  const terms = [
    { id: "old", effectiveFrom: "2044-01-01T00:00:00", effectiveUntil: cut },
    { id: "new", effectiveFrom: cut, effectiveUntil: "2045-01-01T00:00:00" },
  ]
  expect(versionAt(terms, cut).id).toBe("new")
  expect(versionAt(terms, "2044-06-30T23:59:59").id).toBe("old")
  expect(() => versionAt(terms, terms[1].effectiveUntil)).toThrow(/version/)
})

test("bad static digest", () => {
  expect(() => verifyAsset({ bytes: 2, digest: "0".repeat(64) }, "{}")).toThrow(/digest/)
})

test("denied name", () => {
  const fabricated = ["frob", "mist"].join("")
  expect(() => scan({ "demo.json": "Frób - M I S T" }, [fabricated])).toThrow(/denied/)
  expect(() => scan({ [fabricated]: "{}" }, [fabricated])).toThrow(/denied/)
})

test("break a target, isolate a class, exceed field cap", () => {
  const broken = scene()
  broken.classes[0].fields.find(f => f.fk)!.fk!.field = "gone"
  expect(() => validateScene(broken)).toThrow()
  const isolated = scene()
  const person = isolated.classes.find(c => c.name === "Person")!
  person.fields[0].fk = null
  isolated.relations = isolated.relations.filter(r => r.from.class !== person.name)
  expect(() => validateScene(isolated)).toThrow(/orphan/)
  const wide = scene()
  const fields = wide.classes[0].fields
  while (fields.length < 18) fields.push({ ...fields[2], name: "extra" + fields.length })
  expect(() => validateScene(wide)).toThrow(/field/)
})

test("local list is read at scan time and never echoed", async () => {
  const { vi } = await import("vitest")
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs")
  const dir = mkdtempSync(".insurer-build-")
  const path = dir + "/terms"
  try {
    vi.stubEnv("EXAMPLES_DENY_LIST", path)
    const term = ["test", "flax", "winter"].join("")
    writeFileSync(path, "\n" + term + "\r\n")
    expect(() => scan({ "fixture.json": "TEST-fláx WINTER" })).toThrow(/^denied name in release or seed$/)
    expect(() => scan({ "fixture.json": "winter" })).not.toThrow()
  } finally {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true })
  }
})
