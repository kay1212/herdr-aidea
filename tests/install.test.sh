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
no_writes() { ! grep -qE '^(write|remove|rmdir|keys)' "$TMP/out"; }
out_lacks() { ! grep -q -- "$1" "$TMP/out"; }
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
  [ "$(jq -S -c '."mod:aidea"' "$home/keys.json")" = "$(jq -S -c '."mod:aidea"' "$ROOT/keys.json")" ] || return 1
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
  check "all tracked files installed" all_files_installed
  check "repo keys merged" repo_keys_merged
  check "cmd-q kept" key_is '.global."cmd-q"' '"app.quit"'
  check "cmd-w kept" key_is '.global."cmd-w"' '"tab.close"'
  check "24 mod:aidea keys" key_is '."mod:aidea" | length' 24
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
  mkdir -p "$home/mods/aidea"
  echo "types" > "$home/mods/aidea/gpui-kit.d.ts"
  echo "cfg" > "$home/mods/aidea/jsconfig.json"
  cp "$home/mods/aidea/gpui-kit.d.ts" "$TMP/dts"
  cp "$home/mods/aidea/jsconfig.json" "$TMP/jsc"
  run
  check "exit 0" code_is 0
  check "d.ts untouched" same "$TMP/dts" "$home/mods/aidea/gpui-kit.d.ts"
  check "jsconfig untouched" same "$TMP/jsc" "$home/mods/aidea/jsconfig.json"
}

first_run_identical_home() {
  new_home
  local f
  for f in "${FILES[@]}"; do
    mkdir -p "$home/$(dirname "$f")"
    cp "$ROOT/$f" "$home/$f"
  done
  jq --slurpfile r "$ROOT/keys.json" '.global += $r[0].global | ."mod:aidea" = $r[0]."mod:aidea"' "$home/keys.json" > "$TMP/k" && mv "$TMP/k" "$home/keys.json"
  run
  check "exit 0" code_is 0
  check "no write lines" no_writes
}

drift_in_mod_file() {
  new_home
  run
  echo "// edited in herdr" >> "$home/mods/aidea/lib.js"
  cp "$home/mods/aidea/lib.js" "$TMP/edited"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/aidea/lib.js'
  check "edited file kept" same "$TMP/edited" "$home/mods/aidea/lib.js"
}

drift_first_run() {
  new_home
  mkdir -p "$home/mods/aidea"
  echo "something else" > "$home/mods/aidea/lib.js"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/aidea/lib.js'
  check "nothing else installed" missing "$home/mods/aidea/editor.js"
}

drift_in_mod_section_keys() {
  new_home
  run
  jq '."mod:aidea"."cmd-s" = "aidea.close"' "$home/keys.json" > "$TMP/k" && mv "$TMP/k" "$home/keys.json"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mod:aidea'
  check "edited key kept" key_is '."mod:aidea"."cmd-s"' '"aidea.close"'
}

global_key_conflict() {
  new_home home '{"global":{"cmd-q":"app.quit","cmd-o":"other.thing"}}'
  run
  check "exit 2" code_is 2
  check "reports conflict" err_has '^conflict.*cmd-o'
  check "no mod files written" missing "$home/mods/aidea"
  check "key kept" key_is '.global."cmd-o"' '"other.thing"'
}

force_overwrites() {
  new_home
  run
  echo "// edited in herdr" >> "$home/mods/aidea/lib.js"
  run --force
  check "exit 0" code_is 0
  check "file restored" same "$ROOT/mods/aidea/lib.js" "$home/mods/aidea/lib.js"
}

dry_run_changes_nothing() {
  new_home
  cp "$home/keys.json" "$TMP/before"
  run --dry-run
  check "exit 0" code_is 0
  check "prints write lines" out_has '^write mods/aidea/editor.js'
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
  check "all tracked files installed" all_files_installed
  check "repo keys merged" repo_keys_merged
}

no_sections() {
  new_home home '{}'
  run
  check "exit 0" code_is 0
  check "7 global keys" key_is '.global | length' 7
  check "24 mod:aidea keys" key_is '."mod:aidea" | length' 24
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
  echo "old" > "$home/mods/aidea/old.js"
  echo "$(shasum -a 256 "$home/mods/aidea/old.js" | cut -d' ' -f1)  mods/aidea/old.js" >> "$(state_dir "$home")/files.sha256"
  run
  check "exit 0" code_is 0
  check "prints remove" out_has '^remove mods/aidea/old.js'
  check "file removed" missing "$home/mods/aidea/old.js"
  check "dir with tracked files kept" exists "$home/mods/aidea/lib.js"
  check "no rmdir line" out_lacks '^rmdir'
}

keeps_changed_dropped_file() {
  new_home
  run
  echo "old but edited" > "$home/mods/aidea/old.js"
  echo "0000000000000000000000000000000000000000000000000000000000000000  mods/aidea/old.js" >> "$(state_dir "$home")/files.sha256"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/aidea/old.js'
  check "file kept" exists "$home/mods/aidea/old.js"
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
  rm "$clone/mods/aidea/search.js"
  new_home
  HERDR_APP_HOME="$home" bash "$clone/scripts/install.sh" --no-check > "$TMP/out" 2> "$TMP/err"
  code=$?
  check "exit 1" code_is 1
  check "names the file" err_has 'mods/aidea/search.js'
  check "nothing installed" missing "$home/mods"
}

record_old_section() {
  local st
  st=$(state_dir "$home")
  jq '."mod:old-mod" = {"cmd-k":"old-mod.go"}' "$st/keys.json" > "$TMP/k" && mv "$TMP/k" "$st/keys.json"
  jq --arg v "$1" '."mod:old-mod" = {"cmd-k":$v}' "$home/keys.json" > "$TMP/k" && mv "$TMP/k" "$home/keys.json"
}

drops_section_gone_from_repo() {
  new_home
  run
  record_old_section old-mod.go
  run
  check "exit 0" code_is 0
  check "prints keys line" out_has '^keys'
  check "old section removed" key_is '."mod:old-mod"' 'null'
  check "repo keys still merged" repo_keys_merged
  check "terminal section kept" key_is '.terminal' '{"cmd-f":"terminal.search"}'
}

drift_in_dropped_section() {
  new_home
  run
  record_old_section edited.by.user
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mod:old-mod'
  check "edited section kept" key_is '."mod:old-mod"."cmd-k"' '"edited.by.user"'
}

force_drops_edited_section() {
  new_home
  run
  record_old_section edited.by.user
  run --force
  check "exit 0" code_is 0
  check "old section removed" key_is '."mod:old-mod"' 'null'
}

any_section_name() {
  local clone="$TMP/clone-$RANDOM"
  git clone -q "$ROOT" "$clone"
  cp "$INSTALL" "$clone/scripts/install.sh"
  jq 'to_entries | map(if .key == "global" then . else .key = "mod:other-name" end) | from_entries' \
    "$ROOT/keys.json" > "$clone/keys.json"
  new_home
  HERDR_APP_HOME="$home" bash "$clone/scripts/install.sh" --no-check > "$TMP/out" 2> "$TMP/err"
  code=$?
  check "exit 0" code_is 0
  check "24 keys under the other name" key_is '."mod:other-name" | length' 24
  jq '."mod:other-name"."cmd-s" = "edited.by.user"' "$home/keys.json" > "$TMP/k" && mv "$TMP/k" "$home/keys.json"
  HERDR_APP_HOME="$home" bash "$clone/scripts/install.sh" --no-check > "$TMP/out" 2> "$TMP/err"
  code=$?
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mod:other-name'
  check "edited key kept" key_is '."mod:other-name"."cmd-s"' '"edited.by.user"'
}

record_old_mod() {
  mkdir -p "$home/mods/old-mod"
  echo "old" > "$home/mods/old-mod/main.js"
  echo "$(shasum -a 256 "$home/mods/old-mod/main.js" | cut -d' ' -f1)  mods/old-mod/main.js" >> "$(state_dir "$home")/files.sha256"
  echo "types" > "$home/mods/old-mod/gpui-kit.d.ts"
  echo "cfg" > "$home/mods/old-mod/jsconfig.json"
}

removes_emptied_mod_dir() {
  new_home
  run
  record_old_mod
  echo "finder" > "$home/mods/old-mod/.DS_Store"
  run
  check "exit 0" code_is 0
  check "prints rmdir" out_has '^rmdir mods/old-mod$'
  check "dir removed" missing "$home/mods/old-mod"
  run
  check "second run exit 0" code_is 0
  check "second run writes nothing" no_writes
}

dry_run_lists_rmdir() {
  new_home
  run
  record_old_mod
  run --dry-run
  check "exit 0" code_is 0
  check "prints rmdir" out_has '^rmdir mods/old-mod$'
  check "old file still there" exists "$home/mods/old-mod/main.js"
  check "app file still there" exists "$home/mods/old-mod/jsconfig.json"
}

keeps_dir_with_user_file() {
  new_home
  run
  record_old_mod
  echo "mine" > "$home/mods/old-mod/notes.txt"
  run
  check "exit 0" code_is 0
  check "prints keep" out_has '^keep mods/old-mod '
  check "no rmdir line" out_lacks '^rmdir'
  check "user file kept" exists "$home/mods/old-mod/notes.txt"
  check "app file kept" exists "$home/mods/old-mod/jsconfig.json"
  check "old file removed" missing "$home/mods/old-mod/main.js"
}

keeps_dir_with_hidden_file() {
  new_home
  run
  record_old_mod
  echo "secret" > "$home/mods/old-mod/.env"
  run
  check "exit 0" code_is 0
  check "prints keep" out_has '^keep mods/old-mod '
  check "hidden file kept" exists "$home/mods/old-mod/.env"
}

keeps_dir_with_subdir() {
  new_home
  run
  record_old_mod
  mkdir "$home/mods/old-mod/sub"
  run
  check "exit 0" code_is 0
  check "prints keep" out_has '^keep mods/old-mod '
  check "subdir kept" exists "$home/mods/old-mod/sub"
}

drift_in_dropped_mod_file() {
  new_home
  run
  record_old_mod
  echo "edited" >> "$home/mods/old-mod/main.js"
  run
  check "exit 2" code_is 2
  check "reports drift" err_has '^drift.*mods/old-mod/main.js'
  check "no keep line" out_lacks '^keep'
  check "edited file kept" exists "$home/mods/old-mod/main.js"
  run --force
  check "forced exit 0" code_is 0
  check "dir removed when forced" missing "$home/mods/old-mod"
}

stale_record_removes_dir() {
  new_home
  run
  record_old_mod
  rm "$home/mods/old-mod/main.js"
  run
  check "exit 0" code_is 0
  check "prints rmdir" out_has '^rmdir mods/old-mod$'
  check "dir removed" missing "$home/mods/old-mod"
}

for name in fresh_install second_run_writes_nothing keeps_app_written_files first_run_identical_home \
  drift_in_mod_file drift_first_run drift_in_mod_section_keys global_key_conflict force_overwrites \
  dry_run_changes_nothing invalid_keys_json home_with_space no_sections missing_home \
  removes_dropped_file keeps_changed_dropped_file empty_home_var_refused missing_tracked_file \
  drops_section_gone_from_repo drift_in_dropped_section force_drops_edited_section any_section_name \
  removes_emptied_mod_dir dry_run_lists_rmdir keeps_dir_with_user_file keeps_dir_with_hidden_file \
  keeps_dir_with_subdir drift_in_dropped_mod_file stale_record_removes_dir; do
  t "$name"
done

for s in ${STATES[@]+"${STATES[@]}"}; do rm -rf "$s"; done
rm -rf "$TMP"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
