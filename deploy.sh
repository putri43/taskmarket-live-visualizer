#!/bin/sh
# One-command deploy: fetch fresh data, commit, push to main.
# GitHub Pages serves main at https://putri43.github.io/taskmarket-live-visualizer/
set -e
cd "$(dirname "$0")"
node scripts/fetch-data.mjs
git add -A
git diff --cached --quiet && { echo "Nothing to deploy."; exit 0; }
git commit -m "deploy: refresh data $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git push origin main
echo "Deployed: https://putri43.github.io/taskmarket-live-visualizer/"
