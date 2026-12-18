import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"
import { build, writeRelease } from "../src/insurer/build.js"
import { validateScene, type Scene } from "../src/insurer/schema.js"
import { verify, digest, scan, limits, checkLimits } from "../src/insurer/contract.js"

const files = build()
const allowed = ["party", "product", "policy", "billing", "claims", "distribution", "portfolio-transfer"]
function read<T>(path: string): T { return JSON.parse(files[path]) }

test.each(["insurer-logical-model.erd.json", "core-policy.erd.json"])(
  "%s carries a valid subjectArea matching the sidecar on every class", path => {
    const areas = read<Record<string, string>>("subject-areas.json")
    for (const { name, subjectArea } of read<Scene>(path).classes) {
      expect(allowed, name).toContain(subjectArea)
      expect(subjectArea, name).toBe(areas[name])
    }
  },
)

test("the full scene preserves the seed except for class subjectArea", () => {
  const path = "insurer-logical-model.erd.json"
  const full = read<Scene>(path)
  const classes = full.classes.map(({ subjectArea, ...entity }) => entity)
  expect(JSON.stringify({ ...full, classes }, null, 2) + "\n").toBe(readFileSync(join("insurer/seeds", path), "utf8"))
})

test("scene validation rejects partial or unknown subject areas", () => {
  const core = read<Scene>("core-policy.erd.json")
  const first = core.classes[0]
  const { subjectArea, ...unclassified } = first
  expect(() => validateScene({ ...core, classes: [unclassified, ...core.classes.slice(1)] })).toThrow(/subjectArea/)
  Object.assign(first, { subjectArea: "other" })
  expect(() => validateScene(core)).toThrow(/invalid subject area/)
})

test("measured reference and closed policy graph with sidecar coverage", () => {
  const full = read<Scene>("insurer-logical-model.erd.json")
  const core = read<Scene>("core-policy.erd.json")
  const areas = read<Record<string,string>>("subject-areas.json")
  expect(areas).toEqual(JSON.parse(readFileSync("insurer/seeds/subject-areas.json", "utf8")))
  expect(Object.keys(areas).sort()).toEqual(full.classes.map(c => c.name).sort())
  expect(new Set(Object.values(areas))).toEqual(new Set(allowed))
  for (const scene of [full, core]) {
    validateScene(scene)
    expect(Object.keys(scene).sort()).toEqual(["classes", "container", "id", "relations"])
    for (const entity of scene.classes) {
      expect(full.classes).toContainEqual(entity)
      for (const field of entity.fields) if (field.fk) {
        const target = scene.classes.find(c => c.name === field.fk!.class)
        expect(target?.fields.find(f => f.pk)?.name).toBe(field.fk.field)
      }
    }
  }
  expect(core.classes).toHaveLength(15)
  expect(core.classes.some(c => c.name === "PolicyVersion")).toBe(true)
  const fields = full.classes.flatMap(c => c.fields)
  expect([full.classes.length, fields.length, full.relations.length,
    fields.filter(f => f.type.startsWith("enum(")).length, fields.filter(f => f.fk && f.nullable).length])
    .toEqual([40, 408, 82, 67, 25])
})

test("two clean outputs match every checked-in byte", () => {
  const root = mkdtempSync(".insurer-build-")
  function sums(dir: string) {
    return Object.fromEntries(readdirSync(dir, { recursive: true, encoding: "utf8", withFileTypes: true })
      .filter(f => f.isFile()).map(f => {
        const path = join(f.parentPath, f.name)
        return [path.slice(dir.length + 1), digest(readFileSync(path))]
      }))
  }
  try {
    for (const dir of ["one", "two"]) writeRelease(join(root, dir))
    expect(sums(join(root, "one"))).toEqual(sums(join(root, "two")))
    expect(sums(join(root, "one"))).toEqual(sums("insurer/release"))
  } finally { rmSync(root, { recursive: true }) }
})

test("verify complete static pin, release scan and caps", () => {
  scan(files)
  const metrics = verify(files)
  for (const [key, cap] of Object.entries(limits)) {
    expect(metrics[key as keyof typeof limits]).toBeLessThanOrEqual(cap)
    expect(() => checkLimits({ ...metrics, [key]: cap + 1 })).toThrow(key)
  }
  const manifest = JSON.parse(files["manifest.json"])
  expect(manifest.entryView).toBe("transfer-review")
  for (const patch of [{ format: "unknown" }, { entryView: "absent" }]) {
    expect(() => verify({ ...files, "manifest.json": JSON.stringify({ ...manifest, ...patch }) })).toThrow()
  }
  manifest.views[0].requires.push("absent")
  expect(() => verify({ ...files, "manifest.json": JSON.stringify(manifest) })).toThrow()
  expect(() => verify({ ...files, "index.json": files["index.json"].replace("Party", "Partz") })).toThrow()
})

test("Studio and importer preserve field keys and individual anchors", () => {
  const profile = JSON.parse(files["erd-profile.json"])
  const index = JSON.parse(files["index.json"])
  const graph = JSON.parse(files["extraction.json"])
  expect(profile.foreignKeys).toHaveLength(82)
  for (const { name, fields } of read<Scene>("insurer-logical-model.erd.json").classes) {
    const columns = profile.entities.find((e: { name: string }) => e.name === name).columns
    expect(columns.map((c: { name: string }) => c.name)).toEqual(fields.map(f => f.name))
    for (const field of fields) {
      const id = 'b.data.' + name + '.' + field.name
      expect(graph.nodes.find((n: { id: string }) => n.id === index[id].nodeId)?.registry_record_id).toBe(id)
    }
  }
})

test("release targets and review isolation", () => {
  const registry = (name: string) => JSON.parse(files["registry/" + name + ".json"])
  const counts = { driver: 4, goal: 7, constraint: 9, capabilities: 30, processes: 90, actor: 22,
    components: 18, service: 36, interface: 38, message_objects: 28, host: 9, store: 14, gatewayqueue: 7 }
  for (const [name, count] of Object.entries(counts)) expect(registry(name)).toHaveLength(count)
  const { views } = JSON.parse(files["manifest.json"])
  expect(["layered", "application", "data"].map(kind => views.filter((v: { kind: string }) => v.kind === kind).length))
    .toEqual([6, 4, 4])
  const gold = readFileSync("insurer/gold/answers.json", "utf8")
  scan({ "answers.json": gold })
  for (const { explanation } of JSON.parse(gold)) expect(Object.values(files).some(f => f.includes(explanation))).toBe(false)
  expect(Buffer.byteLength(gold) + verify(files).seedBytes).toBeLessThanOrEqual(limits.seedBytes)
})

test("open the pinned entry offline without claims, graph or answers", async () => {
  const { openView } = await import("../src/insurer/contract.js")
  const paths: string[] = []
  const pin = digest(files["manifest.json"])
  const entry = openView(path => { paths.push(path); return files[path] }, pin)
  expect(entry.view.focusId).toBe("b.data.TransferItem")
  expect(paths.sort()).toEqual(["cases.json", "index.json", "insurer-logical-model.erd.json",
    "manifest.json", "subject-areas.json", "transfer.json", "views/transfer-review.json"])
  expect(() => openView(path => files[path], "0".repeat(64))).toThrow(/pin/)
  expect(() => openView(path => path === "index.json" ? "{}" : files[path], pin)).toThrow()
})
