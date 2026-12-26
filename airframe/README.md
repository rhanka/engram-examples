# Veyrill Nine

Ulvaryn Airframes builds a nine-seat island aircraft at Mosswick. Start with [the mechanic's report on 02](release/views/retrofit-review.json). Tirrow Shoal has taken custody of aircraft 01 and 02. Six more aircraft already have the same stop at the plant. Which work must move to the islands?

1. Follow `a.case.02` to the change chaired by Etra Nelven in [support](release/support.json). Look up each task and its witness. The two delivered aircraft need operator acknowledgements. The six plant repairs require a cell inspector.
2. In [production](release/production.json), follow `a.shipset.02` to the original fit and compare it with the replacement fit. The two drawing revisions have different hole offsets. Serial numbers 09 through 24 receive revision 7 from the start.
3. Follow the batch to [purchasing](release/purchasing.json). Nemmoric Works supplied ten Kest-4 fittings. Eight were installed and two remain blocked pending credit review. A separate short shipment stays quarantined with its invoice unpaid. Amounts are integer hundredths of a fictional glint.

The [six threads](release/promises.json) connect design, line preparation, procurement, assembly, delivery and support. Velltine controls the drawing in PLM, Cofferbay records orders and costs in ERP and Junthoist dispatches MES work. The [interface register](release/registry/interface.json) links each message to a process, record, actor, services and deployment. A disconnected station can replay a cached reading. A changed reading on the same attempt goes to the quality lead.

## Offline use

Use Node 22.22.1 with the repository's development dependencies available. From the repository root run the following commands.

```sh
export EXAMPLES_DENY_LIST="$PWD/.examples-deny-list"
nice -n 19 npm run examples:check
nice -n 19 npm run airframe:evaluate
nice -n 19 npm run examples:build -- .tmp/fresh-pair
```

The check compares both snapshots with a fresh generation, scores 21 cases and prints the [combined pin](../release-index.json). A build to an empty directory writes both trees, notices and index. The [release notes](../RELEASE.md) explain verification. Use `npm run airframe:build` for the aircraft alone. The paired index must be regenerated after a data change.

For a static entry, load the [manifest](release/manifest.json) and resolve the entry view's file and dependencies against its file table. The [key index](release/index.json) maps the same IDs to the graph, ERD and registries. For Engram, copy the complete release, including the hidden architecture file, into a separate directory. Use `engram.yaml` with `extraction.json` and the supplied `erd-profile.json`.

Show participants one [case](release/cases.json) at a time. After compilation, `node dist/scripts/examples.js evaluate predictions.json` scores a JSON array of objects with `id`, `decision` and an unordered `selected` array. The reference replay uses evidence alone. Keep [answers](gold/answers.json) separate until scoring.

See [provenance](PROVENANCE.md) and [licences](LICENSES.md).
