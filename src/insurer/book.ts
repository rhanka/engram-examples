import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

type Receipt = { id: string, amount: number }
type Term = { id: string, effectiveFrom: string, effectiveUntil: string }
type Ruling = { consentNeeded: boolean, approved: boolean }
type Seed = {
  transfer: { id: string, sourcePortfolioId: string, targetPortfolioId: string, cutoffAt: string, expectedCount: number }
  start: string, expiry: string, consents: Record<string, string>
  cohorts: Record<string, Ruling & { policies: string[], target: string | null }>
  products: Record<string, { covers: string[], deductible: number, edition: string }>
  losses: { id: string, occurredAt: string, reportedAt: string }[], assessed: number, shareDenominator: number
  receipt: Receipt, invoices: Record<string, number>
}

export function versionAt<T extends Term>(terms: T[], instant: string): T {
  const active = terms.filter(t => t.effectiveFrom <= instant && instant < t.effectiveUntil)
  assert.equal(active.length, 1, "expected one effective version")
  return active[0]
}

export function checkMove(ruling: Ruling, consent: string | null) {
  assert(ruling.approved, "unapproved mapping")
  assert(!ruling.consentNeeded || consent, "missing consent")
}

export function allocate(receipts: Receipt[], invoices: Record<string, number>) {
  const open = { ...invoices }
  const seen = new Map<string, number>()
  const allocations = []
  let unapplied = 0
  for (const { id, amount } of receipts) {
    assert(Number.isSafeInteger(amount) && amount > 0)
    if (seen.has(id)) {
      assert.equal(seen.get(id), amount, "conflicting receipt replay")
      continue
    }
    seen.set(id, amount)
    let cash = amount
    for (const invoiceId of Object.keys(open).sort()) {
      assert(Number.isSafeInteger(open[invoiceId]) && open[invoiceId] >= 0)
      const applied = Math.min(cash, open[invoiceId])
      if (applied) allocations.push({ id: id + "." + invoiceId, paymentId: id, invoiceId, amount: applied })
      open[invoiceId] -= applied
      cash -= applied
    }
    unapplied += cash
  }
  return { allocations, unapplied, open }
}

export function generateBook(seed: Seed = JSON.parse(readFileSync("insurer/seeds/book.json", "utf8"))) {
  const { transfer, products, consents, cohorts, start, expiry, receipt, invoices } = seed
  const { sourcePortfolioId, targetPortfolioId, cutoffAt } = transfer
  assert(sourcePortfolioId !== targetPortfolioId && start < cutoffAt && cutoffAt < expiry)
  const items: { id: string, sourceVersionId: string, targetVersionId: string | null, transferId: string,
    outcome: string, movedAt: string | null, consentDocumentId: string | null, mappingId: string }[] = []
  const versions: (Term & { policyId: string, agreementId: string, portfolioId: string, productId: string,
    edition: string, previousVersionId?: string })[] = []
  const documents = [], mappings = []
  for (const product of Object.keys(cohorts).sort()) {
    const rule = cohorts[product]
    const mappingId = "b.mapping." + product
    const { target, consentNeeded, approved } = rule
    mappings.push({ id: mappingId, transferId: transfer.id, sourceProductId: "b.prod." + product,
      targetProductId: target && "b.prod." + target, approved, consentNeeded })
    for (const key of [...rule.policies].sort()) {
      const policyId = "b.policy." + key
      const sourceVersionId = "b.ver." + key + "4"
      const consentDocumentId = consents[key] ? "b.consent." + key : null
      if (consentDocumentId) {
        assert(consents[key] < cutoffAt.slice(0, 10))
        documents.push({ id: consentDocumentId, versionId: sourceVersionId, signedOn: consents[key] })
      }
      const outcome = !target ? "retained" : consentNeeded && !consentDocumentId ? "held" : "moved"
      const moved = outcome === "moved"
      const targetVersionId = moved ? "b.ver." + key + "5" : null
      const shared = { policyId, agreementId: policyId }
      versions.push({ ...shared, id: sourceVersionId, portfolioId: sourcePortfolioId, productId: "b.prod." + product,
        edition: products[product].edition, effectiveFrom: start, effectiveUntil: moved ? cutoffAt : expiry })
      if (targetVersionId && target) {
        checkMove(rule, consentDocumentId)
        versions.push({ ...shared, id: targetVersionId, previousVersionId: sourceVersionId, portfolioId: targetPortfolioId,
          productId: "b.prod." + target, edition: products[target].edition, effectiveFrom: cutoffAt, effectiveUntil: expiry })
      }
      items.push({ id: "b.item." + key, transferId: transfer.id, mappingId, sourceVersionId,
        targetVersionId, consentDocumentId, outcome, movedAt: moved ? cutoffAt : null })
    }
  }
  assert.equal(new Set(items.map(i => i.sourceVersionId)).size, transfer.expectedCount)
  assert.deepEqual(["moved", "held", "retained"].map(s => items.filter(i => i.outcome === s).length), [7, 3, 2])
  const roles = versions.map(v => ({ id: v.id + ".holder", versionId: v.id, roleId: v.policyId + ".member" }))
  const covers = versions.flatMap(v => products[v.productId.slice(7)].covers.map(cause => ({
    id: v.id + "." + cause, versionId: v.id, optionId: v.productId + "." + cause, cause,
  })))
  const policies = items.map(item => {
    const version = versions.find(v => v.id === item.sourceVersionId)!
    return { id: version.policyId, agreementId: version.agreementId, holderRoleId: version.policyId + ".member" }
  })
  const claims = seed.losses.map(loss => {
    const v = versionAt(versions.filter(v => v.policyId === "b.policy.wren"), loss.occurredAt)
    const cover = covers.find(c => c.versionId === v.id && c.cause === "transit")
    const deductible = products[v.productId.slice(7)].deductible
    const reserve = cover ? Math.max(0, seed.assessed - deductible) : 0
    const paid = reserve
    return { ...loss, cause: "transit", versionId: v.id, covered: !!cover, coverageId: cover?.id ?? null, assessed: seed.assessed,
      deductible, reserve, paid, outstanding: reserve - paid, recovery: paid / seed.shareDenominator }
  })
  const billing = allocate([receipt, receipt], invoices)
  const invoiceLines = Object.entries(invoices).map(([invoiceId, amount]) => ({ id: invoiceId + ".line", invoiceId, amount }))
  const reserves = claims.filter(c => c.paid).flatMap(c => [
    { id: c.id + ".reserve", claimId: c.id, delta: c.reserve },
    { id: c.id + ".release", claimId: c.id, delta: -c.paid },
  ])
  const settlements = claims.filter(c => c.paid).map(c => ({ id: c.id + ".paid", claimId: c.id, amount: c.paid }))
  const cessions = claims.filter(c => c.paid).map(c => ({ id: c.id + ".share", coverageId: c.coverageId,
    shareRate: 1 / seed.shareDenominator, recovery: c.recovery }))
  const journal = []
  function post(source: string, debitAccount: string, creditAccount: string, amount: number) {
    assert(Number.isSafeInteger(amount) && amount > 0 && debitAccount !== creditAccount)
    return { id: source + ".posting", source, debitAccount, creditAccount, debit: amount, credit: amount }
  }
  for (const {id, amount} of invoiceLines) journal.push(post(id, "due", "premium", amount))
  for (const a of billing.allocations) journal.push(post(a.id, "cash", "due", a.amount))
  for (const c of claims) if (c.paid) journal.push(post(c.id + ".reserve", "expense", "reserve", c.reserve),
    post(c.id + ".paid", "reserve", "cash", c.paid), post(c.id + ".share", "recoverable", "expense", c.recovery))
  assert.equal(billing.unapplied, 0)
  return { transfer, products, items, mappings, versions, roles, documents, covers, policies, claims,
    reserves, settlements, cessions, journal, invoices, invoiceLines, receipt, billing }
}
