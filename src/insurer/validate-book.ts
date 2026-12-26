import assert from "node:assert/strict"
import { checkMove, versionAt, type generateBook } from "./book.js"

export function validateBook(book: ReturnType<typeof generateBook>) {
  const { transfer, mappings, items, versions, roles, covers, policies, documents, billing, journal } = book
  const { sourcePortfolioId, targetPortfolioId, cutoffAt } = transfer
  assert.equal(new Set(policies.map(p => p.id)).size, transfer.expectedCount)
  assert.equal(new Set(versions.map(v => v.id)).size, versions.length)
  for (const policy of policies) {
    const terms = versions.filter(v => v.policyId === policy.id)
    versionAt(terms, cutoffAt)
    for (const v of terms) {
      assert.equal(v.agreementId, policy.agreementId)
      assert(roles.some(r => r.versionId === v.id && r.roleId === policy.holderRoleId), "missing policy role")
      assert(covers.some(c => c.versionId === v.id && c.optionId.startsWith(v.productId + ".")), "missing cover")
    }
  }
  for (const item of items) {
    const source = versions.find(v => v.id === item.sourceVersionId)
    const mapping = mappings.find(m => m.id === item.mappingId)
    assert(source && source.portfolioId === sourcePortfolioId, "source anchor")
    assert(mapping && mapping.transferId === item.transferId && mapping.sourceProductId === source.productId)
    if (item.outcome !== "moved") {
      assert(!item.targetVersionId && source.effectiveUntil > cutoffAt)
      assert.equal(item.outcome, mapping.targetProductId ? "held" : "retained")
      continue
    }
    const dest = versions.find(v => v.id === item.targetVersionId)
    assert(dest && dest.portfolioId === targetPortfolioId && dest.previousVersionId === source.id &&
      dest.policyId === source.policyId && dest.productId === mapping.targetProductId, "destination anchor")
    assert(source.effectiveUntil === cutoffAt && dest.effectiveFrom === cutoffAt)
    const consent = documents.find(d => d.id === item.consentDocumentId && d.versionId === source.id)
    checkMove(mapping, consent?.id ?? null)
  }
  const seen = new Set<string>()
  let total = 0
  for (const a of billing.allocations) {
    assert(!seen.has(a.id) && a.paymentId === book.receipt.id, "duplicate or unknown allocation")
    seen.add(a.id)
    total += a.amount
  }
  assert.equal(total + billing.unapplied, book.receipt.amount)
  for (const [invoice, amount] of Object.entries(book.invoices)) {
    const sum = (rows: { invoiceId: string, amount: number }[]) =>
      rows.filter(r => r.invoiceId === invoice).reduce((s,r) => s + r.amount, 0)
    assert.equal(sum(book.invoiceLines), amount)
    assert.equal(sum(billing.allocations) + billing.open[invoice], amount)
    assert(billing.open[invoice] >= 0)
  }
  const sources = [...book.invoiceLines, ...billing.allocations, ...book.reserves, ...book.settlements, ...book.cessions]
  for (const row of journal) {
    assert.equal(sources.filter(s => s.id === row.source).length, 1)
    assert(row.debitAccount !== row.creditAccount && row.debit === row.credit && Number.isSafeInteger(row.debit))
  }
}
