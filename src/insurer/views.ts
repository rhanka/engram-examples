import { diagram } from "./diagram.js"
import assert from "node:assert/strict"
import type { Graph } from "./graph.js"
import type { SeedScene } from "./schema.js"

type Specs = Record<string, [string, string, string, string, string]>
export type Pin = { release: string, modelId: string, schemaDigest: string }
export type View = { id: string, title: string, kind: string, file: string, focusId: string, requires: string[] }

export function projectViews(graph: Graph, scene: SeedScene, specs: Specs, pin: Pin, prefix = "b.") {
  return Object.entries(specs).map(([id, [title, kind, focus, list, needs]]) => {
    const keys = [focus, ...list.split(" ")].map(k => prefix + k)
    const nodes = keys.map(key => graph.nodes[key])
    assert(nodes.every(Boolean) && new Set(keys).size === keys.length, id)
    const links = kind === "data" ? scene.relations.map(r => ({
      source: prefix + "data." + r.from.class, target: prefix + "data." + r.to.class,
      relation: r.roleLabel, anchor: prefix + "fk." + r.from.class + "." + r.from.role,
    })) : graph.edges
    const edges = links.filter(e => keys.includes(e.source) && keys.includes(e.target))
    assert(nodes.length <= 16 && edges.length <= 24, id+" exceeds view limits")
    const drillDown = nodes.map(n => ({ key: n.id, evidence: n.evidence }))
    const view: View = { id, title, kind, file: id, focusId: keys[0], requires: ["index", ...needs.split(" ")] }
    return { view, asset: { ...pin, focusId: keys[0], drillDown, ...diagram(id, nodes, edges) } }
  })
}
