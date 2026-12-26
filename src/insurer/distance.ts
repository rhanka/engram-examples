import { readFileSync } from "node:fs"

export function fold(text: string) {
  return text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/[аα]/g, "a").replace(/[еε]/g, "e").replace(/[іι1]/g, "i").replace(/[оο0]/g, "o")
    .replace(/с/g, "c").replace(/[рρ]/g, "p").replace(/[хχ]/g, "x").replace(/у/g, "y")
}

function localTerms() {
  const path = process.env.EXAMPLES_DENY_LIST
  if (!path) return ["placeholder company", "sample customer", "replace this name"]
  const terms = readFileSync(path, "utf8").split(/\r?\n/).filter(s => fold(s))
  if (!terms.length) throw new Error("Empty private list")
  return terms
}

export function scan(files: Record<string, string>, terms = localTerms()) {
  const patterns = terms.map(fold).filter(Boolean)
  for (const [path, content] of Object.entries(files)) {
    const text = fold(path + " " + content)
    if (/\bwww\.|\+\d{1,3}\s*\(\d{2,4}\)\s*\d{3}[- ]\d{4}|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(content)) throw new Error("contact route in synthetic data")
    if (patterns.some(pattern => text.includes(pattern))) throw new Error("denied name in release or seed")
  }
}
