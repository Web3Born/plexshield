#!/bin/sh
# Usage: sh scripts/push.sh <repo-name>
# Needs: git and gh (GitHub CLI), already logged in with `gh auth login`.
set -e
NAME="${1:-plexshield}"

command -v gh >/dev/null 2>&1 || { echo "Install GitHub CLI first: pkg install gh"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Log in first: gh auth login"; exit 1; }

[ -d .git ] || git init -b main
git add -A
git commit -m "PlexShield v0.1: check before you sign" || echo "Nothing new to commit"
gh repo create "$NAME" --public --source=. --remote=origin --push || git push -u origin main

echo ""
echo "Done. Next: import this repo on vercel.com to deploy it."
