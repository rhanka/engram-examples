import assert from "node:assert/strict"
import type { Graph, RecordNode } from "./graph.js"
import type { SeedScene } from "./schema.js"

export type Emit = (id: string, path: string, purpose: string, value: unknown) => void
const names: Record<string,string> = {
  DataEntity: "data_entities", DataAttribute: "data_attributes", Capability: "capabilities",
  Process: "processes", Component: "components", ProductElement: "product_elements", MessageObject: "message_objects",
}
function registry(type: string) { return names[type] ?? type.toLowerCase() }
export const safe = (id: string) => id.normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "")

// Local references from the DS converter are projection details only.
const local = (text: string) => "x" + Array.from(text, c => c.codePointAt(0)!.toString(16)).join("-")
function diagramRef(id: string) {
  if (!id.match(/^[ab]\.data\./)) return "entity:" + id
  const [owner, field] = id.slice(7).split(".")
  return field ? "port:" + local(owner) + "." + local(field) : "entity:" + local(owner)
}

export function importer(graph: Graph, scene: SeedScene, core: SeedScene | null, emit: Emit, prefix = "b.") {
  // Keep unreviewed sources in separate registries even when their types match.
  const groups: Record<string, RecordNode[]> = {}
  const index: Record<string, object> = {}, ids = new Map<string, string>()
  const generated = new Set<string>()
  const nodes = Object.values(graph.nodes).map(n => {
    const group = (n.observed ? "source_" : "") + registry(n.type)
    const path = "registry/" + group + ".json"
    const id = "registry_" + group + "_" + safe(n.id)
    assert(!generated.has(id), "normalized registry collision")
    generated.add(id)
    ids.set(n.id, id)
    const records = groups[group] ??= []
    records.push(n)
    index[n.id] = { label: n.label, type: n.type, evidence: n.evidence, nodeId: id,
      registry: { path, id: n.id }, diagram: diagramRef(n.id) }
    const mark = n.sourceMark
    return { id, label: n.observed && mark ? mark : n.label, aliases: !n.observed && mark ? [mark] : [],
      source_location: n.evidence, confidence_score: 1, file_type: "document", source_file: path, node_type: n.type,
      registry_id: group, registry_record_id: n.id, status: n.observed ? "candidate" : "reference",
      evidence_refs: [n.evidence], citations: [{ source_file: path }], confidence: "EXTRACTED" }
  })
  for (const [i,r] of scene.relations.entries()) {
    const subset = core?.relations.findIndex(entry => entry.name === r.name) ?? -1
    const source = prefix + "data." + r.from.class + "." + r.from.role
    index[prefix + "fk." + r.from.class + "." + r.from.role] = {
      ...index[source], type: "ForeignKey", label: r.roleLabel, source,
      diagram: "relation:r." + String(i).padStart(4, "0") + "." + local(r.name),
      coreDiagram: subset < 0 ? undefined : "relation:r." + String(subset).padStart(4, "0") + "." + local(r.name),
      target: prefix + "data." + r.to.class + "." + r.to.role,
    }
  }
  emit("index", "index.json", "Shared keys and diagram references", index)
  const endpoints: Record<string, { source_types: string[], target_types: string[], requires_evidence: boolean,
    assertion_basis: string[] }> = {}
  const edges = graph.edges.map(({ source, relation, target }) => {
    const left = graph.nodes[source], right = graph.nodes[target]
    const spec = endpoints[relation] ??= { source_types: [], target_types: [], requires_evidence: false,
      assertion_basis: ["explicit_declaration"] }
    if (!spec.source_types.includes(left.type)) spec.source_types.push(left.type)
    if (!spec.target_types.includes(right.type)) spec.target_types.push(right.type)
    return { source: ids.get(source), target: ids.get(target), relation, confidence: "EXTRACTED",
      source_file: left.evidence.split("#")[0], citations: [{ source_file: left.evidence.split("#")[0] }],
      evidence_refs: [left.evidence], assertion_basis: "explicit_declaration" }
  })
  emit("extraction", "extraction.json", "Evidence graph", { nodes, edges, hyperedges: [], input_tokens: 0, output_tokens: 0 })
  const node_types: Record<string, object> = {}, registries: Record<string, object> = {}
  const paths = []
  for (const key of Object.keys(groups).sort()) {
    const type = groups[key][0].type
    const path = "registry/" + key + ".json"
    paths.push(path)
    emit("registry-" + key, path, type + " registry", groups[key])
    node_types[type] ??= { registry: key, source_backed: true, status_policy: "reference" }
    registries[key] = { source: key, id_column: "id", label_column: "label", node_type: type }
  }
  emit("profile", "profile.yaml", "Dataset ontology v1", {
    id: scene.id, version: 1, default_language: "en", node_types, relation_types: endpoints, registries,
    citation_policy: { minimum_granularity: "file", require_source_file: true, allow_bbox: false },
    hardening: { statuses: ["reference", "candidate", "validated", "superseded"], default_status: "reference", promotion_requires: [] },
    outputs: { ontology: { enabled: true, artifact_schema: "engram_ontology_outputs_v1",
      canonical_node_types: Object.keys(node_types), source_node_types: node_types.Observation ? ["Observation"] : [],
      occurrence_node_types: [], relation_exports: Object.keys(endpoints) } },
  })
  emit("config", "engram.yaml", "Local registry bindings", { version: 1, profile: { path: "profile.yaml" },
    inputs: { registries: paths, corpus: ["promises.json", "systems.json"] } })
}
