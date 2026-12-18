import assert from "node:assert/strict"
import type { Edge, RecordNode } from "./graph.js"

// The public examples have no runtime dependency on the DS. These are the
// wire types and presentation pin verified with diagram-core 0.8.0.
const types: Record<string, [string, string, number]> = {
  GatewayQueue: ["node","technology",3], ServiceCase: ["data-object","application",2],
  Change: ["data-object","application",2], Task: ["data-object","application",2],
  Driver: ["driver","motivation",0], Goal: ["goal","motivation",0], Constraint: ["constraint","motivation",0],
  Capability: ["capability","strategy",0], Actor: ["business-role","business",1],
  Process: ["business-process","business",1], Component: ["application-component","application",2],
  Service: ["application-service","application",2], Interface: ["application-interface","application",2],
  DataEntity: ["data-object","application",2], MessageObject: ["data-object","application",2],
  Host: ["node","technology",3], Store: ["artifact","technology",3],
}
const profile = "archimate@2"

function relationship(edge: Edge, sourceType: string) {
  if (edge.relation === "influences" && sourceType === "Driver") return "influence"
  if (edge.relation === "owns" && sourceType === "Component") return "assignment"
  if (edge.relation === "supports") return "realization"
  if (edge.relation === "precedes") return "triggering"
  if (["reads_record","writes_record","accesses","carries"].includes(edge.relation)) return "access"
  return "association"
}
export function diagram(id: string, nodes: RecordNode[], edges: (Edge & {anchor?: string})[]) {
  const documentId = "document:" + id
  const occ = (key: string) => "occurrence:" + id + "." + key
  const entities: Record<string,object> = {}, relations: Record<string,object> = {}
  const entityOccurrences: Record<string,object> = {}, relationOccurrences: Record<string,object> = {}
  const cards: Record<string,object> = {}
  const slots = [0,0,0,0]
  for (const node of nodes) {
    const [type, layer, row] = types[node.type]
    const slot = slots[row]++
    const x = 260 * (slot % 5), y = 290 * row + 130 * Math.floor(slot / 5)
    const entity = "entity:" + node.id, occurrence = occ(node.id)
    entities[entity] = { id: entity, profile, type, attributes: {
      name: { kind: "text", value: node.label }, layer: { kind: "enum", value: layer },
    } }
    entityOccurrences[occurrence] = { id: occurrence, entity, geometry: { x, y, width: 230, height: 96 } }
    cards[occurrence] = { form: "card", text: { title: node.label } }
  }
  const connectors = edges.map(edge => {
    const source = nodes.find(n => n.id === edge.source)!
    const type = relationship(edge, source.type)
    const key = edge.anchor ?? [edge.source, edge.relation, edge.target].join(".")
    const relation = "relation:" + key, occurrence = occ(key)
    assert(!relations[relation], "duplicate connector " + key)
    const ends = [{ role: "source", key: edge.source }, { role: "target", key: edge.target }]
    const attributes = type === "access" ? { accessMode: { kind: "enum",
      value: edge.relation === "writes_record" || edge.source.endsWith(".write") ? "write" : "read" } } : {}
    relations[relation] = { id: relation, profile, type, attributes,
      endpoints: ends.map(e => ({ role: e.role, target: "entity:" + e.key })) }
    relationOccurrences[occurrence] = { id: occurrence, relation,
      endpoints: ends.map(e => ({ role: e.role, occurrence: occ(e.key) })) }
    return { occurrence, label: edge.relation.replaceAll("_", " "), style: edge.relation === "influences" ? "dashed" : "solid" }
  })
  return {
    document: { documentId, schemaVersion: { major: 1, minor: 1 }, revision: 0, profileRefs: [profile],
      typeDefinitions: {}, entities, relations, ports: {}, resources: {}, extensions: [] },
    view: { viewId: "view:" + id, semanticDocumentId: documentId, revision: 0, entityOccurrences, relationOccurrences,
      portOccurrences: {}, groups: {}, filters: [], presentation: { camera: { x: 0, y: 0, zoom: 1 } } },
    presentation: { contractPin: { id: "diagram-presentation", version: "1",
      contentDigest: "74dadb9c31fff7653ca31692d8db3cfea782baea8d9268a3c20982ea8ab0aeae" },
      entities: cards, legends: {}, categoryTokens: [] },
    legend: { solid: "Execution or access", dashed: "Influence", badge: "current" }, connectors,
  }
}
