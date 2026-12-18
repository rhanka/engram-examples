import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { writeRelease } from "../src/airframe/build.js"
import { evaluate, replay, type Case } from "../src/insurer/evaluate.js"
import { compareSnapshots, paired, readPair, writePair } from "../src/paired.js"

const [command,arg] = process.argv.slice(2)
const read = (path:string) => JSON.parse(readFileSync(path,"utf8"))
if (command === "airframe") {
  console.log(writeRelease(arg ?? "airframe/release"))
} else if (command === "evaluate") {
  const cases:Case[] = read("airframe/release/cases.json")
  const predictions = arg ? read(arg) : cases.map(replay)
  const scores = evaluate(read("airframe/gold/answers.json"),predictions,cases)
  console.log(JSON.stringify(scores,null,2))
  if (!arg) assert.equal(scores.correct,8)
} else if (command === "build") {
  console.log(writePair(arg ?? "."))
} else {
  assert.equal(command,"check")
  const { files,...result } = paired()
  compareSnapshots(files,readPair(arg ?? "."))
  console.log(JSON.stringify(result,null,2))
}
