import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { writeRelease } from "../src/insurer/build.js"
import { evaluate, replay, type Case } from "../src/insurer/evaluate.js"

const [command, arg] = process.argv.slice(2)
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"))
if (command === "build") {
  console.log(writeRelease(arg ?? "insurer/release"))
} else {
  assert.equal(command, "evaluate")
  const cases: Case[] = read("insurer/release/cases.json")
  const predictions = arg ? read(arg) : cases.map(replay)
  const result = evaluate(read("insurer/gold/answers.json"), predictions, cases)
  console.log(JSON.stringify(result, null, 2))
  if (!arg) assert.equal(result.correct, 13)
}
