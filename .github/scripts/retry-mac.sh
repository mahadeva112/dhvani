#!/usr/bin/env bash
# Reruns the macOS part of the Latest release when no macOS machine came free.
#
#   GH_REPO=owner/name GH_TOKEN=... retry-mac.sh
#   DRY_RUN=1 ...            says what it would do, and does nothing
#   TAG=v1.6.30 ...          looks at that release instead of Latest
#
# Called every 20 minutes by .github/workflows/mac-retry.yml. GitHub cancels a
# job that no machine picks up within 15 minutes, and does not try it again.
#
# Only the Latest release is looked at: a newer version replaces an older one
# for every Mac user, so an older one without macOS files is left as it is.
# Only cancelled builds are rerun. A build that ran and failed would fail
# again, so that is left for a person to read.
set -euo pipefail

: "${GH_REPO:?}"
api="repos/$GH_REPO"

tag="${TAG:-$(gh api "$api/releases/latest" --jq .tag_name)}"
files=$(gh api "$api/releases/tags/$tag" --jq '.assets[].name')
if grep -qx 'latest-mac.yml' <<<"$files"; then
  echo "$tag has its macOS files. Nothing to do."
  exit 0
fi

run=$(gh api "$api/actions/workflows/release.yml/runs?branch=$tag&event=push&per_page=1" \
  --jq '.workflow_runs[] | [.id, .status, .run_attempt] | join(" ")')
if [ -z "$run" ]; then
  echo "::warning::$tag has no macOS files and no Release run to rerun."
  exit 0
fi
read -r id status attempt <<<"$run"
echo "$tag has no macOS files yet. Release run $id, attempt $attempt: $status."

if [ "$status" != completed ]; then
  echo "Still waiting for a machine, or building. Nothing to do."
  exit 0
fi

jobs=$(gh api "$api/actions/runs/$id/jobs?per_page=100" --jq '.jobs[] | [.conclusion, .name] | join(" ")')
echo "$jobs"

if grep -qE '^failure (macOS|Video tools darwin)' <<<"$jobs"; then
  echo "::warning::The macOS build of $tag ran and failed. Not rerun: see run $id."
  exit 0
fi
# Cancelled builds, or "Add macOS to the release" failing on an upload (it
# picks up where it stopped).
if ! grep -qE '^(cancelled (macOS|Video tools darwin)|(cancelled|failure) Add macOS)' <<<"$jobs"; then
  echo "::warning::$tag has no macOS files, but no macOS job to rerun: see run $id."
  exit 0
fi
# GitHub allows 50 reruns of one run.
if [ "$attempt" -gt 50 ]; then
  echo "::warning::$tag used all its reruns without getting a macOS machine."
  exit 0
fi

if [ -n "${DRY_RUN:-}" ]; then
  echo "Would rerun run $id."
  exit 0
fi
gh run rerun "$id" --failed --repo "$GH_REPO"
echo "Rerun: run $id, attempt $((attempt + 1))."
