// `git-script`: replays clicks on the git panel from `.git/aidea-script.json` and writes what the panel then
// shows to `.git/aidea-script.out.json`, so live checks need nobody at the mouse. Every step goes through the
// same function the click calls; nothing here runs git or touches files outside the repo's `.git`.
import { readTextFile, writeTextFile } from "herdr";
import * as G from "./git.js";
import {
  menuItems, chooseMenuItem, noticeButtons, submitBranchName, closeBranchBar, progressPanel, progressButtons, conflictFiles,
  queryAncestry, ancestryOf, answerPending, shownNotice, pickedInOrder,
} from "./gitactions.js";

const SCRIPT = ".git/aidea-script.json";
const OUTPUT = ".git/aidea-script.out.json";
const SETTLE_TIMEOUT = 30000;
const POLL_MS = 100;
// A click's work often starts in a spawned task a moment later, so one idle look right after a step proves nothing.
const QUIET_POLLS = 2;

const say = (repo, text) => { repo.status = `git-script: ${text}`; };
const message = (e) => String(e?.message ?? e);

// `preparing` covers the read before a message window opens, which ends with the question in `view.pending`.
const idle = (view, repo) => !view.busy && view.preparing === null && repo.refreshed === repo.seq && !repo.log.loading && !repo.detail?.loading;

async function settle(view, repo, cx) {
  const deadline = Date.now() + SETTLE_TIMEOUT;
  for (let quiet = 0; quiet < QUIET_POLLS;) {
    if (Date.now() >= deadline) return false;
    await cx.sleep(POLL_MS);
    quiet = idle(view, repo) ? quiet + 1 : 0;
  }
  return true;
}

function snapshot(view, repo) {
  const panel = progressPanel(view, repo);
  return G.scriptSnapshot({
    repo,
    rows: view.treeRows(repo),
    header: view.headerText(),
    status: view.statusText(),
    busy: view.busy,
    bar: view.bar,
    noticeButtons: noticeButtons(view, repo).map((b) => b.label),
    notice: shownNotice(repo),
    pending: view.pending,
    visible: view.visible(),
    progress: panel,
    progressButtons: panel ? panel.buttons.map((b) => b.label) : [],
    progressFiles: conflictFiles(view, repo).map((f) => ({
      path: f.path, buttons: f.buttons.map((b) => ({ label: b.label, disabled: Boolean(b.disabled) })),
    })),
  });
}

const visibleRow = (view, repo, key) => view.treeRows(repo).find((r) => r.key === key) ?? null;

// The context menu belongs to the row that was right-clicked; the script names the selection instead, as a
// right-click on the focused row inside it would.
function menuTarget(view, repo, kind) {
  if (kind === "commit") {
    if (!repo.commit || !repo.log.commits.some((c) => c.hash === repo.commit)) return { error: "no loaded commit row is selected" };
    return { target: { kind: "commit", hash: repo.commit, hashes: pickedInOrder(repo) } };
  }
  if (!repo.selected) return { error: "no branch is selected (the HEAD row has no menu)" };
  const row = visibleRow(view, repo, `branch:${repo.selected}`);
  if (!row) return { error: `${repo.selected} is not a visible row in the branch tree` };
  return { target: { kind: "branch", ref: row.ref } };
}

function press(item, cx) {
  if (item.disabled) return `"${item.label}" is disabled`;
  item.run(cx);
  return null;
}

// While a script runs the menu only records the question; this step gives the answer the window would have sent.
function answer(view, repo, kinds, reply, cx) {
  const pending = view.pending;
  if (!pending || !kinds.includes(pending.kind) || pending.root !== repo.root) return null;
  view.pending = null;
  if (reply) answerPending(view, repo, pending, reply, cx);
  return pending;
}

// The menu reads the answer from the repo, and a script clicks without the right-click that normally starts the query.
// For a selection any answer counts, a failed one too: waiting for `.ancestor` would sit out the timeout on a failure.
async function awaitAncestry(view, repo, target, cx) {
  if (!repo.head?.hash) return null;
  const many = target.hashes.length > 1;
  const key = many ? target.hashes : target.hash;
  queryAncestry(view, repo, key, cx);
  const deadline = Date.now() + SETTLE_TIMEOUT;
  const answered = () => (many ? ancestryOf(repo, key) !== undefined : ancestryOf(repo, key)?.ancestor !== undefined);
  while (!answered()) {
    if (Date.now() >= deadline) {
      return many
        ? `timed out after ${SETTLE_TIMEOUT / 1000} s waiting for the check of the ${target.hashes.length} selected commits`
        : `timed out after ${SETTLE_TIMEOUT / 1000} s waiting for the check of whether ${target.hash.slice(0, 7)} is already in HEAD`;
    }
    await cx.sleep(POLL_MS);
  }
  return null;
}

const WITH = { cmd: { platform: true, shift: false }, shift: { platform: false, shift: true }, "cmd-shift": { platform: true, shift: true } };

async function runStep(view, repo, step, cx) {
  if ("select" in step) {
    const key = step.select === "HEAD" ? "head" : `branch:${step.select}`;
    if (!visibleRow(view, repo, key)) return `${step.select} is not a visible row in the branch tree`;
    view.clickTree(key, cx);
    return null;
  }
  if ("commit" in step) {
    const found = G.pickCommit(repo.log.commits, step.commit);
    if (found.error) return found.error;
    view.clickCommit(repo, found.hash, cx, step.with === undefined ? undefined : WITH[step.with]);
    return null;
  }
  if ("file" in step) {
    const files = repo.detail?.files;
    if (!files) return "no commit is selected";
    if (!files.some((f) => f.path === step.file)) return `${step.file} is not among the selected commit's files`;
    view.clickFile(repo, files, step.file, cx);
    return null;
  }
  if ("menu" in step) {
    const { target, error } = menuTarget(view, repo, step.menu);
    if (error) return error;
    if (step.menu === "commit") {
      const waited = await awaitAncestry(view, repo, target, cx);
      if (waited) return waited;
    }
    const found = G.pickLabel(menuItems(view, repo, target), step.item);
    if (found.error) return `menu: ${found.error}`;
    if (found.item.disabled) return `"${found.item.label}" is disabled`;
    chooseMenuItem(view, repo, found.item, target, cx);
    return null;
  }
  if ("name" in step) {
    if (view.bar?.root !== repo.root) return "the new-branch input is not open";
    if (step.name === null) {
      closeBranchBar(view);
      return null;
    }
    view.nameInput.set_value(step.name);
    submitBranchName(view, cx);
    return view.bar ? `the name "${step.name}" was not accepted` : null;
  }
  if ("button" in step) {
    const found = G.pickLabel([...noticeButtons(view, repo), ...progressButtons(view, repo), ...view.headerButtons()], step.button);
    return found.error ? `button: ${found.error}` : press(found.item, cx);
  }
  if ("reset" in step) {
    const reply = step.reset === null ? null : { mode: step.reset };
    return answer(view, repo, ["reset"], reply, cx) ? null : "no Reset Current Branch to Here… is waiting for an answer";
  }
  if ("confirm" in step) {
    return answer(view, repo, ["drop", "deleteBackup", "rewordRoot", "deleteBranch"], step.confirm ? {} : null, cx)
      ? null
      : "no Drop Commit, Delete Backup, Editing Initial Commit or Branch Is Not Fully Merged is waiting for an answer";
  }
  if ("rename" in step) {
    const pending = view.pending;
    if (pending?.kind !== "rename" || pending.root !== repo.root) return "no Rename… is waiting for an answer";
    if (step.rename === null) {
      answer(view, repo, ["rename"], null, cx);
      return null;
    }
    // The window would not let a name with an error through, so the question stays open as it would on screen.
    const name = G.cleanBranchName(step.rename);
    const error = G.renameError(name, { old: pending.request.name, locals: pending.locals ?? [], remotes: pending.remotes ?? [] });
    if (error) return error;
    answer(view, repo, ["rename"], { name, unset: step.unset === true }, cx);
    return null;
  }
  if ("message" in step) {
    // Always an object, Cancel included, so answerPending runs and a reopened window's Cancel drops the draft.
    return answer(view, repo, ["reword", "squash"], { message: step.message }, cx)
      ? null
      : "no Edit Commit Message… or Squash Commits… is waiting for an answer";
  }
  if ("conflict" in step) {
    const file = conflictFiles(view, repo).find((f) => f.path === step.conflict);
    if (!file) return `${step.conflict} is not a conflicted file`;
    const found = G.pickLabel(file.buttons, step.pick);
    return found.error ? `conflict: ${found.error}` : press(found.item, cx);
  }
  view.search.set_value(step.search);
  view.searchChanged(cx);
  return null;
}

async function readScript(repo) {
  let text;
  try {
    text = await readTextFile(`${repo.root}/${SCRIPT}`);
  } catch (e) {
    return { error: `cannot read ${SCRIPT}: ${message(e)}` };
  }
  if (text == null) return { error: `no ${SCRIPT} (in a linked worktree .git is a file, so there is none)` };
  const parsed = G.parseScript(text);
  return parsed.error ? { error: `${SCRIPT} ${parsed.error}` } : parsed;
}

async function writeOutput(repo, report) {
  const path = `${repo.root}/${OUTPUT}`;
  try {
    const current = await readTextFile(path);
    await writeTextFile(path, `${JSON.stringify(report, null, 2)}\n`, current);
    return null;
  } catch (e) {
    return `could not write ${OUTPUT} (${message(e)}); delete it and run again`;
  }
}

export async function runGitScript(view, repo, cx) {
  if (view.busy) return say(repo, "an operation is running; run it again when that ends");
  const script = await readScript(repo);
  if (script.error) return say(repo, script.error);
  if (view.busy) return say(repo, "an operation is running; run it again when that ends");
  if (!(await settle(view, repo, cx))) return say(repo, `the panel did not finish loading within ${SETTLE_TIMEOUT / 1000} s`);

  const before = snapshot(view, repo);
  const steps = [];
  let failed = false;
  for (const step of script.steps) {
    if (failed) {
      steps.push({ step, ok: false, skipped: true });
      continue;
    }
    let error;
    if (view.repo !== repo) error = "the panel now shows another repository";
    else if (view.busy) error = "an operation is running";
    // A mouse cannot click a hidden panel, and hidden means no git: the script stops the same way.
    else if (!view.shown()) error = "the panel was hidden";
    else {
      try {
        error = await runStep(view, repo, step, cx);
      } catch (e) {
        error = `internal error: ${message(e)}`;
      }
      cx.notify();
    }
    if (!error && !(await settle(view, repo, cx))) error = `timed out after ${SETTLE_TIMEOUT / 1000} s waiting for the panel to settle`;
    steps.push(error ? { step, ok: false, error, snapshot: snapshot(view, repo) } : { step, ok: true, snapshot: snapshot(view, repo) });
    failed = Boolean(error);
  }

  const passed = steps.filter((s) => s.ok).length;
  const writeError = await writeOutput(repo, { script: SCRIPT, ok: passed === steps.length, before, steps });
  say(repo, writeError ?? `${passed} of ${steps.length} steps ok, wrote ${OUTPUT}`);
}
