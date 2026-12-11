#!/usr/bin/env bash
# The checks a branch is judged by. factory/bin/gate.mjs runs THIS copy (the one in the checkout
# that holds the factory) from the root of the tree under test, so a branch cannot edit its own exam.
#
# One line per check:  run <name> <command…>
# Every check runs even when an earlier one failed. QUICK=1 leaves out the slow ones; the
# builder's stop hook uses that. With PROGRESS=<file> each start and finish is also appended there,
# which is what the dashboard shows while the checks run.
set -u
failed=0
run() {
  local name=$1; shift
  local start=$SECONDS
  echo "::check $name"
  echo "::check $name" >> "${PROGRESS:-/dev/null}"
  "$@"
  local code=$?
  echo "::done $name exit=$code seconds=$((SECONDS - start))"
  echo "::done $name exit=$code seconds=$((SECONDS - start))" >> "${PROGRESS:-/dev/null}"
  [ "$code" -eq 0 ] || failed=1
}

run typecheck        yarn typecheck
run lint             yarn lint:check
run format           yarn format:check
run stylelint        yarn stylelint:check
run locales          yarn check:locales
run circular         yarn check:circular
run layers           yarn check:layers
run story-argtypes   yarn check:story-argtypes
if [ "${QUICK:-}" != 1 ]; then
  # The way CI runs them: the framework workspace, from its own folder. The flag stops Node 25+
  # from replacing jsdom's localStorage.
  run unit-tests     env NODE_OPTIONS=--no-experimental-webstorage yarn workspace @vc-shell/framework run test
fi
exit $failed
