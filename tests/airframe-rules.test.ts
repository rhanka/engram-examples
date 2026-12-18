import { expect, test } from "vitest"
import { generateRun, recordFit, validateRun, targets } from "../src/airframe/run.js"
import { checkKeys, compareSnapshots, checkBudget } from "../src/paired.js"
import { limits } from "../src/insurer/contract.js"

test("stale cached route goes to quality without inspection or posting", () => {
  const run = generateRun()
  const event = { ...run.fits[8], route: "a.route.six" }
  const before = structuredClone(run)
  expect(recordFit(run, event)).toBe("quality lead")
  expect(run).toEqual(before)
  run.fits[8] = event
  expect(() => validateRun(run)).toThrow(/route/)
})

test("duplicate attempt and changed reading never double charge", () => {
  const run = generateRun()
  const event = run.fits[1]
  const before = structuredClone(run)
  expect(recordFit(run, { ...event })).toBe("replay")
  expect(recordFit(run, { ...event, microns: 900 })).toBe("quality lead")
  expect(run).toEqual(before)
  run.postings.push(run.postings[1])
  expect(() => validateRun(run)).toThrow(/posting/)
  run.postings.pop()
  run.fits.push(event)
  expect(() => validateRun(run)).toThrow(/attempt/)
})

test("unpaid disputed line cannot be released or charged", () => {
  const run = generateRun()
  const line = run.lines.find(l => l.disputed)!
  expect(line.paid).toBe(0)
  line.released = true
  expect(() => validateRun(run)).toThrow(/disput/)
  line.released = false
  line.paid = 1
  expect(() => validateRun(run)).toThrow(/disput/)
})

test("omitted delivered serial fails even when the other task is duplicated", () => {
  const run = generateRun()
  run.tasks[1] = run.tasks[0]
  expect(() => validateRun(run)).toThrow(/target/)
  run.deliveries.pop()
  expect(() => validateRun(run)).toThrow(/deliver/)
})

test("quality hold prevents custody and a missing acknowledgement blocks closure", () => {
  const run = generateRun()
  run.inspections[1].hold = true
  expect(() => validateRun(run)).toThrow(/hold/)
  run.inspections[1].hold = false
  run.acknowledgements.pop()
  expect(() => validateRun(run)).toThrow(/acknowledgement/)
})

test("retrofit scope follows historical installations despite later maintenance", () => {
  const run = generateRun()
  validateRun(run)
  expect(run.shipsets).toHaveLength(24)
  expect(targets(run)).toEqual({ delivered: ["01","02"], onsite: ["03","04","05","06","07","08"] })
  expect(run.fits.filter(f => f.batch === "Kest-4")).toHaveLength(8)
  expect(run.inspections).toHaveLength(run.fits.length)
  expect(run.postings).toHaveLength(run.fits.length)
  expect(run.stock.find(s => s.batch === "Kest-4")).toMatchObject({ stopped: true, unused: 2 })
  run.stock[0].stopped = false
  expect(() => validateRun(run)).toThrow(/stock/)
})

test("cross-scenario collisions and normalized duplicates fail before packaging", () => {
  expect(() => checkKeys(["a.fit"], ["a.fit"])).toThrow(/collision/)
  expect(() => checkKeys(["a.fit-x", "a.fit_x"], ["b.fit"])).toThrow(/collision/)
  expect(() => checkKeys(["b.fit"], ["b.role"])).toThrow(/namespace/)
})

test("changed bytes on rerun or missing file must fail comparison", () => {
  expect(() => compareSnapshots({ x: "fit" }, { x: "fat" })).toThrow(/changed/)
  expect(() => compareSnapshots({ x: "fit" }, {})).toThrow(/changed/)
})

test("budgets include both roots and packaging", () => {
  expect(() => checkBudget(limits.seedBytes + 1, 0)).toThrow(/seedBytes/)
  expect(() => checkBudget(0, limits.releaseBytes + 1)).toThrow(/releaseBytes/)
})

test("replayed cost message is idempotent even after the inspection is complete", async () => {
  const { postCost } = await import("../src/airframe/run.js")
  const run = generateRun()
  const before = structuredClone(run)
  expect(postCost(run, { ...run.postings[0] })).toBe("replay")
  expect(postCost(run, { ...run.postings[0], amount:1 })).toBe("quality lead")
  expect(postCost(run, { ...run.postings[0], id:"a.cost.rogue" })).toBe("quality lead")
  expect(run).toEqual(before)
})

test("reject any replacement on stopped stock and wrong operator witness", () => {
  const run = generateRun()
  run.tasks[0].witness = "cell inspector"
  expect(() => validateRun(run)).toThrow(/witness/)
  run.tasks[0].witness = run.operator
  run.stock[1].stopped = true
  expect(() => validateRun(run)).toThrow(/stock/)
})

test("delivery IDs cannot be crossed and disputed invoice duplication must fail", () => {
  const run = generateRun()
  run.deliveries[0].id = run.deliveries[1].id
  expect(() => validateRun(run)).toThrow(/delivery/)
  run.deliveries[0].id = "a.delivery.01"
  run.lines[2].receipt = run.lines[0].receipt
  expect(() => validateRun(run)).toThrow(/receipt/)
})
