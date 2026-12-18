import assert from "node:assert/strict"
import type { Scene, SeedScene } from "./schema.js"
import type { Case } from "./evaluate.js"
import type { generateBook } from "./book.js"

type Step = [string, string, string, string]
type PromiseSeed = { label: string, trigger: string, exception: string,
  capabilities: Record<string, [string, string, string, ...Step[]]> }
export type Systems = {
  applications: Record<string, [string, string, string]>, handoffs: Record<string, Step>,
  drivers: Record<string, string>, goals: Record<string, string>, constraints: Record<string, string>,
  routes: Record<string, string>, roles: Record<string, string>, appointments: Record<string, object>
}
export type RecordNode = { id: string, label: string, type: string, evidence: string, [name: string]: unknown }
export type Edge = { source: string, target: string, relation: string }
export type Graph = { nodes: Record<string, RecordNode>, edges: Edge[] }
export const appId = (name: string) => "b.app." + name.toLowerCase()
export function startGraph(scene:SeedScene, schema:string, prefix:string) {
  const nodes: Graph["nodes"] = {}, edges: Edge[] = []
  function add(type: string, id: string, label: string, evidence: string, meta = {}) {
    const node = { type, id, label, evidence, ...meta }
    if (nodes[id]) assert.deepEqual(nodes[id], node, "conflicting node " + id)
    nodes[id] = node
    return id
  }
  function link(source: string, relation: string, target: string) { edges.push({ source, relation, target }) }
  for (const { name, fields } of scene.classes) {
    const proof = schema + "#" + name
    const entity = add("DataEntity", prefix + "data." + name, name, proof)
    for (const f of fields) {
      const attr = add("DataAttribute", entity + "." + f.name, name + "." + f.name, proof + "." + f.name, { field: f })
      link(entity, "has_attribute", attr)
      if (f.fk) {
        const parent = prefix + "data." + f.fk.class
        if (f.pk) link(entity, "specializes", parent)
        link(attr, "references", parent + "." + f.fk.field)
      }
    }
  }
  function observations(cases:Case[]) {
    for (const row of cases) {
      for (const key of row.options) assert(nodes[key], "unknown candidate " + key)
      if (!nodes[row.observation]) {
        const type = row.task === "attachment" ? "Component" : row.task === "identity" ? nodes[row.options[0]].type : "Observation"
        add(type, row.observation, row.label, "cases.json#" + row.id, { observed: true })
      }
      for (const [key, fact] of Object.entries(row.evidence)) {
        const mark = fact.wording ?? fact.installation ?? (fact.result && [fact.trigger, fact.result].join(" / "))
        if (mark) nodes[key].sourceMark = mark
      }
    }
  }
  return { nodes, edges, add, link, observations }
}

export function graph(scene: Scene, book: ReturnType<typeof generateBook>, cases: Case[],
                      promises: Record<string, PromiseSeed>, systems: Systems): Graph {
  const { nodes, edges, add, link, observations } = startGraph(scene,"insurer-logical-model.erd.json","b.")
  const infra = "systems.json"
  for (const [group, type] of [["drivers","Driver"],["goals","Goal"],["constraints","Constraint"],["routes","GatewayQueue"]] as const)
    for (const [key,label] of Object.entries(systems[group])) add(type, "b." + type.toLowerCase() + "." + key, label, infra)
  for (const [name, [host, store, record]] of Object.entries(systems.applications)) {
    const app = add("Component", appId(name), name, infra, { lifecycle: "current",
      owner: host === "Claypost" ? "Dorswynn Cover" : "Velquill Mutual",
      supplier: name === "Loftbridge" ? "Orrivelt" : undefined })
    const machine = add("Host", "b.host." + host.toLowerCase(), host, infra, { site: host === "Claypost" ? "Clayhollow" : "Loftwater" })
    const database = add("Store", "b.store." + store, store, infra)
    for (const mode of ["read", "write"]) {
      const service = add("Service", app + "." + mode, name + " " + mode, infra, { runtime: name + " worker" })
      link(app, "owns", service)
      link(service, "runs_on", machine)
      link(service, "accesses", database)
      link(service, mode + "s_record", "b.data." + record)
    }
  }
  for (const [key, [from, to, payload, correlation]] of Object.entries(systems.handoffs)) {
    const message = add("MessageObject", "b.msg." + payload, payload, infra)
    const owner = ["submit", "ack", "consent", "ruling", "freeze"].includes(key) ? "Transfer owner" : from + " operator"
    const [host, store] = systems.applications[from]
    const api = add("Interface", "b.api." + key, payload + " to " + to, infra, {
      producer: appId(from) + ".read", consumer: appId(to) + ".write", payload: message,
      host: "b.host." + host.toLowerCase(), store: "b.store." + store, runtime: from + " worker",
      direction: "producer to consumer", trigger: payload + " available", mode: "read", correlation, failureOwner: owner,
      retry: key === "submit" ? "Retry same target only" : "Replay once per correlation key",
    })
    link(appId(from) + ".read", "provides", api)
    link(appId(to) + ".write", "consumes", api)
    link(api, "carries", message)
    if (!edges.some(e => e.source === appId(from) && e.target === message)) link(appId(from), "uses", message)
  }
  const review = new Set(["quote","bind","consent","lossnotice","settle","change","assess"].map(code => "b.proc." + code))
  for (const [key, promise] of Object.entries(promises)) {
    const path = "promises.json#" + key
    const stream = add("Promise", "b.promise." + key, promise.label, path)
    let prior = "", trigger = promise.trigger
    for (const [cap, [label, role, app, ...steps]] of Object.entries(promise.capabilities)) {
      const capability = add("Capability", "b.cap." + cap, label, path)
      assert(systems.roles[role], "missing role " + role)
      const actor = add("Actor", "b.role." + role, systems.roles[role], infra, systems.appointments[role])
      link(stream, "owns", capability)
      link(actor, "owns", capability)
      for (const [code, action, read, write] of steps) {
        const success = action + " completed"
        const proc = add("Process", "b.proc." + code, action, path + "/" + cap, {
          trigger, role: actor, read: "b.data." + read, write: "b.data." + write,
          decision: action + " or refer", success, exception: promise.exception,
        })
        link(proc, "supports", capability)
        link(proc, "reads_record", "b.data." + read)
        link(proc, "writes_record", "b.data." + write)
        if (prior) link(prior, "precedes", proc)
        if (!review.has(proc)) link(proc, "uses", appId(app))
        prior = proc
        trigger = success
      }
    }
  }
  for (const key of Object.keys(book.products)) {
    const id = add("ProductElement", "b.prod." + key, key, "transfer.json#products")
    link(id, "instance_of", "b.data.Product")
  }
  for (const v of book.versions) {
    add("Version", v.id, v.id.slice(6), "transfer.json#" + v.id)
    link(v.id, "instance_of", "b.data.PolicyVersion")
    link(v.id, "covers_under", v.productId)
    if (v.previousVersionId) link(v.previousVersionId, "succeeded_by", v.id)
  }
  observations(cases)
  link("b.driver.continuity", "influences", "b.goal.complete")
  link("b.constraint.consent", "influences", "b.proc.decide")
  link("b.cap.review", "supports", "b.goal.complete")
  for (const [driver, goal, proc, control] of [
    ["trust","once","allocate","cash"], ["continuity","loss","route","terms"], ["fairness","prove","evidence","consent"],
    ["solvency","balance","balance","balance"], ["solvency","recover","recover","retention"],
    ["continuity","preserve","reconcile","legacy"], ["trust","complete","submit","retry"],
    ["fairness","loss","checkcover","cutover"], ["trust","prove","confirm","writer"],
  ]) {
    link("b.driver." + driver, "influences", "b.goal." + goal)
    link("b.constraint." + control, "influences", "b.proc." + proc)
    link("b.proc." + proc, "supports", "b.goal." + goal)
  }
  const routes = { review: "ruling", claims: "prior", cash: "payment", seller: "freeze", buyer: "submit",
    post: "debt", mail: "delivery" }
  for (const [route, api] of Object.entries(routes)) link("b.api." + api, "via", "b.gatewayqueue." + route)
  for (const e of edges) assert(nodes[e.source] && nodes[e.target], JSON.stringify(e))
  return { nodes, edges }
}
