import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { digest, type Files } from "./insurer/contract.js"
import { fold } from "./insurer/distance.js"

type Threads = Record<string,{ capabilities:Record<string,[string,string,string,...string[][]]> }>

export function fingerprints(values:string[]) {
  const spans = new Set<string>()
  for (const value of values) {
    const words = value.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []
    if (words.length < 8) continue
    const normalized = words.map(fold)
    for (let i = 0; i+8 <= normalized.length; i++) spans.add(digest(normalized.slice(i,i+8).join(" ")))
  }
  return [...spans]
}

export function checkOriginality(threads:Threads, excluded:string[], values:string[] = []) {
  const denied = new Set(excluded), seen = new Set<string>()
  const spans = fingerprints(values)
  assert(!spans.some(hash => denied.has(hash)),"excluded span")
  let branches = 0
  for (const { capabilities } of Object.values(threads)) {
    for (const [,,, ...steps] of Object.values(capabilities)) {
      const labels = steps.map(step => fold(step[1]))
      // Match a renamed parent and any two surviving actions in order.
      const signatures = [labels,...labels.map((_,i) => labels.filter((_,j) => i !== j))]
      for (const sequence of signatures) {
        const key = digest(sequence.join("|"))
        assert(!seen.has(key) && !denied.has(key),"excluded or repeated sibling list")
        seen.add(key)
      }
      branches++
    }
  }
  return { branches, spans:spans.length }
}

function prose(value:unknown):string[] {
  if (typeof value === "string") return value.includes(" ") ? [value] : []
  return value && typeof value === "object" ? Object.values(value).flatMap(prose) : []
}

export function originality(seeds:Files) {
  const path = process.env.EXAMPLES_EXCLUSION_INDEX
  const exclusions:string[] = path ? JSON.parse(readFileSync(path,"utf8")) : []
  if (path) assert(Array.isArray(exclusions) && exclusions.length && exclusions.every(h => /^[a-f0-9]{64}$/.test(h)),
    "expected private exclusion hashes")
  const values = Object.values(seeds).flatMap(raw => prose(JSON.parse(raw)))
  return checkOriginality(JSON.parse(seeds["promises.json"]),exclusions,values)
}
