import assert from "node:assert/strict"
import { startGraph, type Systems } from "../insurer/graph.js"
import type { SeedScene } from "../insurer/schema.js"
import { schema, type Records } from "./schema.js"
import { trace } from "./trace.js"
import type { Run } from "./run.js"
import type { Case } from "../insurer/evaluate.js"

type Step = [string,string,string,string,string]
type Thread = { label:string, trigger:string, capabilities:Record<string,[string,string,string,...Step[]]> }
export type Landscape = Omit<Systems,"handoffs"> & {
  functions:Record<string,string>, handoffs:Record<string,[string,string,string,string,string,string]>
}
const appId = (name:string) => "a.app."+name.toLowerCase()
const infra = "systems.json"

export function graph(scene:SeedScene, records:Records, threads:Record<string,Thread>, systems:Landscape,
                      run:Run, cases:Case[]) {
  const model = startGraph(scene,schema,"a.")
  const { nodes, edges, add, link } = model
  for (const [group,type] of [["drivers","Driver"],["goals","Goal"],["constraints","Constraint"],["routes","GatewayQueue"]] as const)
    for (const [key,label] of Object.entries(systems[group])) add(type,"a."+type.toLowerCase()+"."+key,label,infra)
  for (const [name,[host,store]] of Object.entries(systems.applications)) {
    const app = add("Component",appId(name),name,infra,{ lifecycle:"current", owner:run.builder,
      function:systems.functions[name], supplier:name === "Pinfen" ? "Cynvorr" : undefined })
    const machine = add("Host","a.host."+host.toLowerCase(),host,infra,{ site:run.plant })
    const database = add("Store","a.store."+store,store,infra)
    for (const mode of ["read","write"]) {
      const service = add("Service",app+"."+mode,name+" "+mode,infra,{ runtime:name+" worker" })
      link(app,"owns",service)
      link(service,"runs_on",machine)
      link(service,"accesses",database)
      for (const [record,[writer]] of Object.entries(records))
        if (writer === name) link(service,mode+"s_record","a.data."+record)
    }
  }
  for (const [key,thread] of Object.entries(threads)) {
    const path = "promises.json#"+key
    const stream = add("Promise","a.promise."+key,thread.label,path)
    let prior = "", trigger = thread.trigger
    assert.equal(Object.keys(thread.capabilities).length,4)
    for (const [cap,[label,role,lead,...steps]] of Object.entries(thread.capabilities)) {
      assert(systems.roles[role] && systems.applications[lead] && steps.length === 3)
      const actor = add("Actor","a.role."+role,systems.roles[role],infra,systems.appointments[role])
      const capability = add("Capability","a.cap."+cap,label,path,{ lead:appId(lead) })
      link(stream,"owns",capability)
      link(actor,"owns",capability)
      for (const [code,action,read,write,exception] of steps) {
        const success = action+" completed"
        const proc = add("Process","a.proc."+code,action,path+"/"+cap,{
          trigger, role:actor, read:"a.data."+read, write:"a.data."+write, decision:action+" or refer", success, exception,
        })
        link(proc,"supports",capability)
        link(proc,"reads_record","a.data."+read)
        link(proc,"writes_record","a.data."+write)
        if (prior) link(prior,"precedes",proc)
        if (!["inspect","pay","buy","fit","receive"].includes(code)) link(proc,"uses",appId(records[write][0]))
        prior = proc
        trigger = success
      }
    }
  }
  for (const [key,contract] of Object.entries(systems.handoffs)) {
    const [from,to,payload,correlation,code,route] = contract
    const process = "a.proc."+code, via = "a.gatewayqueue."+route
    const { role,write,success } = nodes[process]
    assert.equal(records[String(write).slice(7)][0],from,"producer "+key)
    const message = add("MessageObject","a.msg."+payload,payload,infra)
    const [host,store] = systems.applications[from]
    const producer = appId(from)+".read", consumer = appId(to)+".write"
    const api = add("Interface","a.api."+key,payload+" to "+to,infra+"#handoffs/"+key,{
      producer, consumer, payload:message, process, via, actor:role, data:write, mode:"read",
      direction:"producer to consumer", trigger:success, correlation, runtime:from+" worker",
      host:"a.host."+host.toLowerCase(), store:"a.store."+store,
      failureOwner:["route","issue","measure","cost"].includes(key) ? "Quality lead" : nodes[String(role)].label,
      retry:"Replay once per key and refer a conflicting payload",
    })
    link(producer,"provides",api)
    link(consumer,"consumes",api)
    link(api,"carries",message)
    link(api,"via",via)
    if (!edges.some(e => e.source === appId(from) && e.target === message)) link(appId(from),"uses",message)
  }
  for (const [driver,goal,control,proc] of [
    ["safety","trace","proof","approve"],["cadence","fit","range","route"],["cost","once","retry","post"],
    ["cost","cash","match","match"],["trust","safe","hold","hold"],["trust","close","witness","ack"],
    ["safety","trace","stock","stop"],["safety","trace","history","maintain"],
  ]) {
    if (!edges.some(e => e.source === "a.driver."+driver && e.target === "a.goal."+goal))
      link("a.driver."+driver,"influences","a.goal."+goal)
    link("a.constraint."+control,"influences","a.proc."+proc)
    link("a.proc."+proc,"supports","a.goal."+goal)
  }
  for (const [from,to] of [["test","latch"],["pilotmeasure","model"],["inspect","reworkplant"],["hold","reinspect"]])
    link("a.proc."+from,"returns_to","a.proc."+to)
  trace(model,run)
  model.observations(cases)
  for (const e of edges) assert(nodes[e.source] && nodes[e.target],JSON.stringify(e))
  return { nodes,edges }
}
