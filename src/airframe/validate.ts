import assert from "node:assert/strict"
import { recordFit, serials, targets, type Run } from "./run.js"

export function validateRun(run:Run) {
  const { fits, routes, inspections, postings, tasks, deliveries, acknowledgements, stock, lines } = run
  assert.deepEqual(routes.map(r => [r.revision,r.first,r.last]), [[6,"01","08"],[7,"09","24"]],"route effectivity")
  assert.equal(routes[1].approved,run.change.approved)
  assert.equal(routes[0].batch,run.change.blockedBatch)
  assert.deepEqual(run.shipsets.map(s => s.serial),serials)
  const replay:Run = { ...run, fits:[], inspections:[], postings:[] }
  for (const f of fits) {
    const result = recordFit(replay,f)
    assert(result !== "quality lead","invalid route or conflicting attempt")
    assert.equal(result,"posted","duplicate fit attempt")
  }
  assert.deepEqual(deliveries.map(d => d.serial),["01","02"],"delivery register")
  for (const d of deliveries) {
    assert.equal(d.id,"a.delivery."+d.serial,"delivery identity")
    const fit = fits.find(f => f.serial === d.serial && f.step === "initial")
    assert(fit && fit.fittedAt <= d.date && d.date < run.report.date && d.operator === run.operator,"delivery history")
    const inspection = inspections.find(i => i.fit === fit.id)
    assert(inspection && !inspection.hold && inspection.disposition === "accepted","quality hold")
    assert(d.accepted && d.ground === "pass" && d.flight === "pass" && d.milestoneBilled,"delivery release")
  }
  assert.deepEqual(inspections,replay.inspections,"inspection mismatch")
  assert.deepEqual(postings,replay.postings,"posting mismatch")
  assert.deepEqual(targets(run),{ delivered:serials.slice(0,2), onsite:serials.slice(2,8) },"target population")
  assert.deepEqual(tasks.map(t => [t.serial,t.kind]),serials.slice(0,8).map(s =>
    [s,s <= "02" ? "retrofit" : "plant"]),"target tasks")
  for (const s of run.shipsets) {
    const original = fits.find(f => f.serial === s.serial && f.step === "initial")
    assert(original && original.id === s.asBuilt,"as-built record")
  }
  assert.equal(fits.length,run.shipsets.length + tasks.length)
  for (const t of tasks) {
    const fit = fits.find(f => f.serial === t.serial && f.step === "rework")
    assert(fit && fit.id === t.asMaintained && fit.route === t.route && t.route === routes[1].id,"repair route")
    assert(t.closed && inspections.some(i => i.fit === fit.id && !i.hold),"reinspection hold")
    assert.equal(t.witness,t.kind === "retrofit" ? run.operator : "cell inspector","wrong repair witness")
    if (t.kind === "retrofit") assert(acknowledgements.some(a => a.task === t.id && a.operator === run.operator &&
      a.date >= fit.fittedAt),"missing operator acknowledgement")
  }
  assert.equal(acknowledgements.length,2)
  assert.equal(lines.length,3)
  assert.equal(new Set(lines.map(l => l.id)).size,lines.length)
  assert.equal(new Set(lines.map(l => l.receipt)).size,lines.length,"duplicate receipt")
  assert.equal(new Set(lines.map(l => l.batch)).size,lines.length,"duplicate batch")
  assert.equal(stock.length,lines.length)
  for (const l of lines) {
    const disputed = l.ordered !== l.received || l.received !== l.invoiced
    assert(l.disputed === disputed && l.released === !disputed && l.paid === (disputed ? 0 : l.received*l.unitCost),
      "disputed invoice or incorrect payment")
    const inventory = stock.find(s => s.batch === l.batch)
    assert.equal(l.quarantined,l.received < l.ordered)
    assert(inventory && inventory.stopped === (l.quarantined || l.batch === run.change.blockedBatch),"stock hold")
    const used = fits.filter(f => f.batch === l.batch).length
    assert(used <= l.received && inventory.unused === l.received - used && (!l.quarantined || !used),"stock balance")
  }
  assert(lines.some(l => l.id === run.change.creditReview && l.batch === run.change.blockedBatch))
}
