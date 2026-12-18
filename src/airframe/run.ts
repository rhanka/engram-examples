import assert from "node:assert/strict"
import { isDeepStrictEqual } from "node:util"
import { readFileSync } from "node:fs"
import { digest } from "../insurer/contract.js"
export { validateRun } from "./validate.js"

type Route = { id:string, drawing:string, part:string, revision:number, offsetMicrons:number,
  first:string, last:string, batch:string, approved:string }
type Programme = {
  programme:string, builder:string, plant:string, operator:string, panels:string, supplier:string, seats:number,
  need:{id:string,label:string}, routes:Route[], labourCost:number,
  lines:{id:string,receipt:string,batch:string,ordered:number,received:number,invoiced:number,unitCost:number}[],
  deliveries:{id:string,serial:string,date:string}[], report:{id:string,serial:string,date:string,label:string},
  change:{id:string,chair:string,risk:string,action:string,creditReview:string,blockedBatch:string,approved:string}
}
type Fit = { id:string, order:string, serial:string, step:string, attempt:number, microns:number,
  route:string, batch:string, part:string, fittedAt:string, cached:boolean }
type Station = {
  fits:Fit[], routes:Route[], labourCost:number,
  inspections:{id:string,fit:string,hold:boolean,disposition:string}[],
  postings:{id:string,inspection:string,amount:number}[]
}
export type Run = ReturnType<typeof generateRun>
export const serials = Array.from({ length:24 }, (_, i) => String(i+1).padStart(2,"0"))
export function targets(run: Pick<Programme,"deliveries"|"change"> & { fits:Fit[] }) {
  const affected = run.fits.filter(f => f.batch === run.change.blockedBatch && f.step === "initial").map(f => f.serial)
  const delivered = new Set(run.deliveries.map(d => d.serial))
  return { delivered:affected.filter(s => delivered.has(s)), onsite:affected.filter(s => !delivered.has(s)) }
}

export function currentRoute(routes: Route[], serial: string, step: string) {
  if (!serials.includes(serial)) return
  if (step === "initial") return routes.find(r => r.first <= serial && serial <= r.last)
  if (step === "rework" && serial < routes[1].first) return routes[1]
}

export function postCost(run: Station, event: Station["postings"][number]) {
  const previous = run.postings.find(p => p.inspection === event.inspection || p.id === event.id)
  if (previous) return isDeepStrictEqual(previous,event) ? "replay" : "quality lead"
  if (!run.inspections.some(i => i.id === event.inspection) || event.amount !== run.labourCost ||
      event.id !== event.inspection.replace("a.inspection.","a.cost.")) return "quality lead"
  run.postings.push({ ...event })
  return "posted"
}

export function recordFit(run: Station, event: Fit) {
  const { serial, step, attempt, order } = event
  const route = currentRoute(run.routes,serial,step)
  const key = [serial,step,attempt].join(".")
  if (!route || route.id !== event.route || route.part !== event.part || route.batch !== event.batch ||
    event.fittedAt < route.approved || (route.revision === 6 && event.fittedAt >= run.routes[1].approved) ||
    order !== "a.order."+serial+"."+step || event.id !== "a.fit."+key || !Number.isSafeInteger(event.microns) ||
    !Number.isSafeInteger(attempt) || attempt < 1) return "quality lead"
  const prior = run.fits.find(f => f.order === order && f.serial === serial && f.step === step && f.attempt === attempt)
  if (prior) return isDeepStrictEqual(prior,event) ? "replay" : "quality lead"
  const hold = Math.abs(event.microns - route.offsetMicrons) > 40
  const id = "a.inspection."+key
  run.fits.push({ ...event })
  run.inspections.push({ id, fit:event.id, hold, disposition:hold ? "reinspect" : "accepted" })
  const cost = { id:"a.cost."+key, inspection:id, amount:run.labourCost }
  assert.equal(postCost(run,cost),"posted")
  if (event.cached) assert.equal(postCost(run,cost),"replay")
  return "posted"
}

export function generateRun(seed: Programme = JSON.parse(readFileSync("airframe/seeds/programme.json","utf8"))) {
  const station: Station = { fits:[], inspections:[], postings:[], routes:seed.routes, labourCost:seed.labourCost }
  const lines = seed.lines.map(l => {
    const disputed = l.received !== l.ordered || l.invoiced !== l.received
    return { ...l, disputed, released:!disputed, quarantined:l.received < l.ordered,
      paid:disputed ? 0 : l.unitCost*l.received, supplier:seed.supplier }
  })
  const deliveries = seed.deliveries.map(d => ({ ...d, operator:seed.operator, ground:"pass", flight:"pass",
    accepted:true, milestoneBilled:true }))
  function install(serial:string, step:string) {
    const route = currentRoute(seed.routes,serial,step)!
    const id = "a.fit."+serial+"."+step+".1"
    const event = { id, serial, order:"a.order."+serial+"."+step, step, attempt:1, route:route.id,
      part:route.part, batch:route.batch, cached:serial === "02",
      fittedAt:route.revision === 6 ? "2045-03-"+serial : step === "initial" ? "2045-06-"+serial : "2045-05-20",
      microns:route.offsetMicrons + parseInt(digest("veyrill/1/"+id).slice(0,4),16)%31 - 15 }
    assert.equal(recordFit(station,event),"posted")
    if (event.cached) assert.equal(recordFit(station,event),"replay")
    return id
  }
  const shipsets = serials.map(serial => ({ id:"a.shipset."+serial, serial, asBuilt:install(serial,"initial") }))
  const { delivered, onsite } = targets({ ...station, deliveries, change:seed.change })
  const tasks = [...delivered,...onsite].map(serial => ({
    id:"a.task."+serial, serial, kind:delivered.includes(serial) ? "retrofit" : "plant",
    witness:delivered.includes(serial) ? seed.operator : "cell inspector",
    route:seed.routes[1].id, asMaintained:install(serial,"rework"), closed:true,
  }))
  const acknowledgements = delivered.map(serial => ({ id:"a.ack."+serial, task:"a.task."+serial,
    operator:seed.operator, date:"2045-05-22" }))
  const stock = lines.map(l => ({ batch:l.batch, stopped:l.quarantined || l.batch === seed.change.blockedBatch,
    unused:l.received - station.fits.filter(f => f.batch === l.batch).length }))
  return { ...seed, ...station, lines, stock, shipsets, deliveries, tasks, acknowledgements }
}
