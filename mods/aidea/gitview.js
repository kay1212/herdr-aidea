import { div } from "gpui-kit";
import {
  v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list, VirtualListScrollHandle, h_resizable, resizable_panel,
} from "gpui-base";
import { exec, layout, focused, spaces, theme, settings, window, checking, nextCommand, shared, setShared } from "herdr";
import * as L from "./lib.js";
import * as G from "./git.js";
import { panelState, nextContext, touch, pickEviction } from "./dock.js";
import {
  button, where, blocked, openGitMenu, closeGitMenu, renderGitMenu, renderBranchBar, closeBranchBar, submitBranchName,
  renderNotice, renderProgress, fetchAll, loadState, applyState, settleLoaded, answerPending, answerOrphaned, pickedInOrder,
} from "./gitactions.js";
import { runGitScript } from "./gitscript.js";
import { answersDelete } from "./tree.js";

const PANEL = "aidea-git-panel";
const COLS_KEY = "aidea.git.cols";
const READ_TIMEOUT = 10000;
const ROW = 22;
const DEFAULT_COLS = [240, 360];
const NO_MODS = { platform: false, shift: false };
const storeKey = (root) => `aidea.git:${root}`;

async function read(root, args) {
  try {
    return await exec("git", args, { cwd: root, timeout: READ_TIMEOUT });
  } catch (e) {
    return { code: -1, stdout: "", stderr: String(e?.message ?? e) };
  }
}

const readError = (args, r) => `git ${args.join(" ")} failed: ${(r.stderr || r.stdout).trim() || `exit code ${r.code}`}`;
// A merge or cherry-pick stopped in the middle changes neither the refs nor HEAD, so its state is part of what is compared.
const fingerprint = (refs, revparse, state) => `${refs.stdout}\0${revparse.code}\0${revparse.stdout}\0${state.text}`;

function readCols() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLS_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length === 2 && saved.every((n) => Number.isFinite(n) && n > 0)) return saved;
  } catch {}
  return DEFAULT_COLS;
}

function newRepo(root) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(storeKey(root)) ?? "null"); } catch {}
  return {
    root,
    selected: typeof saved?.selected === "string" ? saved.selected : null,
    collapsed: new Set(Array.isArray(saved?.collapsed) ? saved.collapsed : []),
    query: "",
    loaded: false, error: null, seq: 0, refreshed: 0, polling: false, fingerprint: null,
    refs: [], remotes: [], head: null, tree: { local: [], remotes: [] }, byCommit: new Map(), rows: [],
    log: { target: null, commits: [], done: false, loading: false, error: null, seq: 0 },
    lastVisibleEnd: 0,
    commit: null, detail: null, file: null,
    picked: [], anchor: null, draft: null,
    notice: null, status: null, smart: null,
    progress: null, unmerged: [], backup: null, otherBackups: [],
    discarded: [], duplicates: [], backupConflicts: [], backupsUnknown: false, backupsError: null,
    ancestry: {}, ancestryMiss: {}, ancestryPending: new Set(), ancestryGen: 0, refsText: null,
    // A virtual list handle cannot be moved to a position, so each repo keeps its own to come back where it was.
    treeScroll: VirtualListScrollHandle.new(),
    logScroll: VirtualListScrollHandle.new(),
  };
}

function persist(repo) {
  try {
    localStorage.setItem(storeKey(repo.root), JSON.stringify({ selected: repo.selected, collapsed: [...repo.collapsed] }));
  } catch {}
}

export class GitView {
  init(_p, cx) {
    // `herdr-app check` runs init for real: no timers and no git there.
    if (checking()) return;
    this.handle = cx.focus_handle();
    this.repos = new Map();
    this.order = [];
    this.repo = null;
    this.dir = null;
    this.context = null;
    this.moves = 0;
    this.busy = null;
    this.menu = null;
    this.menuTarget = null;
    this.bar = null;
    this.scripting = false;
    // The question whose answer the Reset window or the confirmation dialog will send back.
    this.pending = null;
    // A message window still open after another question replaced its own; set by `ask`.
    this.orphaned = null;
    // Reading a message before its window opens: a newer read or question bumps the sequence, so a late read opens nothing.
    this.prepareSeq = 0;
    this.preparing = null;
    // The list's click carries no modifiers; the press just before it on the container does.
    this.downMods = null;
    // Kept for this run of Herdr only; shared state would outlive a restart.
    this.resetMode = undefined;
    this.rootSize = null;
    this.cols = readCols();
    this.wasVisible = false;
    this.search = InputState.new({ placeholder: "Search branches" });
    this.search.on("change", (_e, cx) => this.searchChanged(cx));
    this.nameInput = InputState.new({ placeholder: "branch name" });
    this.nameInput.on("submit", (_e, cx) => { submitBranchName(this, cx); cx.notify(); });
    this.sweepMessage();
    cx.timer.every(250, (cx) => this.tick(cx));
    cx.timer.every(3000, (cx) => this.poll(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // The editor's commands reach this copy too; anything else is not for the git panel.
        // A throw here would end the loop and the panel would never see another command.
        try {
          if (c === "focus") this.handle.focus();
          else if (c === "git-script") this.startScript(cx);
          else continue;
          cx.notify();
        } catch {}
      }
    });
  }

  // A command can be delivered twice in quick succession; a second run would replay the steps on top of the first.
  startScript(cx) {
    if (this.scripting || !this.shown() || !this.repo) return;
    this.scripting = true;
    const repo = this.repo;
    cx.spawn(async (cx) => {
      try {
        await runGitScript(this, repo, cx);
      } catch (e) {
        repo.status = `git-script stopped: ${String(e?.message ?? e)}`;
      } finally {
        this.scripting = false;
        cx.notify();
      }
    });
  }

  shown() {
    return panelState(layout(), PANEL) === "shown";
  }

  // Timers keep running while the panel is hidden or the window is in the background; nothing may keep running git then.
  visible() {
    return this.shown() && window()?.active !== false;
  }

  tick(cx) {
    // Closing the window need not redraw this panel, and an answer older than CONFIRM_TTL is dropped. It goes before the
    // shown check: the question was confirmed by the user, and a panel hidden meanwhile must not lose it.
    if (this.takeAnswers(cx)) cx.notify();
    this.sweepMessage();
    const shown = this.shown();
    const visible = this.visible();
    const resumed = visible && !this.wasVisible;
    this.wasVisible = visible;
    // A panel opened while the window is in the background still has to load once, or it sits there empty.
    if (!shown) return;
    if (resumed && this.repo) this.refresh(cx, this.repo);
    if (this.follow(cx)) return;
    this.pageCheck(cx);
  }

  // shared.json outlives the panel: an answer nobody took (a reload, a question replaced) would otherwise stay there.
  // Read again before clearing, so a valid answer written in between is not wiped on the strength of the old one.
  sweepMessage() {
    if (!G.messageSweep(shared("aidea.message"), Date.now())) return;
    if (G.messageSweep(shared("aidea.message"), Date.now())) setShared("aidea.message", null);
  }

  follow(cx) {
    const f = focused();
    const space = spaces().find((s) => s.active);
    const next = nextContext(this.context, f ? { space: f.space, cwd: f.cwd } : null, space ? { id: space.id, folder: space.folder } : null);
    if (next === this.context) return false;
    this.context = next;
    const moves = ++this.moves;
    if (!next.dir) {
      this.show(null, null, cx);
      cx.notify();
      return true;
    }
    cx.spawn(async (cx) => {
      const root = await L.gitRoot(next.dir);
      if (this.moves !== moves) return;
      this.show(root, next.dir, cx);
      cx.notify();
    });
    return true;
  }

  show(root, dir, cx) {
    this.dir = dir;
    if (this.repo?.root === root && root) return;
    this.menu = null;
    this.menuTarget = null;
    // The name input is shared by every repo, so a pending bar would carry over to another project.
    this.bar = null;
    if (!root) { this.repo = null; return; }
    let repo = this.repos.get(root);
    if (!repo) {
      repo = newRepo(root);
      this.repos.set(root, repo);
    }
    this.repo = repo;
    this.order = touch(this.order, root);
    // A repo waiting for Keep Changes or Roll Back, one with an operation running, one a window will answer for, or one
    // holding a message draft, must keep its state.
    const keep = G.repoKeep([...this.repos.values()], { busyRoot: this.busy?.root, pendingRoot: this.pending?.root });
    for (let victim = pickEviction(this.order, keep); victim; victim = pickEviction(this.order, keep)) {
      const gone = this.repos.get(victim);
      gone.released = true;
      gone.treeScroll.release();
      gone.logScroll.release();
      this.repos.delete(victim);
      this.order = this.order.filter((r) => r !== victim);
    }
    if (this.search.value() !== repo.query) this.search.set_value(repo.query);
    this.refresh(cx, repo);
  }

  refresh(cx, repo = this.repo, { force = false } = {}) {
    if (!repo) return;
    const seq = ++repo.seq;
    cx.spawn(async (cx) => {
      const [symrefArgs, revparseArgs] = G.headArgs();
      const [refs, remotes, symref, revparse, loaded] = await Promise.all([
        read(repo.root, G.refsArgs()), read(repo.root, G.remotesArgs()), read(repo.root, symrefArgs), read(repo.root, revparseArgs),
        loadState(repo.root),
      ]);
      if (repo.seq !== seq) return;
      const state = await settleLoaded(this, repo, loaded, cx);
      if (repo.seq !== seq) return;
      repo.refreshed = seq;
      if (refs.code !== 0) {
        repo.error = readError(G.refsArgs(), refs);
        cx.notify();
        return;
      }
      // A push or fetch moves no HEAD but can put the commit on a protected branch, so the menu's answers go stale.
      if (refs.stdout !== repo.refsText) {
        repo.refsText = refs.stdout;
        repo.ancestry = {};
        repo.ancestryMiss = {};
        repo.ancestryGen += 1;
      }
      repo.error = null;
      repo.loaded = true;
      repo.fingerprint = fingerprint(refs, revparse, state);
      applyState(repo, state);
      repo.refs = G.parseRefs(refs.stdout);
      repo.remotes = remotes.code === 0 ? remotes.stdout.split("\n").filter(Boolean) : [];
      repo.head = G.headState(symref, revparse);
      repo.tree = G.buildTree(repo.refs, repo.remotes);
      repo.byCommit = G.refsByCommit(repo.refs);
      if (repo.selected && !repo.refs.some((r) => r.name === repo.selected)) {
        repo.selected = null;
        persist(repo);
      }
      this.syncLog(cx, repo, force);
      cx.notify();
    });
  }

  poll(cx) {
    const repo = this.repo;
    // A failed first read leaves the repo unloaded; polling it anyway is what lets it recover.
    if (!repo || (!repo.loaded && !repo.error) || this.busy || repo.polling || !this.visible()) return;
    repo.polling = true;
    cx.spawn(async (cx) => {
      const [refs, revparse, state] = await Promise.all([read(repo.root, G.refsArgs()), read(repo.root, G.headArgs()[1]), loadState(repo.root)]);
      repo.polling = false;
      // The panel can be hidden while the reads were running.
      if (!this.visible()) return;
      if (refs.code === 0 && (repo.error || fingerprint(refs, revparse, state) !== repo.fingerprint)) this.refresh(cx, repo);
    });
  }

  // History never changes under a tip, so the list is reloaded only when what it shows or where that points moved.
  syncLog(cx, repo, force) {
    const target = repo.selected ?? "HEAD";
    const tip = repo.selected ? repo.refs.find((r) => r.name === repo.selected)?.hash : repo.head?.hash;
    const log = repo.log;
    if (!force && log.target === target && log.commits[0]?.hash === tip && !log.error) return;
    this.loadLog(cx, repo, true);
  }

  loadLog(cx, repo, reset) {
    const log = repo.log;
    const target = reset ? repo.selected ?? "HEAD" : log.target;
    const seq = ++log.seq;
    if (target === "HEAD" && repo.head?.kind === "unborn") {
      Object.assign(log, { target, commits: [], done: true, loading: false, error: null });
      return;
    }
    const skip = reset ? 0 : log.commits.length;
    log.loading = true;
    cx.spawn(async (cx) => {
      const args = G.logArgs(target, skip);
      const r = await read(repo.root, args);
      if (log.seq !== seq) return;
      log.loading = false;
      const moved = log.target !== target;
      log.target = target;
      if (r.code !== 0) {
        log.error = readError(args, r);
        if (reset) log.commits = [];
      } else {
        const page = G.parseLog(r.stdout);
        log.error = null;
        log.commits = reset ? page : [...log.commits, ...page];
        log.done = page.length < G.PAGE;
      }
      if (reset) {
        const kept = G.pickRetain({ picked: repo.picked, anchor: repo.anchor, focus: repo.commit }, log.commits.map((c) => c.hash));
        repo.picked = kept.picked;
        repo.anchor = kept.anchor;
      }
      // A page can land after its repo was evicted, when the handle is already released.
      if (moved && !repo.released) {
        repo.lastVisibleEnd = 0;
        repo.logScroll.scroll_to_item(0);
      }
      cx.notify();
    });
  }

  // The list's row renderer runs during layout and cannot ask for work, so it only records how far it drew.
  pageCheck(cx) {
    const repo = this.repo;
    const log = repo?.log;
    if (!log || !log.commits.length || log.error) return;
    if (G.nextPage({ loaded: log.commits.length, visibleEnd: repo.lastVisibleEnd, done: log.done, loading: log.loading })) {
      this.loadLog(cx, repo, false);
    }
  }

  selectBranch(cx, repo, name) {
    if (repo.selected === name) return;
    repo.selected = name;
    persist(repo);
    this.loadLog(cx, repo, true);
  }

  selectCommit(cx, repo, hash) {
    repo.commit = hash;
    repo.file = null;
    const detail = { hash, loading: true, show: null, files: [], error: null };
    repo.detail = detail;
    cx.spawn(async (cx) => {
      const showArgs = G.showArgs(hash), filesArgs = G.filesArgs(hash);
      const [show, files] = await Promise.all([read(repo.root, showArgs), read(repo.root, filesArgs)]);
      if (repo.detail !== detail) return;
      detail.loading = false;
      if (show.code !== 0) detail.error = readError(showArgs, show);
      else detail.show = G.parseShow(show.stdout);
      if (files.code !== 0) detail.error ??= readError(filesArgs, files);
      else detail.files = G.parseNumstat(files.stdout);
      cx.notify();
    });
  }

  openDiff(repo, file) {
    const hash = repo.detail?.hash;
    if (!hash) return;
    repo.file = file.path;
    L.openDiff(repo.root, { hash, path: file.path, binary: file.binary });
  }

  clickCommit(repo, hash, cx, mods = NO_MODS) {
    const order = repo.log.commits.map((c) => c.hash);
    const picked = G.pickedOf(repo).filter((h) => order.includes(h));
    const next = G.pickClick({ picked, anchor: repo.anchor }, hash, mods, order);
    repo.picked = next.picked;
    repo.anchor = next.anchor;
    if (next.focus === null) {
      repo.commit = null;
      repo.detail = null;
      repo.file = null;
    } else if (next.focus !== repo.commit) {
      this.selectCommit(cx, repo, next.focus);
    }
    cx.notify();
  }

  // The press is recorded on the list's container and used by the click that follows it, once.
  takeDownMods() {
    const mods = this.downMods ?? NO_MODS;
    this.downMods = null;
    return mods;
  }

  clickFile(repo, files, path, cx) {
    const file = files.find((f) => f.path === path);
    if (file) this.openDiff(repo, file);
    cx.notify();
  }

  searchChanged(cx) {
    if (!this.repo) return;
    this.repo.query = this.search.value();
    cx.notify();
  }

  treeRows(repo) {
    repo.rows = G.flattenTree(repo.tree, { collapsed: repo.collapsed, query: repo.query });
    return repo.rows;
  }

  clickTree(key, cx) {
    const repo = this.repo;
    const row = repo?.rows.find((r) => r.key === key);
    if (!row) return;
    if (row.kind === "head") this.selectBranch(cx, repo, null);
    else if (row.kind === "branch") this.selectBranch(cx, repo, row.ref.name);
    else {
      if (repo.collapsed.has(key)) repo.collapsed.delete(key);
      else repo.collapsed.add(key);
      persist(repo);
    }
    cx.notify();
  }

  onKey(e, cx) {
    if (e.keystroke !== "escape") return;
    if (!closeGitMenu(this) && !closeBranchBar(this)) return;
    cx.stop_propagation();
    cx.notify();
  }

  // The answer goes to the repo the question was asked in, which need not be the one on screen now.
  // Clearing `pending` before dispatching is what keeps render and tick from handling one answer twice.
  takeAnswers(cx) {
    const orphan = this.takeOrphan(cx);
    const pending = this.pending;
    if (!pending) return orphan;
    const key = pending.kind === "reset" ? "aidea.reset" : pending.kind === "reword" || pending.kind === "squash" ? "aidea.message"
      : pending.kind === "rename" ? "aidea.rename" : "aidea.confirm";
    const answer = shared(key);
    if (!answersDelete(pending, answer, Date.now())) return orphan;
    this.pending = null;
    const repo = this.repos.get(pending.root);
    if (repo) answerPending(this, repo, pending, answer, cx);
    return true;
  }

  // Runs before the message sweep in `tick`, so an answer that just expired is still seen and its question forgotten.
  takeOrphan(cx) {
    const orphaned = this.orphaned;
    if (!orphaned) return false;
    const answer = shared("aidea.message");
    const outcome = G.orphanAnswer(orphaned, answer, Date.now());
    if (!outcome) return false;
    this.orphaned = null;
    if (outcome === "expire") return false;
    const repo = this.repos.get(orphaned.root);
    if (repo) answerOrphaned(this, repo, orphaned, answer, outcome === "draft", cx);
    return true;
  }

  // ---- rendering ------------------------------------------------------

  headerText() {
    const repo = this.repo;
    const head = repo?.head;
    return !repo ? "" : !repo.loaded ? "Loading…" : head?.kind === "unborn" ? `${head.branch ?? "HEAD"} · no commits yet` : where(head);
  }

  headerButtons() {
    const repo = this.repo;
    return [
      { id: "aidea-git-fetch", label: "Fetch", disabled: !repo || blocked(this, repo), run: (cx) => fetchAll(this, cx) },
      { id: "aidea-git-refresh", label: "⟳", alias: "Refresh", disabled: !repo, run: (cx) => this.refresh(cx, this.repo, { force: true }) },
    ];
  }

  renderHeader(t) {
    const repo = this.repo;
    const head = repo?.head;
    const current = this.headerText();
    return h_flex().h(28).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border).bg(t.chrome).text_size(12)
      .child(div().font_semibold().child("agita"))
      .when(Boolean(repo), (el) => el
        .child(div().text_color(t.muted).child(L.basename(repo.root)))
        .child(div().flex_1().min_w(0).truncate().text_color(head?.kind === "detached" ? t.ansi3 ?? t.foreground : t.dim).child(current)))
      .when(!repo, (el) => el.child(div().flex_1()))
      .children(this.headerButtons().map((b) => button(t, b.id, b.label, b.run, { disabled: b.disabled })));
  }

  treeRow(row, t, repo) {
    const selected = row.kind === "head" ? repo.selected === null : row.kind === "branch" && repo.selected === row.ref.name;
    const container = row.kind === "group" || row.kind === "remote" || row.kind === "folder";
    const ref = row.ref;
    const text = G.treeRowText(row, repo.head);
    const track = ref?.kind === "local" && ref.upstream
      ? [ref.ahead ? `↑${ref.ahead}` : "", ref.behind ? `↓${ref.behind}` : ""].filter(Boolean).join(" ")
      : "";
    return h_flex().id(`aidea-git-tree-${row.key}`).h(ROW).flex_none().pl(6 + row.depth * 12).pr(6).gap(4).items_center().cursor_pointer()
      .when(selected, (el) => el.bg(t.selected))
      .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
      .child(div().w(10).flex_none().text_size(9).text_color(t.dim).child(container ? (row.collapsed ? "▸" : "▾") : ""))
      .child(div().w(10).flex_none().text_size(9).text_color(t.accent).child(text.current ? "●" : ""))
      .child(div().flex_1().min_w(0).truncate()
        .text_color(row.kind === "group" || row.kind === "head" ? t.foreground : row.current ? t.accent : container ? t.muted : t.foreground)
        .when(row.kind === "group", (el) => el.font_semibold())
        .child(text.label))
      .when(Boolean(track), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(track)));
  }

  renderTree(t, repo) {
    const rows = this.treeRows(repo);
    return v_flex().size_full().min_h(0).bg(t.chrome)
      .child(h_flex().h(30).flex_none().px(6).items_center().border_b(1).border_color(t.border)
        .child(h_flex().h(22).flex_1().min_w(0).px(6).items_center().rounded(4).border_1().border_color(t.input ?? t.border).bg(t.background)
          .child(Input.new(this.search).flex_1().h_full().text_size(11.5).text_color(t.foreground))))
      .child(div().flex_1().min_h(0).relative().text_size(12)
        .child(v_virtual_list("aidea-git-tree", rows.length, ROW, (i) => rows[i].key,
          (range) => rows.slice(range.start, range.end).map((row) => this.treeRow(row, t, repo)))
          .track_scroll(repo.treeScroll)
          .on_item_click((key, cx) => this.clickTree(key, cx))
          .on_item_secondary_click((key) => {
            const row = repo.rows.find((r) => r.key === key);
            if (row?.kind === "branch") this.menuTarget = { kind: "branch", ref: row.ref };
          })
          .size_full())
        .child(Scrollbar.vertical("aidea-git-tree").absolute().inset_0()));
  }

  commitRow(commit, t, repo, picked) {
    const labels = G.commitLabels(commit, repo.byCommit, repo.head);
    const color = { head: t.ansi3 ?? t.accent, local: t.accent, remote: t.ansi4 ?? t.muted, tag: t.ansi3 ?? t.muted };
    const selected = picked.has(commit.hash);
    return h_flex().id(`aidea-git-log-${commit.hash}`).h(ROW).flex_none().px(8).gap(8).items_center().cursor_pointer()
      .when(selected, (el) => el.bg(t.selected))
      .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().overflow_hidden()
        .child(div().min_w(0).truncate().text_color(commit.parents.length > 1 ? t.dim : t.foreground).child(commit.subject || " "))
        .when(labels.length > 0, (el) => el.child(h_flex().flex_1().min_w(0).gap(4).overflow_hidden()
          .children(labels.map((label) => div().flex_none().px(4).rounded(3).border_1().border_color(color[label.kind]).text_size(10)
            .text_color(color[label.kind]).when(label.current, (l) => l.font_semibold())
            .when(label.kind === "head", (l) => l.bg(color.head).text_color(t.background)).child(label.short))))))
      .child(div().w(120).flex_none().truncate().text_color(t.muted).child(commit.author))
      .child(div().w(130).flex_none().text_color(t.dim).child(G.formatDate(commit.time)));
  }

  renderLog(t, repo) {
    const log = repo.log;
    const commits = log.commits;
    const empty = log.error ?? (repo.head?.kind === "unborn" && log.target === "HEAD" ? "No commits yet" : !commits.length && log.loading ? "Loading…" : null);
    const picked = new Set(G.pickedOf(repo));
    return v_flex().size_full().min_h(0)
      .child(div().flex_1().min_h(0).relative().text_size(12)
        .on_mouse_down("left", (e) => {
          this.downMods = { platform: Boolean(e.modifiers?.platform), shift: Boolean(e.modifiers?.shift) };
        })
        .child(v_virtual_list("aidea-git-log", commits.length, ROW, (i) => commits[i].hash, (range) => {
          repo.lastVisibleEnd = range.end;
          return commits.slice(range.start, range.end).map((commit) => this.commitRow(commit, t, repo, picked));
        })
          .track_scroll(repo.logScroll)
          .on_item_click((hash, cx) => this.clickCommit(repo, hash, cx, this.takeDownMods()))
          .on_item_secondary_click((hash, _e, cx) => {
            // Outside the selection a right-click selects that row alone first, as a plain click would.
            if (!G.pickedOf(repo).includes(hash)) this.clickCommit(repo, hash, cx);
            this.menuTarget = { kind: "commit", hash, hashes: pickedInOrder(repo) };
          })
          .size_full())
        .child(Scrollbar.vertical("aidea-git-log").absolute().inset_0())
        .when(Boolean(empty) && !commits.length, (el) => el.child(div().absolute().top(8).left(10).right(10).text_color(log.error ? t.blocked : t.dim).child(empty)))
        .when(Boolean(log.error) && commits.length > 0, (el) => el.child(div().absolute().bottom(4).left(10).right(10).text_color(t.blocked).child(log.error))));
  }

  renderDetail(t, repo) {
    const count = G.pickedOf(repo).length;
    return v_flex().size_full().min_h(0)
      .when(count >= 2, (el) => el.child(div().flex_none().px(10).pt(6).text_size(11).text_color(t.dim).child(`${count} commits selected`)))
      .child(this.detailBody(t, repo));
  }

  detailBody(t, repo) {
    const detail = repo.detail;
    if (!detail) return div().w_full().flex_1().min_h(0).p(10).text_size(12).text_color(t.dim).child("Select a commit");
    if (detail.loading) return div().w_full().flex_1().min_h(0).p(10).text_size(12).text_color(t.dim).child("Loading…");
    const show = detail.show;
    const files = detail.files;
    return v_flex().w_full().flex_1().min_h(0).text_size(12)
      .when(Boolean(show), (el) => el
        .child(div().flex_none().px(10).pt(6).text_size(11).text_color(t.dim)
          .child(`${show.hash.slice(0, 7)} · ${show.author} <${show.email}> · ${G.formatDate(show.time)}`))
        .child(div().id("aidea-git-message").flex_none().max_h(120).overflow_y_scrollbar().px(10).py(6).border_b(1).border_color(t.border)
          .children(show.message.split("\n").map((line) => div().child(line || " ")))))
      .when(Boolean(detail.error), (el) => el.child(div().flex_none().px(10).py(4).text_size(11).text_color(t.blocked).child(detail.error)))
      .child(div().flex_1().min_h(0).relative()
        .child(v_virtual_list("aidea-git-files", files.length, ROW, (i) => files[i].path,
          (range) => files.slice(range.start, range.end).map((file) => h_flex().id(`aidea-git-file-${file.path}`).h(ROW).flex_none().px(10).gap(8).items_center().cursor_pointer()
            .when(repo.file === file.path, (r) => r.bg(t.selected))
            .when(repo.file !== file.path, (r) => r.hover((s) => s.bg(t.hover)))
            .child(div().flex_1().min_w(0).truncate().child(file.path))
            .when(file.binary, (r) => r.child(div().flex_none().text_size(11).text_color(t.dim).child("binary")))
            .when(!file.binary && file.add > 0, (r) => r.child(div().flex_none().text_size(11).text_color(t.ansi2).child(`+${file.add}`)))
            .when(!file.binary && file.del > 0, (r) => r.child(div().flex_none().text_size(11).text_color(t.ansi1).child(`−${file.del}`)))))
          .on_item_click((path, cx) => this.clickFile(repo, files, path, cx))
          .size_full())
        .child(Scrollbar.vertical("aidea-git-files").absolute().inset_0()));
  }

  renderBody(t, repo) {
    if (repo.error) return div().flex_1().min_h(0).p(12).text_size(12).text_color(t.blocked).child(repo.error);
    const [left, right] = this.cols;
    return h_resizable("aidea-git-cols").flex_1().min_h(0)
      .on_resize((sizes) => {
        if (sizes.length !== 3) return;
        // Only the outer columns are kept: the middle one fills whatever width the window has.
        this.cols = [sizes[0], sizes[2]];
        try { localStorage.setItem(COLS_KEY, JSON.stringify(this.cols)); } catch {}
      })
      .child(resizable_panel().size(left).size_range(140, 600).child(div().size_full().border_r(1).border_color(t.border).child(this.renderTree(t, repo))))
      .child(resizable_panel().size_range(200).child(this.renderLog(t, repo)))
      .child(resizable_panel().size(right).size_range(200, 900).child(div().size_full().border_l(1).border_color(t.border).child(this.renderDetail(t, repo))));
  }

  statusText() {
    const repo = this.repo;
    const busyHere = this.busy && this.busy.root === repo?.root;
    const text = busyHere ? `Running: ${this.busy.label}…` : repo?.status ?? (repo ? repo.root : this.dir ?? "");
    return text.replace(/^\/Users\/[^/]+/, "~");
  }

  renderStatus(t) {
    const repo = this.repo;
    const busyHere = this.busy && this.busy.root === repo?.root;
    return h_flex().h(20).flex_none().px(10).items_center().text_size(10.5).border_t(1).border_color(t.border).bg(t.chrome)
      .text_color(busyHere || repo?.status ? t.foreground : t.dim)
      .child(div().flex_1().min_w(0).truncate().child(this.statusText()));
  }

  render(cx) {
    const t = theme();
    if (!this.handle) return v_flex().size_full().bg(t.background);
    this.takeAnswers(cx);
    const mono = settings().font_family;
    const repo = this.repo;
    const root = v_flex().id("aidea-git-root").relative().track_focus(this.handle).size_full().min_h(0).overflow_hidden()
      .bg(t.background).text_color(t.foreground).text_size(12)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_size_change((size, cx) => {
        const zoom = settings().zoom ?? 1;
        this.rootSize = { width: size.width / zoom, height: size.height / zoom };
        cx.notify();
      })
      .on_mouse_down("right", (e, cx) => { openGitMenu(this, e, cx); cx.notify(); })
      .child(this.renderHeader(t));
    if (!repo) {
      return root
        .child(v_flex().flex_1().min_h(0).items_center().justify_center().gap(6).text_size(12).text_color(t.dim)
          .child(this.dir ? "Not a git repository" : this.context ? "No folder" : "")
          .when(Boolean(this.dir), (el) => el.child(div().text_color(t.muted).child(this.dir))))
        .child(this.renderStatus(t));
    }
    const progress = renderProgress(this, t, mono);
    const notice = renderNotice(this, t, mono);
    const bar = renderBranchBar(this, t);
    const menu = renderGitMenu(this, t);
    return root
      .when(Boolean(progress), (el) => el.child(progress))
      .when(Boolean(notice), (el) => el.child(notice))
      .when(Boolean(bar), (el) => el.child(bar))
      .child(this.renderBody(t, repo))
      .child(this.renderStatus(t))
      .when(Boolean(menu), (el) => el.child(menu));
  }
}
