import type { Systems } from "./graph.js"

type Deployment = Pick<Systems,"applications"> & { handoffs:Record<string,string[]> }
export function architecture({ applications, handoffs }: Deployment, aircraft = false) {
  const lines = [
    "flowchart LR", "%% @dl format engram.archi-mermaid/1", aircraft ? "%% @dl document veyrill" : "%% @dl document velquill",
    "%% @dl schema 1.1", "%% @dl revision 1", "%% @dl language en", "%% @dl owning-repo e_repo_book",
    "%% @dl profile archi@1",
    "%% @dl pin profile archi 1.0.0 81ed1a11925f9bb1d644a839cad788555ffeea876c8c09d2d0a34d6981e8b344",
    "%% @dl pin cards archi-cards 1 7de031e42469eb426cd520fab2f390e33ec62fca374d224b463bbe9d70cb1246",
    "%% @dl pin view-schema diagram-view-schema 2 50c97fc87a9546facff86f2deab8fdb99073419f43eef09958b96225367037ef",
  ]
  const ids = new Set<string>(), rels: string[] = []
  const evidence = '%% @dl evidence "systems.json"'
  const shared = (label:string) => aircraft && Object.values(applications).filter(([,store]) => store === label).length > 1
  function entity(id: string, kind: string, label: string, role?: string, parent?: string) {
    if (ids.has(id)) return
    ids.add(id)
    lines.push("%% @dl entity " + kind)
    if (role) lines.push("%% @dl role " + JSON.stringify(role))
    lines.push(evidence)
    if (kind.startsWith("api")) lines.push("%% @dl access read-only")
    if (kind.startsWith("store")) {
      lines.push("%% @dl writerPolicy " + (shared(label) ? "multi-writer" : "single-writer"))
    }
    if (parent) lines.push("%% @dl nest part-" + parent, evidence)
    const box = /^(host|repo|system)/.test(kind)
    lines.push((box ? "subgraph " : "") + id + '["' + label + '"]')
    if (box && kind !== "system") lines.push("end")
  }
  function rel(key: string, type: string, source: string, target: string, mode?: string) {
    rels.push(["%% @dl rel", key, type, source, target].join(" "), evidence)
    if (mode) rels.push("%% @dl mode " + mode)
  }
  if (aircraft) {
    entity("e_repo_book", "repo", "Veyrill Nine", "Plant register")
    entity("e_actor_owner", "actor human", "Etra Nelven")
    entity("e_actor_buyer", "actor org", "Ulvaryn Airframes")
  } else {
    entity("e_repo_book", "repo", "Velquill", "Transfer register")
    entity("e_actor_owner", "actor human", "Nerri Oltane")
    entity("e_actor_seller", "actor org", "Dorswynn Cover")
    entity("e_actor_buyer", "actor org", "Velquill Mutual")
  }
  const seller = new Set<string>()
  for (const [name, [host, store, record]] of Object.entries(applications)) {
    const key = name.toLowerCase()
    const service = "e_svc_" + key, system = "e_sys_" + key, machine = "e_host_" + host.toLowerCase()
    if (host === "Claypost") for (const id of [machine, system, service, service + "_read", "e_store_" + store]) seller.add(id)
    entity(system, "system", name, "Manage " + record)
    entity(service, "service", name + " worker", "Record " + record, key)
    entity(service + "_read", "service", name + " lookup", "Read " + record, key + "-read")
    lines.push("end")
    entity(machine, "host cluster", host, aircraft ? "Run plant services" : "Run book services")
    entity("e_store_" + store, "store database", store, "Keep " + record)
    rel("run-" + key, "runsOn", service, machine)
    rel("lookup-" + key, "runsOn", service + "_read", machine)
    rel("read-" + key, "accesses", service + "_read", "e_store_" + store, "read")
    if (shared(store)) {
      rels.push("%% @dl edge write-"+key+" accesses", evidence, "%% @dl mode write",
        service+' -->|"writes"| e_store_'+store)
    } else if (!["Ratebloom","Vowbirch","Payoutfern","Driftabacus"].includes(name))
      rel("write-" + key, "accesses", service, "e_store_" + store, "write")
  }
  if (aircraft) rel("use-review", "uses", "e_actor_owner", "e_sys_rivetloch")
  else rel("use-bridge", "uses", "e_actor_owner", "e_sys_loftbridge")
  for (const [key, [from, to, payload]] of Object.entries(handoffs)) {
    const api = "e_api_" + key
    if (applications[from][0] === "Claypost") seller.add(api)
    entity(api, "api http", payload + " to " + to, "Deliver " + payload)
    rel("provide-" + key, "providesApi", "e_svc_" + from.toLowerCase() + "_read", api)
    rels.push("%% @dl edge consume-" + key + " consumesApi", evidence,
      "e_svc_" + to.toLowerCase() + " -->|\"calls\"| " + api)
  }
  for (const id of ids) if (!id.startsWith("e_actor_")) {
    const owner = seller.has(id) ? "e_actor_seller" : "e_actor_buyer"
    rel("own-" + id.slice(2).replaceAll("_", "-"), "ownedBy", id, owner)
    if (/^e_(host|svc)_/.test(id)) rel("run-by-" + id.slice(2).replaceAll("_", "-"), "operatedBy", id, owner)
  }
  return [...lines, ...rels, aircraft ? "%% @dl view plant archi-deployment" : "%% @dl view transfer archi-deployment", ...[...ids].map(id => "%% @dl draw " + id), ""].join("\n")
}
