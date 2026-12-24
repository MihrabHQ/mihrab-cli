#!/bin/sh
# The install line of the guide, against the newest release: put there, again over itself, and taken away.
set -eu
MIHRAB_DIR="${RUNNER_TEMP:-$(mktemp -d)}/bin"
export MIHRAB_DIR
sh install.sh
sh install.sh
"$MIHRAB_DIR/mihrab" --city Stockholm --plain
sh install.sh uninstall
test ! -e "$MIHRAB_DIR/mihrab"
