import assert from "node:assert/strict"
import { validateScene, type SeedScene } from "../insurer/schema.js"

export type Records = Record<string,[string,string,string]>
export const schema = "airframe-logical-model.erd.json"
export function logicalModel(records: Records): SeedScene {
  const relations: SeedScene["relations"] = []
  const classes = Object.entries(records).map(([name,[,states,attributes]]) => {
    const fields: SeedScene["classes"][number]["fields"] = [
      { name:"id", type:"string", pk:true, nullable:false, fk:null },
      { name:"status", type:"enum("+states+")", pk:false, nullable:false, fk:null },
    ]
    for (const column of attributes.split(" ")) {
      const [label,kind = "string"] = column.split(":")
      const fk = /^[A-Z]/.test(kind) ? { class:kind, field:"id" } : null
      const role = fk ? label+"Id" : label
      if (fk) relations.push({ name:name+"_"+role, roleLabel:"references "+kind,
        from:{ class:name, role, cardinality:"0..n" }, to:{ class:kind, role:"id", cardinality:"1" } })
      fields.push({ name:role, type:fk ? "string" : kind, pk:false, nullable:false, fk })
    }
    assert.equal(fields.length,9,name)
    return { name, fields }
  })
  assert.equal(classes.length,36)
  const scene = { id:"veyrill-nine", container:"Ulvaryn Airframes", classes, relations }
  validateScene(scene,"Requirement")
  return scene
}
