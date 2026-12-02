#!/usr/bin/env bash
# Every case installs into a throwaway HERDR_APP_HOME with --no-check, so the real Herdr is never touched.
set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
INSTALL="$ROOT/scripts/install.sh"
TMP=$(mktemp -d)
BASE_KEYS='{"global":{"cmd-q":"app.quit","cmd-w":"tab.close"},"terminal":{"cmd-f":"terminal.search"}}'
FILES=()
while IFS= read -r f; do FILES+=("$f"); done < <(git -C "$ROOT" ls-files mods)

pass=0
fail=0
current=""
failed_current=0
STATES=()

state_dir() {
  local abs
  abs=$(cd "$1" && pwd -P)
  echo "$ROOT/.install-state/$(printf %s "$abs" | shasum -a 256 | cut -c1-12)"
}

new_home() {
  home="$TMP/${1:-home}-$RANDOM"
  mkdir -p "$home"
  printf '%s\n' "${2-$BASE_KEYS}" > "$home/keys.json"
  STATES+=("$(state_dir "$home")")
}

run() {
  HERDR_APP_HOME="$home" bash "$INSTALL" --no-check "$@" > "$TMP/out" 2> "$TMP/err"
  code=$?
}

check() {
  local label=$1
  shift
  if ! "$@"; then
    echo "  FAIL [$current] $label"
    failed_current=1
  fi
}

code_is() { [ "$code" -eq "$1" ]; }
no_writes() { ! grep -qE '^(write|remove|keys)' "$TMP/out"; }
out_has() { grep -q -- "$1" "$TMP/out"; }
err_has() { grep -q -- "$1" "$TMP/err"; }
missing() { [ ! -e "$1" ]; }
exists() { [ -e "$1" ]; }
same() { cmp -s "$1" "$2"; }
key_is() { [ "$(jq -c "$1" "$home/keys.json")" = "$2" ]; }
all_files_installed() {
  local f
  for f in "${FILES[@]}"; do cmp -s "$ROOT/$f" "$home/$f" || return 1; done
}
repo_keys_merged() {
  [ "$(jq -S -c '."mod:ide"' "$home/keys.json")" = "$(jq -S -c '."mod:ide"' "$ROOT/keys.json")" ] || return 1
  jq -e --slurpfile r "$ROOT/keys.json" '. as $h | $r[0].global | to_entries | all(.value == $h.global[.key])' "$home/keys.json" > /dev/null
}

t() {
  current=$1
  failed_current=0
  "$1"
  if [ "$failed_current" -eq 0 ]; then
    pass=$((pass + 1))
    echo "PASS $1"
  else
    fail=$((fail + 1))
    echo "FAIL $1 (exit $code)"
    sed 's/^/    err: /' "$TMP/err" | head -5
  fi
}

fresh_install() {
  new_home
  run
  check "exit 0" code_is 0
  check "all 14 files installed" all_files_installed
  check "repo keys merged" repo_keys_merged
  check "cmd-q kept" key_is '.global."cmd-q"' '"app.quit"'
  check "cmd-w kept" key_is '.global."cmd-w"' '"tab.close"'
  check "24 mod:ide keys" key_is '."mod:ide" | length' 24
  check "terminal section kept" key_is '.terminal' '{"cmd-f":"terminal.search"}'
  check "backup written" exists "$home/keys.json.bak"
}

second_run_writes_nothing() {
  new_home
  run
  run
  check "exit 0" code_is 0
  check "no write lines" no_writes
}

keeps_app_written_files() {
  new_home
  mkdir -p "$home/mods/ide"
  echo "types" > "$home/mods/ide/gpui-kit.d.ts"
  echo "cfg" > "$home/mods/ide/jsconfig.json"
  cp "$home/mods/ide/gpui-kit.d.ts" "$TMP/dts"
  cp "$home/mods/ide/jsconfig.json" "$TMP/jsc"
  run
  check "exit 0" code_is 0
  check "d.ts untouched" same "$TMP/dts" "$home/mods/ide/gpui-kit.d.ts"
  check "jsconfig untouched" same "$TMP/jsc" "$home/mods/ide/jsconfig.json"
}

first_run_identical_home() {
  new_home
  local f
  for f in "${FILES[@]}"; do
    mkdir -p "$home/$(dirname "$f")"
    cp "$ROOT/$f" "$home/$f"
  done
  jq --slurpfile r "$ROOT/keys.json" '.global += $r[0].global | ."mod:ide" = $r[0]."mod:ide"' "$home/keys.json" > "$TMP/k" && mv "$TMP/k" "$home/keys.json"
  run
  check "exit 0" code_is 0
  check "no write lines" no_writes
}

drift_in_mod_file() {
  new_home
  run
  echo "// edited in herdr" >> "$home/mods/ide/lib.js"
  cp "$home/mods/ide/lib.js" "$TMP/edited"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/ide/lib.js'
  check "edited file kept" same "$TMP/edited" "$home/mods/ide/lib.js"
}

drift_first_run() {
  new_home
  mkdir -p "$home/mods/ide"
  echo "something else" > "$home/mods/ide/lib.js"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/ide/lib.js'
  check "nothing else installed" missing "$home/mods/ide/editor.js"
}

drift_in_mod_ide_keys() {
  new_home
  run
  jq '."mod:ide"."cmd-s" = "ide.close"' "$home/keys.json" > "$TMP/k" && mv "$TMP/k" "$home/keys.json"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mod:ide'
  check "edited key kept" key_is '."mod:ide"."cmd-s"' '"ide.close"'
}

global_key_conflict() {
  new_home home '{"global":{"cmd-q":"app.quit","cmd-o":"other.thing"}}'
  run
  check "exit 2" code_is 2
  check "reports conflict" err_has '^conflict.*cmd-o'
  check "no mod files written" missing "$home/mods/ide"
  check "key kept" key_is '.global."cmd-o"' '"other.thing"'
}

force_overwrites() {
  new_home
  run
  echo "// edited in herdr" >> "$home/mods/ide/lib.js"
  run --force
  check "exit 0" code_is 0
  check "file restored" same "$ROOT/mods/ide/lib.js" "$home/mods/ide/lib.js"
}

dry_run_changes_nothing() {
  new_home
  cp "$home/keys.json" "$TMP/before"
  run --dry-run
  check "exit 0" code_is 0
  check "prints write lines" out_has '^write mods/ide/editor.js'
  check "prints keys line" out_has '^keys'
  check "no mods dir" missing "$home/mods"
  check "keys.json untouched" same "$TMP/before" "$home/keys.json"
  check "no state recorded" missing "$(state_dir "$home")"
}

invalid_keys_json() {
  new_home home '{'
  run
  check "exit 1" code_is 1
  check "no mods dir" missing "$home/mods"
}

home_with_space() {
  new_home "my home"
  run
  check "exit 0" code_is 0
  check "all 14 files installed" all_files_installed
  check "repo keys merged" repo_keys_merged
}

no_sections() {
  new_home home '{}'
  run
  check "exit 0" code_is 0
  check "6 global keys" key_is '.global | length' 6
  check "24 mod:ide keys" key_is '."mod:ide" | length' 24
}

missing_home() {
  home="$TMP/does-not-exist"
  run
  check "exit 1" code_is 1
  check "home not created" missing "$home"
}

removes_dropped_file() {
  new_home
  run
  echo "old" > "$home/mods/ide/old.js"
  echo "$(shasum -a 256 "$home/mods/ide/old.js" | cut -d' ' -f1)  mods/ide/old.js" >> "$(state_dir "$home")/files.sha256"
  run
  check "exit 0" code_is 0
  check "prints remove" out_has '^remove mods/ide/old.js'
  check "file removed" missing "$home/mods/ide/old.js"
}

keeps_changed_dropped_file() {
  new_home
  run
  echo "old but edited" > "$home/mods/ide/old.js"
  echo "0000000000000000000000000000000000000000000000000000000000000000  mods/ide/old.js" >> "$(state_dir "$home")/files.sha256"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/ide/old.js'
  check "file kept" exists "$home/mods/ide/old.js"
}

empty_home_var_refused() {
  # HOME points at a fake tree so a fallback to the default home could never reach the real Herdr.
  local fake="$TMP/fakehome-$RANDOM"
  mkdir -p "$fake/.config/herdr-app"
  printf '%s\n' "$BASE_KEYS" > "$fake/.config/herdr-app/keys.json"
  home="$fake/.config/herdr-app"
  STATES+=("$(state_dir "$home")")
  HOME="$fake" HERDR_APP_HOME="" bash "$INSTALL" --no-check > "$TMP/out" 2> "$TMP/err"
  code=$?
  check "exit 1" code_is 1
  check "default home not installed into" missing "$home/mods"
}

missing_tracked_file() {
  local clone="$TMP/clone-$RANDOM"
  git clone -q "$ROOT" "$clone"
  cp "$INSTALL" "$clone/scripts/install.sh"
  rm "$clone/mods/ide/search.js"
  new_home
  HERDR_APP_HOME="$home" bash "$clone/scripts/install.sh" --no-check > "$TMP/out" 2> "$TMP/err"
  code=$?
  check "exit 1" code_is 1
  check "names the file" err_has 'mods/ide/search.js'
  check "nothing installed" missing "$home/mods"
}

for name in fresh_install second_run_writes_nothing keeps_app_written_files first_run_identical_home \
  drift_in_mod_file drift_first_run drift_in_mod_ide_keys global_key_conflict force_overwrites \
  dry_run_changes_nothing invalid_keys_json home_with_space no_sections missing_home \
  removes_dropped_file keeps_changed_dropped_file empty_home_var_refused missing_tracked_file; do
  t "$name"
done

for s in ${STATES[@]+"${STATES[@]}"}; do rm -rf "$s"; done
rm -rf "$TMP"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
