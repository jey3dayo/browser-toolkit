#!/usr/bin/env bash

set -euo pipefail

write_docs_only() {
  printf 'docs-only=%s\n' "$1" >> "$GITHUB_OUTPUT"
}

use_full_checks() {
  echo "$1; running the full checks"
  write_docs_only false
  exit 0
}

if [[ -z "${GITHUB_OUTPUT:-}" ]]; then
  echo "GITHUB_OUTPUT is required" >&2
  exit 1
fi

case "${DETECT_EVENT_NAME:-}" in
  pull_request)
    base_sha="${DETECT_PULL_REQUEST_BASE_SHA:-}"
    head_sha="${GITHUB_SHA:-}"
    ;;
  merge_group)
    base_sha="${DETECT_MERGE_GROUP_BASE_SHA:-}"
    head_sha="${DETECT_MERGE_GROUP_HEAD_SHA:-}"
    ;;
  push)
    base_sha="${DETECT_PUSH_BEFORE_SHA:-}"
    head_sha="${GITHUB_SHA:-}"
    ;;
  *)
    use_full_checks "Unsupported event or manual run"
    ;;
esac

if [[ -z "$base_sha" || -z "$head_sha" || "$base_sha" =~ ^0+$ || "$head_sha" =~ ^0+$ ]]; then
  use_full_checks "Change range is missing or has a zero SHA"
fi

if git diff --quiet --no-renames "$base_sha" "$head_sha" 2>/dev/null; then
  use_full_checks "Change range is empty"
else
  diff_status=$?
  if [[ "$diff_status" -ne 1 ]]; then
    use_full_checks "Could not inspect the change range"
  fi
fi

if git diff --quiet --no-renames "$base_sha" "$head_sha" -- \
  . \
  ':(exclude,glob)docs/**' \
  ':(exclude,glob)**/*.md' 2>/dev/null; then
  write_docs_only true
  echo "Only docs/** and .md paths (including subdirectories) changed"
else
  diff_status=$?
  if [[ "$diff_status" -ne 1 ]]; then
    use_full_checks "Could not classify the change range"
  fi
  write_docs_only false
  echo "Non-documentation paths changed; running the full checks"
fi
