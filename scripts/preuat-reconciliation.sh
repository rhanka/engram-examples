#!/usr/bin/env bash
# Track B pre-UAT for engram ontology studio --write.
#
# Starts the local studio in write mode on a loopback port, applies one
# add_relation patch through the HTTP API, and
# verifies the patch hits:
# - the authoritative decisions log (engram/reconciliation/decisions.jsonl)
# - the local audit log (.engram/ontology/reconciliation/applied-patches.jsonl)
# - the .engram/needs_update marker
#
# Re-uses the mock extraction + ontology produced by scripts/preuat-descriptions.sh
# (the mystery corpus exemplars: Sherlock Holmes, Dr. Watson, A Study in Scarlet).
#
# Run in a disposable copy with no decision history or pending state.
# The script tears down the studio process even on failure.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLI="${ENGRAM_CLI:-engram}"
PORT=38918
TOKEN="preuat-walk-token-do-not-publish"
DECISIONS_PATH="$REPO_ROOT/engram/reconciliation/decisions.jsonl"
AUDIT_PATH="$REPO_ROOT/.engram/ontology/reconciliation/applied-patches.jsonl"
NEEDS_UPDATE="$REPO_ROOT/.engram/needs_update"

cd "$REPO_ROOT"

if [ -s "$DECISIONS_PATH" ] || [ -e "$AUDIT_PATH" ] || [ -e "$NEEDS_UPDATE" ]; then
    echo "ERROR: run this fixture in a disposable copy with empty reconciliation state" >&2
    exit 1
fi

if ! command -v "$CLI" >/dev/null; then
    echo "ERROR: Engram CLI not found: $CLI (set ENGRAM_CLI)" >&2
    exit 1
fi

# Make sure the ontology artifacts exist; preuat-descriptions.sh seeds them.
if [ ! -f .engram/ontology/manifest.json ]; then
    echo "Running preuat-descriptions.sh to seed the ontology output..."
    ./scripts/preuat-descriptions.sh > /dev/null
fi

PROFILE_HASH=$(jq -r '.profile_hash' .engram/ontology/manifest.json)
GRAPH_HASH=$(jq -r '.graph_hash' .engram/ontology/manifest.json)

PATCH_PATH=".engram/scratch/preuat-walk-patch.json"
mkdir -p .engram/scratch
cat > "$PATCH_PATH" <<EOF
{
  "schema": "engram_ontology_patch_v1",
  "id": "preuat-walk-001",
  "operation": "add_relation",
  "status": "proposed",
  "profile_hash": "$PROFILE_HASH",
  "graph_hash": "$GRAPH_HASH",
  "target": {
    "relation_type": "assists",
    "source_id": "character_dr_watson",
    "target_id": "character_sherlock_holmes"
  },
  "evidence_refs": ["corpus/sherlock-holmes/a-study-in-scarlet/text.txt#ch1"],
  "reason": "Watson assists Holmes throughout A Study in Scarlet.",
  "author": "preuat",
  "created_at": "2026-05-14T00:00:00.000Z"
}
EOF

echo "Starting ontology studio --write on 127.0.0.1:$PORT (token=$TOKEN)..."
"$CLI" ontology studio \
    --config engram.yaml \
    --host 127.0.0.1 \
    --port "$PORT" \
    --write \
    --token "$TOKEN" \
    > .engram/scratch/studio.log 2>&1 &
STUDIO_PID=$!

cleanup() {
    if kill -0 "$STUDIO_PID" 2>/dev/null; then
        kill "$STUDIO_PID" 2>/dev/null || true
        wait "$STUDIO_PID" 2>/dev/null || true
    fi
    # Restore the empty decision log used by this fixture.
    : > "$DECISIONS_PATH"
    rm -f "$AUDIT_PATH" "$NEEDS_UPDATE"
}
trap cleanup EXIT

# Wait until the studio answers on the rebuild-status endpoint.
for _ in 1 2 3 4 5 6 7 8 9 10; do
    if curl -sf "http://127.0.0.1:$PORT/api/ontology/rebuild-status" > /dev/null 2>&1; then
        break
    fi
    sleep 0.5
done

# Step 1: validate without mutation.
VALIDATE=$(curl -sf -X POST \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary "@$PATCH_PATH" \
    "http://127.0.0.1:$PORT/api/ontology/patch/validate")
if [ "$(echo "$VALIDATE" | jq -r '.valid')" != "true" ]; then
    echo "FAIL: validate did not return valid=true" >&2
    echo "$VALIDATE" | jq . >&2 || true
    exit 1
fi

# Step 2: dry-run.
DRY_RUN=$(curl -sf -X POST \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary "@$PATCH_PATH" \
    "http://127.0.0.1:$PORT/api/ontology/patch/dry-run")
if [ "$(echo "$DRY_RUN" | jq -r '.dry_run')" != "true" ]; then
    echo "FAIL: dry-run did not return dry_run=true" >&2
    echo "$DRY_RUN" | jq . >&2 || true
    exit 1
fi
if [ -s "$DECISIONS_PATH" ]; then
    echo "FAIL: decisions log was modified by dry-run" >&2
    exit 1
fi

# Step 3: apply (writes to authoritative + audit + needs_update).
APPLY=$(curl -sf -X POST \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary "@$PATCH_PATH" \
    "http://127.0.0.1:$PORT/api/ontology/patch/apply")
if [ "$(echo "$APPLY" | jq -r '.valid')" != "true" ]; then
    echo "FAIL: apply returned valid=false" >&2
    echo "$APPLY" | jq . >&2 || true
    exit 1
fi
if [ "$(echo "$APPLY" | jq -r '.dry_run')" != "false" ]; then
    echo "FAIL: apply returned dry_run=true" >&2
    exit 1
fi

# Step 4: assert side effects on disk.
if [ ! -s "$DECISIONS_PATH" ]; then
    echo "FAIL: authoritative decisions log was not appended" >&2
    exit 1
fi
DECISION_ID=$(tail -n 1 "$DECISIONS_PATH" | jq -r '.id')
DECISION_STATUS=$(tail -n 1 "$DECISIONS_PATH" | jq -r '.status')
if [ "$DECISION_ID" != "preuat-walk-001" ] || [ "$DECISION_STATUS" != "applied" ]; then
    echo "FAIL: unexpected decision record (id=$DECISION_ID status=$DECISION_STATUS)" >&2
    exit 1
fi

if [ ! -s "$AUDIT_PATH" ]; then
    echo "FAIL: audit log was not written" >&2
    exit 1
fi

if [ ! -f "$NEEDS_UPDATE" ]; then
    echo "FAIL: .engram/needs_update marker missing after apply" >&2
    exit 1
fi

echo
echo "OK: studio --write end-to-end walk green."
echo "  Decision log:       $DECISIONS_PATH (last line id=$DECISION_ID status=$DECISION_STATUS)"
echo "  Audit log:          $AUDIT_PATH"
echo "  needs_update marker: $NEEDS_UPDATE"
