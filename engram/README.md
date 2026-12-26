# Engram Ontology UAT (project-owned)

This directory holds **project-owned** ontology configuration consumed by
[`engram.yaml`](../engram.yaml). The committed [`.engram/`](../.engram)
directory is the generated documentary UAT export; everything under this
directory remains the authoritative source the user maintains.

## Files

- `ontology-profile.yaml` — node types, relation types, status policy,
  evidence policy, inference policy and ontology output settings for the
  curated mystery UAT. The current profile models pack metadata (`Saga`,
  `Author`, optional `Translator`) plus structural `part_of` links and
  curated case/evidence/method details across selected Holmes, Lupin,
  Father Brown, Thorndyke, and Raffles works.
- `reconciliation/decisions.jsonl` — append-only authoritative decision
  log. Each new `engram_ontology_patch_v1` is
  appended here through `engram ontology patch apply --write`.

## Running the UAT locally

Run from the root of this repository.

```bash
npm run engram:deepen
engram profile validate --config engram.yaml
engram profile dataprep --config engram.yaml --all
engram profile ontology-output \
  --profile-state .engram/profile/profile-state.json \
  --input path/to/extraction.json \
  --out-dir .engram/ontology
engram ontology candidates \
  --profile-state .engram/profile/profile-state.json \
  --out .engram/ontology/reconciliation/candidates.json
```

The local studio (read-only by default) can be started with:

```bash
engram ontology studio --config engram.yaml --port 38917
```

## Conventions

- Generated files under `.engram/profile/profile-state.json`,
  `.engram/cache/`, `.engram/needs_update`, `.engram/branch.json`,
  `.engram/worktree.json` and `.engram/transcripts/` are runtime-local
  and are **not** committed (see top-level `.gitignore`).
- `decisions.jsonl` is append-only; do not edit it by hand. Patches go
  through `engram ontology patch apply` so validation and audit are
  enforced.
- This UAT must remain generic configuration, not Engram built-ins.
- `npm run engram:deepen` enriches the checked-in semantic extraction.
  Widening the selected texts still requires adding seed semantic nodes
  for the new corpus paths before rerunning the Engram export/profile
  steps.
