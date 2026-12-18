import assert from "node:assert/strict"

type Field = { name: string, type: string, pk: boolean, nullable: boolean, fk: null | { class: string, field: string } }
type End = { class: string, role: string, cardinality: string }
const subjectAreas = ["party", "product", "policy", "billing", "claims", "distribution", "portfolio-transfer"] as const
export type SubjectArea = typeof subjectAreas[number]
type Entity = { name: string, fields: Field[] }
type Model<T> = {
  id: string, container: string, classes: T[],
  relations: { name: string, roleLabel: string, from: End, to: End }[]
}
export type SeedScene = Model<Entity>
export type Scene = Model<Entity & { subjectArea: SubjectArea }>

const unique = ["Policy.quoteId", "PolicyVersion.previousVersionId", "TransferItem.targetVersionId", "JournalEntry.reversalOfId"]
const required = ["ProductCoverage.productId", "PolicyVersion.policyId", "PolicyRole.versionId",
  "Coverage.versionId", "InvoiceLine.invoiceId", "TransferItem.transferId"]

function shape(record: object, keys: string) {
  assert.deepEqual(Object.keys(record).sort(), keys.split(" ").sort())
  for (const value of Object.values(record)) if (typeof value === "string") assert(value.trim(), "blank name or role")
}
export function validateScene(scene: SeedScene | Scene, root = "Party") {
  shape(scene, "id container classes relations")
  const classes = new Map(scene.classes.map(c => [c.name, c]))
  assert.equal(classes.size, scene.classes.length)
  const anchors = new Map<string, Field>()
  const hasAreas = scene.classes.some(c => Object.hasOwn(c, "subjectArea"))
  for (const entity of classes.values()) {
    const { name, fields } = entity
    shape(entity, hasAreas ? "name fields subjectArea" : "name fields")
    if ("subjectArea" in entity) assert(subjectAreas.some(area => area === entity.subjectArea), "invalid subject area")
    assert(fields.length >= 8 && fields.length <= 17, "field limit")
    assert.equal(new Set(fields.map(f => f.name)).size, fields.length)
    assert.equal(fields.filter(f => f.pk).length, 1)
    assert(fields.some(f => /^enum\(.+,.+\)$/.test(f.type)), "enum required")
    for (const f of fields) {
      shape(f, "name type pk fk nullable")
      assert(typeof f.type === "string" && typeof f.name === "string")
      assert(typeof f.pk === "boolean" && typeof f.nullable === "boolean" && !(f.pk && f.nullable))
      if (f.type.startsWith("enum(")) {
        const options = f.type.slice(5, -1).split(",")
        assert(options.every(Boolean) && options.length === new Set(options).size)
      }
      if (f.fk === null) continue
      shape(f.fk, "class field")
      const target = classes.get(f.fk.class)?.fields.find(t => t.name === f.fk!.field)
      assert(target?.pk && target.type === f.type, "invalid FK target")
      anchors.set(name + "." + f.name, f)
    }
  }
  assert.equal(new Set(scene.relations.map(r => r.name)).size, scene.relations.length)
  for (const r of scene.relations) {
    shape(r, "name roleLabel from to")
    const { from, to } = r
    for (const end of [from, to]) {
      assert(end.role?.trim(), "missing endpoint role")
      shape(end, "class role cardinality")
    }
    const key = from.class + "." + from.role
    const field = anchors.get(key)
    assert(field?.fk?.class === to.class && field.fk.field === to.role, "wrong anchor " + key)
    assert.equal(to.cardinality, field.nullable ? "0..1" : "1", "target anchor " + key)
    const reverse = field.pk || unique.includes(key) ? "0..1" : required.includes(key) ? "1..n" : "0..n"
    assert.equal(from.cardinality, reverse, "source anchor " + key)
    anchors.delete(key)
  }
  assert.equal(anchors.size, 0, "missing FK anchor")
  const seen = new Set([root])
  for (const key of seen) for (const { from, to } of scene.relations) {
    if (key === from.class) seen.add(to.class)
    if (key === to.class) seen.add(from.class)
  }
  assert.equal(seen.size, classes.size, "orphan entity")
}

export function corePolicy(scene: Scene) {
  const ids = new Set(["PolicyRole"])
  for (const key of ids) for (const f of scene.classes.find(c => c.name === key)!.fields) if (f.fk) ids.add(f.fk.class)
  const core = { ...scene, id: scene.id + "-core-policy", classes: scene.classes.filter(c => ids.has(c.name)),
    relations: scene.relations.filter(r => ids.has(r.from.class)) }
  validateScene(core)
  assert(ids.size >= 10 && ids.size <= 15)
  return core
}

export function erdProfile(scene: SeedScene, fingerprint: string, revision: string,
                           prefix = "b.", entry = "insurer-logical-model.erd.json") {
  return {
    format: "engram.erd-profile/0.1.0",
    source: { entry, fingerprint, documentId: scene.id, revision },
    entities: scene.classes.map(({ name, fields }) => ({
      entity: prefix + "data." + name, name, columns: fields.map(f => ({
        column: prefix + "data." + name + "." + f.name, name: f.name, datatype: f.type, nullable: f.nullable,
      })), keys: [{ key: "pk", primary: true, columns: [prefix + "data." + name + "." + fields.find(f => f.pk)!.name] }],
    })),
    foreignKeys: scene.relations.map(({ name, from, to }) => ({
      foreignKey: prefix + "fk." + from.class + "." + from.role, name,
      from: { entity: prefix + "data." + from.class, columns: [prefix + "data." + from.class + "." + from.role] },
      to: { entity: prefix + "data." + to.class, key: "pk" },
    })),
  }
}
