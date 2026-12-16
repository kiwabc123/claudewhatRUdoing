#!/usr/bin/env bash
# Starts Claude's office viewer.
#   ./office.sh                     Claude works in the current folder
#   ./office.sh ~/my-project        Claude works in that folder
#   ./office.sh ~/my-project --port 8766
here="$(cd "$(dirname "$0")" && pwd)"
py="$(command -v python3 || command -v python)"
if [ -z "$py" ]; then echo "Python 3 is needed: install it from https://www.python.org" >&2; exit 1; fi
if [ -n "$1" ] && [ -d "$1" ]; then
  dir="$1"; shift
  exec "$py" "$here/scripts/viewer.py" --cwd "$dir" "$@"
fi
exec "$py" "$here/scripts/viewer.py" "$@"
