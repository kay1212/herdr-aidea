#!/usr/bin/env bash
# Copies this repo's mods and key bindings into the Herdr home. One-way: the repo is the source of truth.
set -euo pipefail

usage() {
  echo "usage: scripts/install.sh [--dry-run] [--force] [--no-check]" >&2
  exit 1
}

die() {
  echo "error: $*" >&2
  exit 1
}

dry_run=0
force=0
run_checks=1
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=1 ;;
    --force) force=1 ;;
    --no-check) run_checks=0 ;;
    *) usage ;;
  esac
done

command -v jq > /dev/null || die "jq is required"
command -v git > /dev/null || die "git is required"

root=$(cd "$(dirname "$0")/.." && pwd -P)
# An empty value is almost always a harness mistake; falling back would install into the live Herdr.
if [ -n "${HERDR_APP_HOME+set}" ] && [ -z "$HERDR_APP_HOME" ]; then
  die "HERDR_APP_HOME is set but empty"
fi
home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
[ -d "$home" ] || die "Herdr home not found: $home"
home=$(cd "$home" && pwd -P)

state="$root/.install-state/$(printf %s "$home" | shasum -a 256 | cut -c1-12)"
state_files="$state/files.sha256"
state_keys="$state/keys.json"
repo_keys="$root/keys.json"
home_keys="$home/keys.json"

sha() {
  shasum -a 256 "$1" | cut -d' ' -f1
}

recorded_sha() {
  [ -f "$state_files" ] || return 0
  awk -v p="$1" 'substr($0, 67) == p { print substr($0, 1, 64); exit }' "$state_files"
}

problems=0
problem() {
  echo "$*" >&2
  problems=$((problems + 1))
}

# --- keys.json must be readable before anything is decided, so a broken file never leaves mods half installed.
jq -e 'type == "object"' "$repo_keys" > /dev/null 2>&1 || die "repo keys.json is not a JSON object"
if [ -f "$home_keys" ]; then
  jq -e 'type == "object"' "$home_keys" > /dev/null 2>&1 || die "not a JSON object: $home_keys"
  home_keys_json=$(cat "$home_keys")
else
  home_keys_json='{}'
fi
if [ -f "$state_keys" ]; then
  state_keys_json=$(cat "$state_keys")
else
  state_keys_json='null'
fi

# --- mod files
sources=()
while IFS= read -r -d '' f; do
  sources+=("$f")
done < <(git -C "$root" ls-files -z mods)
[ "${#sources[@]}" -gt 0 ] || die "no tracked files under mods/"
for f in "${sources[@]}"; do
  [ -f "$root/$f" ] || die "tracked file is missing from the working tree: $f (restore it or git rm it)"
done

writes=()
removes=()
lines=()

for f in "${sources[@]}"; do
  target="$home/$f"
  if [ ! -e "$target" ]; then
    writes+=("$f")
    continue
  fi
  have=$(sha "$target")
  if [ "$have" = "$(sha "$root/$f")" ]; then
    lines+=("skip $f")
    continue
  fi
  was=$(recorded_sha "$f")
  if [ -n "$was" ] && [ "$have" = "$was" ]; then
    writes+=("$f")
  elif [ "$force" -eq 1 ]; then
    writes+=("$f")
  else
    problem "drift $f (changed in $home since the last install)"
  fi
done

if [ -f "$state_files" ]; then
  while IFS= read -r line; do
    f=${line:66}
    case "$f" in
      mods/*) ;;
      *) continue ;;
    esac
    case "$f" in
      *..*) continue ;;
    esac
    tracked=0
    for s in "${sources[@]}"; do
      if [ "$s" = "$f" ]; then
        tracked=1
        break
      fi
    done
    [ "$tracked" -eq 0 ] || continue
    target="$home/$f"
    [ -e "$target" ] || continue
    if [ "$(sha "$target")" = "${line:0:64}" ] || [ "$force" -eq 1 ]; then
      removes+=("$f")
    else
      problem "drift $f (dropped from the repo, but changed in $home since the last install)"
    fi
  done < "$state_files"
fi

# --- keys
plan=$(jq -n -c \
  --argjson h "$home_keys_json" \
  --argjson r "$(cat "$repo_keys")" \
  --argjson s "$state_keys_json" \
  --argjson force "$force" '
  def decide($hv; $rv; $sv):
    if $hv == $rv then "skip"
    elif $hv == null then "set"
    elif $sv != null and $hv == $sv then "set"
    elif $force == 1 then "set"
    else "problem" end;
  ($h.global // {}) as $hg | ($r.global // {}) as $rg | (($s // {}).global // {}) as $sg
  | ($s // {}) as $so
  | [$r | keys_unsorted[] | select(. != "global")] as $rsecs
  # A section the last install wrote and the repo no longer has. A null in the record means it was never written.
  | [$so | keys_unsorted[] | select(. != "global" and $r[.] == null and $so[.] != null and $h[.] != null)] as $gone
  | {
      sec_set: [$rsecs[] | select(decide($h[.]; $r[.]; $so[.]) == "set")],
      sec_drift: ([$rsecs[] | select(decide($h[.]; $r[.]; $so[.]) == "problem")]
        + [$gone[] | select($h[.] != $so[.] and $force != 1)]),
      sec_drop: [$gone[] | select($h[.] == $so[.] or $force == 1)],
      set: [$rg | keys_unsorted[] | select(decide($hg[.]; $rg[.]; $sg[.]) == "set")],
      conflict: [$rg | keys_unsorted[] | select(decide($hg[.]; $rg[.]; $sg[.]) == "problem")],
      drop: [$sg | keys_unsorted[] | select($rg[.] == null and $hg[.] != null and $hg[.] == $sg[.])],
      kept: [$sg | keys_unsorted[] | select($rg[.] == null and $hg[.] != null and $hg[.] != $sg[.])]
    }')

while IFS= read -r k; do
  [ -n "$k" ] || continue
  problem "drift $k (changed in $home_keys since the last install)"
done < <(jq -r '.sec_drift[]' <<< "$plan")
while IFS= read -r k; do
  [ -n "$k" ] || continue
  problem "conflict global $k (already bound to something else in $home_keys)"
done < <(jq -r '.conflict[]' <<< "$plan")
while IFS= read -r k; do
  [ -n "$k" ] || continue
  lines+=("skip global $k (no longer in the repo, but rebound in Herdr)")
done < <(jq -r '.kept[]' <<< "$plan")

if [ "$problems" -gt 0 ]; then
  echo "nothing was written; rerun with --force to overwrite" >&2
  exit 2
fi

new_keys_json=$(jq \
  --argjson r "$(cat "$repo_keys")" \
  --argjson p "$plan" '
  reduce $p.sec_set[] as $k (.; .[$k] = $r[$k])
  | reduce $p.sec_drop[] as $k (.; del(.[$k]))
  | reduce $p.set[] as $k (.; .global[$k] = $r.global[$k])
  | reduce $p.drop[] as $k (.; del(.global[$k]))' <<< "$home_keys_json")

keys_changed=0
if [ "$(jq -S -c . <<< "$new_keys_json")" != "$(jq -S -c . <<< "$home_keys_json")" ]; then
  keys_changed=1
fi

# --- mod folders the repo no longer installs
# Decided from the install record, not from this run's removals, so a run that was interrupted
# after deleting the files still finds the folder. Decided before the report so --dry-run shows it.
app_written=(gpui-kit.d.ts jsconfig.json .DS_Store)
rmdirs=()
if [ -f "$state_files" ]; then
  seen_dirs=" "
  while IFS= read -r line; do
    f=${line:66}
    case "$f" in
      *..*) continue ;;
      mods/*/*) ;;
      *) continue ;;
    esac
    name=${f#mods/}
    name=${name%%/*}
    [ -n "$name" ] || continue
    case "$seen_dirs" in
      *" $name "*) continue ;;
    esac
    seen_dirs="$seen_dirs$name "
    still_installed=0
    for s in "${sources[@]}"; do
      case "$s" in
        "mods/$name/"*)
          still_installed=1
          break
          ;;
      esac
    done
    [ "$still_installed" -eq 0 ] || continue
    dir="$home/mods/$name"
    { [ -d "$dir" ] && [ ! -L "$dir" ]; } || continue
    leftover=0
    while IFS= read -r -d '' entry; do
      base=${entry##*/}
      expected=0
      if [ -f "$entry" ] && [ ! -L "$entry" ]; then
        for a in "${app_written[@]}"; do
          [ "$a" != "$base" ] || expected=1
        done
        for r in ${removes[@]+"${removes[@]}"}; do
          [ "$r" != "mods/$name/$base" ] || expected=1
        done
      fi
      if [ "$expected" -eq 0 ]; then
        leftover=1
        break
      fi
    done < <(find "$dir" -mindepth 1 -maxdepth 1 -print0)
    if [ "$leftover" -eq 0 ]; then
      rmdirs+=("mods/$name")
    else
      lines+=("keep mods/$name (has files this install did not put there)")
    fi
  done < "$state_files"
fi

# --- report
for f in ${writes[@]+"${writes[@]}"}; do echo "write $f"; done
for f in ${removes[@]+"${removes[@]}"}; do echo "remove $f"; done
for d in ${rmdirs[@]+"${rmdirs[@]}"}; do echo "rmdir $d"; done
if [ "$keys_changed" -eq 1 ]; then
  echo "keys $home_keys"
fi
for l in ${lines[@]+"${lines[@]}"}; do echo "$l"; done

[ "$dry_run" -eq 0 ] || exit 0

# --- apply
for f in ${writes[@]+"${writes[@]}"}; do
  mkdir -p "$(dirname "$home/$f")"
  cp "$root/$f" "$home/$f"
done
for f in ${removes[@]+"${removes[@]}"}; do
  rm -f "$home/$f"
done
for d in ${rmdirs[@]+"${rmdirs[@]}"}; do
  for a in "${app_written[@]}"; do
    rm -f "$home/$d/$a"
  done
  rmdir "$home/$d" || die "could not remove $home/$d (something was added to it; rerun)"
done
if [ "$keys_changed" -eq 1 ]; then
  if [ -f "$home_keys" ]; then
    cp "$home_keys" "$home_keys.bak"
  fi
  tmp=$(mktemp "$home/.keys.json.XXXXXX")
  printf '%s\n' "$new_keys_json" > "$tmp"
  mv "$tmp" "$home_keys"
fi

mkdir -p "$state"
: > "$state_files.tmp"
for f in "${sources[@]}"; do
  echo "$(sha "$root/$f")  $f" >> "$state_files.tmp"
done
mv "$state_files.tmp" "$state_files"
jq '{global: (.global // {})} + del(.global)' "$repo_keys" > "$state_keys"

[ "$run_checks" -eq 1 ] || exit 0

# --- check
failed=0
if ! command -v herdr-app > /dev/null; then
  echo "check: herdr-app not found" >&2
  exit 3
fi
seen_mods=""
for f in "${sources[@]}"; do
  mod=${f#mods/}
  mod=${mod%%/*}
  case " $seen_mods " in
    *" $mod "*) continue ;;
  esac
  seen_mods="$seen_mods $mod"
  if ! out=$(herdr-app check "$home/mods/$mod" 2>&1); then
    echo "check failed: mods/$mod" >&2
    echo "$out" >&2
    failed=1
  fi
done
status=$(herdr-app status 2>&1) || { echo "herdr-app status failed: $status" >&2; exit 3; }
if ! jq -e '(.errors // []) | length == 0' <<< "$status" > /dev/null 2>&1; then
  echo "herdr-app status reports errors:" >&2
  jq '.errors' <<< "$status" >&2 || echo "$status" >&2
  failed=1
fi
[ "$failed" -eq 0 ] || exit 3
