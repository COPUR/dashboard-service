#!/usr/bin/env bash
set -euo pipefail

SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DASHBOARD_REPO="$(cd "${SELF_DIR}/.." && pwd)"
CORE_REPO="${CORE_REPO_PATH:-${DASHBOARD_REPO}/../daily-news-agent}"
CORE_SCRIPT="${CORE_REPO}/scripts/run_with_dashboard_dev.sh"

if [ ! -x "${CORE_SCRIPT}" ]; then
  echo "Missing run script: ${CORE_SCRIPT}" >&2
  echo "Set CORE_REPO_PATH to your daily-news-agent path." >&2
  exit 1
fi

export DASHBOARD_REPO_PATH="${DASHBOARD_REPO}"
exec "${CORE_SCRIPT}"
