import type { startGraph } from "../insurer/graph.js"
import type { Run } from "./run.js"

export function trace({ add,link }:ReturnType<typeof startGraph>, run:Run) {
  function row(type:string,id:string,label:string,file = "production") {
    add(type,id,label,file+".json#"+id)
    link(id,"instance_of","a.data."+type)
    return id
  }
  row("Requirement",run.need.id,run.need.label)
  for (const r of run.routes) {
    row("Drawing",r.drawing,"Stop drawing revision "+r.revision)
    row("Part",r.part,"Aft hatch stop")
    row("Route",r.id,"Fit stop "+r.first+" to "+r.last)
    link(r.drawing,"defines",r.part)
    link(r.drawing,"authorizes",r.id)
    link(r.id,"requires",run.lines.find(l => l.batch === r.batch)!.id)
  }
  link(run.need.id,"specified_by",run.routes[0].drawing)
  for (const l of run.lines) {
    row("PurchaseLine",l.id,"Order "+l.batch,"purchasing")
    row("Receipt",l.receipt,"Receive "+l.batch,"purchasing")
    link(l.id,"received_as",l.receipt)
    const invoice = row("InvoiceLine","a.invoice."+l.batch,"Invoice "+l.batch,"purchasing")
    link(l.receipt,l.disputed ? "blocks" : "clears",invoice)
  }
  for (const s of run.shipsets) row("Shipset",s.id,"Veyrill Nine "+s.serial)
  for (const f of run.fits) {
    row("WorkOrder",f.order,f.step+" order "+f.serial)
    row("Fit",f.id,f.step+" fit "+f.serial)
    link(f.route,"dispatches",f.order)
    link(f.order,"records",f.id)
    link(f.id,"installs",f.part)
    link(run.lines.find(l => l.batch === f.batch)!.receipt,"supplies",f.id)
    link(f.id,"fitted_to","a.shipset."+f.serial)
  }
  for (const i of run.inspections) link(i.fit,"verified_by",row("Inspection",i.id,i.disposition+" "+i.fit))
  for (const p of run.postings) link(p.inspection,"costs",row("Posting",p.id,"Labour "+p.inspection,"purchasing"))
  for (const d of run.deliveries) {
    row("Delivery",d.id,"Custody "+d.serial+" to "+d.operator,"support")
    link("a.shipset."+d.serial,"transferred_by",d.id)
  }
  row("ServiceCase",run.report.id,run.report.label,"support")
  row("Change",run.change.id,run.change.action,"support")
  link("a.delivery."+run.report.serial,"reported_under",run.report.id)
  link(run.report.id,"initiates",run.change.id)
  link("a.proc.report","opens",run.report.id)
  link(run.report.id,"alerts","a.proc.risk")
  link(run.change.id,"approves",run.routes[1].drawing)
  link(run.change.id,"reviews_credit",run.change.creditReview)
  for (const t of run.tasks) {
    row("Task",t.id,t.kind+" "+t.serial,"support")
    link(t.route,"governs",t.id)
    link(t.id,"updates",t.asMaintained)
    link(run.change.id,"requires",t.id)
  }
  for (const a of run.acknowledgements) link(a.task,"confirmed_by",row("Acknowledgement",a.id,a.operator+" "+a.date,"support"))
}
