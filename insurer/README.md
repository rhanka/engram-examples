# Velquill Mutual

Start with [transfer review](release/views/transfer-review.json). At the start of 1 July 2044, Velquill moves seven policies from Clayhollow to Loftwater. Three workshops lack replacement consent. Two travelling kilns have no eligible replacement. Claybind must keep serving the five policies left behind and preserve the history for late losses.

Follow `b.item.tern` in [transfer.json](release/transfer.json) to see a hold. Then follow `b.item.wren` from version 4 to version 5. [Claims](release/claims.json) records a June transit theft reported after cutover and a July theft under different terms. All times use one fictional local clock. Effective intervals include the start and exclude the end. Amounts are integer hundredths of a glint.

## Build and score offline

Run from the repository root with Node 22.22.1 and the repository's development dependencies already available.

```sh
nice -n 19 npm run insurer:build
nice -n 19 npm run insurer:evaluate
nice -n 19 node_modules/.bin/vitest run --maxWorkers=2 tests/insurer-*.test.ts
```

After compiling, `node dist/scripts/insurer.js build <directory>` writes another snapshot and prints the manifest SHA-256. Use an empty directory for comparisons. The generator accepts the exact seed paths and byte hashes in [inputs.json](inputs.json). For an intentional change, review the seed and update its hash before rebuilding. Arrays preserve authored field and process order. Object keys, named events and local version numbers provide stable identities.

Give a participant only one row from [cases.json](release/cases.json) at a time. Keep the two adjustment desk snapshots separate. The evaluator derives its reference predictions from the evidence before loading [gold/answers.json](gold/answers.json). To score another run, pass a JSON array of objects with `id`, `decision` and `selected` (an unordered array of IDs) to `node dist/scripts/insurer.js evaluate <file>`. A correct row requires the decision and complete offered set of selected IDs. Discovery counts true identity pairs in the supplied options. The consumer's candidate queue is a separate measurement. Approved process links appear only in evaluation output.

## Static contract

Pin [manifest.json](release/manifest.json) by its SHA-256. Format `loomyard/1` uses lowercase hexadecimal SHA-256 over exact UTF-8 file bytes, including the final LF. Resolve paths relative to the release directory. Load the entry view's file and its `requires` IDs from the file table. Check format, byte counts, digests and index references before showing the view. The build checks all views and budgets the gzip sizes of their dependencies, manifest and index. The site needs no service.

- [Full ERD](release/insurer-logical-model.erd.json) has 40 classes and 82 links. [Core policy](release/core-policy.erd.json) follows every reference from PolicyRole to a closed set of 15 classes. [Subject areas](release/subject-areas.json) uses the exact class name as the key for both scenes.
- [Index](release/index.json) joins stable keys to evidence, registry rows, graph IDs and diagram references. The field registry doubles as a data dictionary. The [ERD importer](release/erd-profile.json) preserves declaration order and named primary keys. Use the original scenes for roles and cardinalities.
- View assets provide a semantic document, a view with positioned occurrences, and a presentation block for diagram-core 0.8.0. The adapter in [contract.ts](../src/insurer/contract.ts) takes the consumer's source revision for a one-way pivot projection.
- For an Engram import, use an isolated copy including the hidden architecture file. Bind [engram.yaml](release/engram.yaml) to [extraction.json](release/extraction.json). Generate the candidate queue in the consumer's state directory under `ontology/reconciliation/candidates.json` and open Studio read-only. The public release contains no decision log.

See [provenance](PROVENANCE.md) and [licences](LICENSES.md).
