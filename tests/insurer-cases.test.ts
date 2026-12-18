import { validateBook } from "../src/insurer/validate-book.js"
import { expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { evaluate, replay, type Case, type Answer } from "../src/insurer/evaluate.js"
import { generateBook } from "../src/insurer/book.js"

test("frozen transfer balances and obligations", () => {
  const book = generateBook()
  expect(book.items).toHaveLength(12)
  expect(["moved", "held", "retained"].map(s => book.items.filter(i => i.outcome === s).length))
    .toEqual([7, 3, 2])
  expect(book.roles.length).toBe(book.versions.length)
  expect(book.versions.filter(v => v.effectiveUntil > book.transfer.cutoffAt)).toHaveLength(12)
  expect(book.claims[0]).toMatchObject({ versionId: "b.ver.wren4", paid: 150000, recovery: 30000, outstanding: 0 })
  expect(book.claims[1]).toMatchObject({ versionId: "b.ver.wren5", paid: 0, covered: false })
  expect(book.journal.length).toBeGreaterThan(4)
  for (const row of book.journal) {
    expect(row.debit).toBe(row.credit)
    expect(row.debitAccount).not.toBe(row.creditAccount)
  }
})

test("blind evidence replay, exact sets, retrieval and error counts", () => {
  const cases: Case[] = JSON.parse(readFileSync("insurer/release/cases.json", "utf8"))
  const gold: Answer[] = JSON.parse(readFileSync("insurer/gold/answers.json", "utf8"))
  expect(cases).toHaveLength(13)
  expect(JSON.stringify(cases)).not.toMatch(/"(decision|selected|explanation)":/)
  expect(JSON.stringify(cases.find(c => c.id === "B10"))).not.toContain("assessed")
  cases.reverse().forEach(c => { c.options.reverse(); c.label = "changed" })
  const answers = cases.map(replay)
  expect(evaluate(gold, answers, cases)).toMatchObject({
    correct: 13, falseMerges: 0, missedAttachments: 0, extraAttachments: 0,
    unsafeGuesses: 0, discovery: { found: 3, total: 3 },
  })
  expect(evaluate(gold, answers, cases).links).toContainEqual({
    source: "b.proc.lossnotice", relation: "uses", target: "b.app.letterkiln",
  })
  const row = (id: string) => answers.find(a => a.id === id)!
  row("B09").selected = ["b.proc.settle"]
  row("B10").decision = "attach"
  row("B10").selected = ["b.proc.change"]
  row("B03").decision = "same"
  row("B03").selected = ["b.prod.benchwing"]
  cases.find(c => c.id === "B01")!.options = []
  expect(evaluate(gold, answers, cases)).toMatchObject({
    correct: 9, falseMerges: 1, missedAttachments: 2, extraAttachments: 2,
    unsafeGuesses: 1, discovery: { found: 2, total: 3 },
  })
})

test("reject missing version roles, crossed transfer anchors and stale consent", () => {

  const missing = generateBook()
  missing.roles.pop()
  expect(() => validateBook(missing)).toThrow(/role/)
  const crossed = generateBook()
  const moved = crossed.items.filter(i => i.targetVersionId)
  moved[0].targetVersionId = moved[1].targetVersionId
  expect(() => validateBook(crossed)).toThrow(/anchor/)
  const stale = generateBook()
  stale.documents[0].versionId = stale.documents[1].versionId
  expect(() => validateBook(stale)).toThrow(/consent/)
  const extra = generateBook()
  extra.billing.allocations.push(extra.billing.allocations[0])
  expect(() => validateBook(extra)).toThrow(/allocation/)
})
