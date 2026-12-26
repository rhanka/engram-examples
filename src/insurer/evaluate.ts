import assert from "node:assert/strict"
import { versionAt, type generateBook } from "./book.js"

type Fact = {
  origin: string, record?: string, writes?: string[], order?: string[], result?: string, trigger?: string,
  owner?: string, revision?: number, offsetMicrons?: number, first?: string, last?: string,
  installation?: string, risk?: string, edition?: string, designer?: string, wording?: string,
  reportedAt?: string, occurredAt?: string, effectiveFrom?: string, effectiveUntil?: string
}
type Task = "identity" | "attachment" | "selection"
export type Case = {
  id: string, observation: string, label: string, options: string[], task: Task, recordLevel?: boolean,
  evidence: Record<string, Fact & { locator: string }>
}
export type Answer = {
  id: string, decision: "same" | "distinct" | "variant" | "overlap" | "attach" | "defer" | "select",
  selected: string[]
}

export function makeCases(rows: Omit<Case, "evidence">[], facts: Record<string, Fact>,
                          book: ReturnType<typeof generateBook>): Case[] {
  const records = { ...facts }
  for (const [key, p] of Object.entries(book.products)) records["b.prod." + key] = { ...p, origin: "edition schedule" }
  for (const term of book.versions) records[term.id] = { ...term, origin: "terms" }
  const late = book.claims.find(c => c.id === "b.claim.late")!
  records["b.obs.lateloss"] = { origin: "notice", occurredAt: late.occurredAt, reportedAt: late.reportedAt }
  records["b.obs.boundary"] = { origin: "incident log", occurredAt: book.transfer.cutoffAt }
  return snapshots(rows, records)
}

export function snapshots(rows: Omit<Case,"evidence">[], records: Record<string,Fact>):Case[] {
  return rows.map(row => {
    const evidence = Object.fromEntries([row.observation, ...row.options].map(id => {
      assert(records[id], "missing evidence " + id)
      const fact = { ...records[id] }
      if (row.recordLevel) fact.record = fact.record?.split(".")[0]
      return [id, { ...fact, locator: "cases.json#" + row.id + "/" + id }]
    }))
    return { ...row, options: [...row.options].sort(), evidence }
  })
}

export function replay({ id, options, evidence, observation, task }: Case): Answer {
  const source = evidence[observation]
  if (task === "selection") {
    const terms = options.map(key => ({ id: key, effectiveFrom: evidence[key].effectiveFrom!,
      effectiveUntil: evidence[key].effectiveUntil! }))
    return { id, decision: "select", selected: [versionAt(terms, source.occurredAt!).id] }
  }
  if (task === "attachment") {
    const selected = options.filter(key => source.writes?.includes(evidence[key].record!))
    return { id, decision: selected.length ? "attach" : "defer", selected }
  }
  for (const key of options) {
    const other = evidence[key]
    if (source.risk && source.risk === other.risk) {
      const same = source.edition === other.edition && source.designer === other.designer && source.wording === other.wording
      return { id, decision: same ? "same" : "overlap", selected: [key] }
    }
    if (source.record && source.record === other.record && source.order && other.order)
      return { id, decision: source.order.join() === other.order.join() ? "same" : "variant", selected: [key] }
    if (source.revision && source.revision === other.revision && source.offsetMicrons === other.offsetMicrons &&
      source.first === other.first && source.last === other.last) return { id, decision:"same", selected:[key] }
    if ((source.installation && source.installation === other.installation && source.owner === other.owner) ||
      (source.result && source.result === other.result && source.trigger === other.trigger && source.record === other.record))
      return { id, decision: "same", selected: [key] }
  }
  return { id, decision: "distinct", selected: [] }
}

export function evaluate(gold: Answer[], predictions: Answer[], cases: Case[]) {
  const lookup = new Map(predictions.map(p => [p.id, p]))
  assert.equal(lookup.size, predictions.length, "duplicate prediction")
  assert(predictions.every(p => gold.some(g => g.id === p.id)), "unknown case")
  const links: { source: string, relation: "uses", target: string }[] = []
  const discovery = { found: 0, total: 0 }
  const byTask = { identity: 0, attachment: 0, selection: 0 }
  const byArchitecture: Record<string,number> = {}
  let correct = 0, falseMerges = 0, missedAttachments = 0, extraAttachments = 0, unsafeGuesses = 0
  for (const expected of gold) {
    const { id, decision, selected } = expected
    const name = id.startsWith("A") ? "airframe" : "insurer"
    byArchitecture[name] ??= 0
    const actual = lookup.get(id)
    const row = cases.find(c => c.id === id)
    const chosen = new Set(actual?.selected)
    const offered = row && selected.every(key => row.options.includes(key))
    const exact = chosen.size === selected.length && selected.every(k => chosen.has(k))
    if (offered && exact && decision === actual?.decision) {
      correct++
      byArchitecture[name]++
      byTask[row.task]++
      if (decision === "attach") for (const source of selected)
        links.push({ source, relation: "uses", target: row.observation })
    }
    if (decision === "same") { discovery.total++; if (offered) discovery.found++ }
    if (actual?.decision === "same" && (decision !== "same" || !exact)) falseMerges++
    if (decision === "defer" && actual && (actual.decision !== "defer" || chosen.size)) unsafeGuesses++
    const attached = actual?.decision === "attach" ? [...chosen] : []
    if (decision === "attach") missedAttachments += selected.filter(k => !attached.includes(k)).length
    extraAttachments += attached.filter(k => decision !== "attach" || !selected.includes(k)).length
  }
  return { correct, links, byArchitecture, byTask, discovery,
    falseMerges, missedAttachments, extraAttachments, unsafeGuesses }
}
