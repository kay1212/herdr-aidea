import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeFile, makeDir, movePath, copyPath, trashPath } from "../mods/aidea/fsops.js";

const exec = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd: opts.cwd, timeout: opts.timeout }, (err, stdout, stderr) => {
    if (err && typeof err.code !== "number") return reject(err);
    resolve({ code: err ? err.code : 0, stdout, stderr });
  });
});

const noPerl = (cmd, args, opts) => (cmd === "perl" ? Promise.reject(new Error("spawn perl ENOENT")) : exec(cmd, args, opts));

const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aidea-fsops-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const snapshot = (dir) => {
  const out = [];
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
      const r = path.join(rel, name);
      const full = path.join(dir, r);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) out.push([r, `link:${fs.readlinkSync(full)}`]);
      else if (st.isDirectory()) { out.push([r, "dir"]); walk(r); }
      else out.push([r, `file:${fs.readFileSync(full, "utf8")}`]);
    }
  };
  walk("");
  return out;
};

const noLeftovers = (dir) => assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith(".aidea-paste-")), []);

const w = (p, body = "x") => fs.writeFileSync(p, body);

test("movePath 檔案", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a.js"), "hi");
  assert.deepEqual(await movePath(exec, path.join(d, "a.js"), path.join(d, "b.js")), { ok: true });
  assert.deepEqual(snapshot(d), [["b.js", "file:hi"]]);
});

test("movePath 含巢狀內容的資料夾", async (t) => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, "src/deep"), { recursive: true });
  w(path.join(d, "src/deep/f.txt"), "deep");
  assert.equal((await movePath(exec, path.join(d, "src"), path.join(d, "dst"))).ok, true);
  assert.deepEqual(snapshot(d), [["dst", "dir"], ["dst/deep", "dir"], ["dst/deep/f.txt", "file:deep"]]);
});

test("movePath 指向檔案的符號連結", async (t) => {
  const d = tmp(t);
  w(path.join(d, "real"), "r");
  fs.symlinkSync("real", path.join(d, "l1"));
  assert.equal((await movePath(exec, path.join(d, "l1"), path.join(d, "l2"))).ok, true);
  assert.equal(fs.readlinkSync(path.join(d, "l2")), "real");
  assert.equal(fs.existsSync(path.join(d, "l1")), false);
  assert.equal(fs.lstatSync(path.join(d, "l1"), { throwIfNoEntry: false }), undefined);
});

test("movePath 指向資料夾的符號連結", async (t) => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, "dir"));
  fs.symlinkSync("dir", path.join(d, "l1"));
  assert.equal((await movePath(exec, path.join(d, "l1"), path.join(d, "l2"))).ok, true);
  assert.equal(fs.lstatSync(path.join(d, "l2")).isSymbolicLink(), true);
  assert.equal(fs.readlinkSync(path.join(d, "l2")), "dir");
  assert.equal(fs.lstatSync(path.join(d, "l1"), { throwIfNoEntry: false }), undefined);
});

test("movePath 壞掉的符號連結", async (t) => {
  const d = tmp(t);
  fs.symlinkSync("nowhere", path.join(d, "l1"));
  assert.equal((await movePath(exec, path.join(d, "l1"), path.join(d, "l2"))).ok, true);
  assert.equal(fs.readlinkSync(path.join(d, "l2")), "nowhere");
  assert.equal(fs.lstatSync(path.join(d, "l1"), { throwIfNoEntry: false }), undefined);
});

for (const [from, to] of [["-a.js", "-b.js"], ["a b.js", "c d.js"], ["it's \"x\" $HOME.js", "我的.js"]]) {
  test(`movePath 特殊名稱 ${from} → ${to}`, async (t) => {
    const d = tmp(t);
    w(path.join(d, from), "c");
    assert.equal((await movePath(exec, path.join(d, from), path.join(d, to))).ok, true);
    assert.deepEqual(snapshot(d), [[to, "file:c"]]);
  });
}

test("movePath 只改大小寫：檔案", async (t) => {
  const d = tmp(t);
  w(path.join(d, "foo.php"));
  assert.equal((await movePath(exec, path.join(d, "foo.php"), path.join(d, "Foo.php"))).ok, true);
  assert.deepEqual(fs.readdirSync(d), ["Foo.php"]);
});

test("movePath 只改大小寫：資料夾", async (t) => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, "lib"));
  assert.equal((await movePath(exec, path.join(d, "lib"), path.join(d, "Lib"))).ok, true);
  assert.deepEqual(fs.readdirSync(d), ["Lib"]);
});

const existsCase = (label, setup) => test(`movePath 目的已存在：${label}`, async (t) => {
  const d = tmp(t);
  w(path.join(d, "src"), "s");
  setup(d);
  const before = snapshot(d);
  const r = await movePath(exec, path.join(d, "src"), path.join(d, "dst"));
  assert.equal(r.ok, false);
  assert.equal(r.code, "exists");
  assert.deepEqual(snapshot(d), before);
});

existsCase("一般檔案", (d) => w(path.join(d, "dst"), "old"));
existsCase("空資料夾", (d) => fs.mkdirSync(path.join(d, "dst")));
existsCase("非空資料夾", (d) => { fs.mkdirSync(path.join(d, "dst")); w(path.join(d, "dst/in"), "in"); });
existsCase("符號連結", (d) => { w(path.join(d, "real")); fs.symlinkSync("real", path.join(d, "dst")); });
existsCase("壞掉的符號連結", (d) => fs.symlinkSync("nowhere", path.join(d, "dst")));

test("movePath 檔案移到既有資料夾名稱：不會移進去", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a.js"), "a");
  fs.mkdirSync(path.join(d, "b.js"));
  const before = snapshot(d);
  const r = await movePath(exec, path.join(d, "a.js"), path.join(d, "b.js"));
  assert.equal(r.code, "exists");
  assert.deepEqual(snapshot(d), before);
});

test("movePath 目的是來源的硬連結：同資料夾", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a"), "a");
  fs.linkSync(path.join(d, "a"), path.join(d, "b"));
  const before = snapshot(d);
  const r = await movePath(exec, path.join(d, "a"), path.join(d, "b"));
  assert.equal(r.code, "exists");
  assert.deepEqual(snapshot(d), before);
});

test("movePath 目的是來源的硬連結：不同資料夾", async (t) => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, "x"));
  fs.mkdirSync(path.join(d, "y"));
  w(path.join(d, "x/a"), "a");
  fs.linkSync(path.join(d, "x/a"), path.join(d, "y/b"));
  const before = snapshot(d);
  const r = await movePath(exec, path.join(d, "x/a"), path.join(d, "y/b"));
  assert.equal(r.code, "exists");
  assert.deepEqual(snapshot(d), before);
});

test("movePath 只差大小寫的兩個獨立硬連結", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a.js"), "a");
  try { fs.linkSync(path.join(d, "a.js"), path.join(d, "A.js")); } catch { /* 下面的 readdir 判斷 */ }
  if (fs.readdirSync(d).length !== 2) return t.skip("磁碟不分大小寫");
  const before = snapshot(d);
  const r = await movePath(exec, path.join(d, "a.js"), path.join(d, "A.js"));
  assert.equal(r.code, "exists");
  assert.deepEqual(snapshot(d), before);
});

test("movePath 來源不存在", async (t) => {
  const d = tmp(t);
  const r = await movePath(exec, path.join(d, "nope"), path.join(d, "dst"));
  assert.equal(r.ok, false);
  assert.equal(r.code, "missing");
  assert.deepEqual(snapshot(d), []);
});

test("movePath 目的的上層資料夾不存在", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a"), "a");
  const before = snapshot(d);
  const r = await movePath(exec, path.join(d, "a"), path.join(d, "nodir/b"));
  assert.equal(r.ok, false);
  assert.deepEqual(snapshot(d), before);
});

test("copyPath 檔案", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a"), "a");
  assert.deepEqual(await copyPath(exec, path.join(d, "a"), path.join(d, "b")), { ok: true });
  assert.deepEqual(snapshot(d), [["a", "file:a"], ["b", "file:a"]]);
  noLeftovers(d);
});

test("copyPath 含巢狀內容與符號連結的資料夾", async (t) => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, "src/sub"), { recursive: true });
  w(path.join(d, "src/sub/f"), "f");
  fs.symlinkSync("sub/f", path.join(d, "src/l"));
  fs.symlinkSync("nowhere", path.join(d, "src/broken"));
  assert.equal((await copyPath(exec, path.join(d, "src"), path.join(d, "dst"))).ok, true);
  const all = snapshot(d);
  const under = (p) => all.filter(([r]) => r.startsWith(`${p}/`)).map(([r, v]) => [r.slice(p.length + 1), v]);
  assert.deepEqual(under("dst"), under("src"));
  assert.equal(fs.lstatSync(path.join(d, "dst/l")).isSymbolicLink(), true);
  noLeftovers(d);
});

const copyExists = (label, setup) => test(`copyPath 目的已存在：${label}`, async (t) => {
  const d = tmp(t);
  w(path.join(d, "src"), "s");
  setup(d);
  const before = snapshot(d);
  const r = await copyPath(exec, path.join(d, "src"), path.join(d, "dst"));
  assert.equal(r.ok, false);
  assert.equal(r.code, "exists");
  assert.deepEqual(snapshot(d), before);
  noLeftovers(d);
});

copyExists("檔案", (d) => w(path.join(d, "dst"), "old"));
copyExists("資料夾", (d) => { fs.mkdirSync(path.join(d, "dst")); w(path.join(d, "dst/in")); });
copyExists("壞掉的符號連結", (d) => fs.symlinkSync("nowhere", path.join(d, "dst")));

test("copyPath 來源不存在", async (t) => {
  const d = tmp(t);
  const r = await copyPath(exec, path.join(d, "nope"), path.join(d, "dst"));
  assert.equal(r.ok, false);
  assert.equal(r.code, "missing");
  assert.deepEqual(snapshot(d), []);
});

test("makeFile 建出長度 0 的檔", async (t) => {
  const d = tmp(t);
  assert.deepEqual(await makeFile(exec, path.join(d, "n.txt")), { ok: true });
  assert.equal(fs.statSync(path.join(d, "n.txt")).size, 0);
});

test("makeDir 建出空資料夾", async (t) => {
  const d = tmp(t);
  assert.deepEqual(await makeDir(exec, path.join(d, "n")), { ok: true });
  assert.deepEqual(fs.readdirSync(path.join(d, "n")), []);
});

test("名稱 -x 也成功", async (t) => {
  const d = tmp(t);
  assert.equal((await makeFile(exec, path.join(d, "-x"))).ok, true);
  assert.equal((await makeDir(exec, path.join(d, "-y"))).ok, true);
  assert.deepEqual(fs.readdirSync(d).sort(), ["-x", "-y"]);
});

for (const [name, make] of [["makeFile", makeFile], ["makeDir", makeDir]]) {
  for (const [label, setup] of [
    ["檔案", (d) => w(path.join(d, "t"), "old")],
    ["資料夾", (d) => { fs.mkdirSync(path.join(d, "t")); w(path.join(d, "t/in")); }],
    ["壞掉的符號連結", (d) => fs.symlinkSync("nowhere", path.join(d, "t"))],
  ]) {
    test(`${name} 目的已存在：${label}`, async (t) => {
      const d = tmp(t);
      setup(d);
      const before = snapshot(d);
      const r = await make(exec, path.join(d, "t"));
      assert.equal(r.ok, false);
      assert.equal(r.code, "exists");
      assert.deepEqual(snapshot(d), before);
    });
  }
}

test("找不到 perl：movePath 與 copyPath 回傳 failed", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a"), "a");
  const before = snapshot(d);
  const m = await movePath(noPerl, path.join(d, "a"), path.join(d, "b"));
  assert.equal(m.ok, false);
  assert.equal(m.code, "failed");
  const c = await copyPath(noPerl, path.join(d, "a"), path.join(d, "c"));
  assert.equal(c.ok, false);
  assert.equal(c.code, "failed");
  assert.deepEqual(snapshot(d), before);
  noLeftovers(d);
});

for (const [label, make] of [
  ["檔案", (d) => { w(path.join(d, "real")); fs.symlinkSync("real", path.join(d, "src")); }],
  ["資料夾", (d) => { fs.mkdirSync(path.join(d, "real")); fs.symlinkSync("real", path.join(d, "src")); }],
]) {
  test(`copyPath 來源本身是指向${label}的符號連結：複製出符號連結`, async (t) => {
    const d = tmp(t);
    make(d);
    const before = snapshot(d);
    assert.deepEqual(await copyPath(exec, path.join(d, "src"), path.join(d, "dst")), { ok: true });
    assert.equal(fs.lstatSync(path.join(d, "dst")).isSymbolicLink(), true);
    assert.equal(fs.readlinkSync(path.join(d, "dst")), "real");
    assert.deepEqual(snapshot(d).filter(([r]) => r !== "dst"), before);
    noLeftovers(d);
  });
}

test("failed 的 message 不會是空字串", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a"), "a");
  const silent = (program) => (cmd, args, opts) => (cmd === program ? Promise.resolve({ code: 1, stdout: "", stderr: "" }) : exec(cmd, args, opts));
  const dir = await makeDir(silent("mkdir"), path.join(d, "sub"));
  assert.equal(dir.code, "failed");
  assert.equal(dir.message, "mkdir exited 1");
  const moved = await movePath(silent("perl"), path.join(d, "a"), path.join(d, "b"));
  assert.equal(moved.code, "failed");
  assert.equal(moved.message, "perl exited 1");
  const copied = await copyPath(silent("cp"), path.join(d, "a"), path.join(d, "c"));
  assert.equal(copied.code, "failed");
  assert.equal(copied.message, "cp exited 1");
  const rejected = await makeDir(() => Promise.reject({}), path.join(d, "sub"));
  assert.equal(rejected.code, "failed");
  assert.equal(rejected.message, "could not run mkdir");
});

test("copyPath 搬移成功後 rmdir 失敗仍回傳 ok，且暫存資料夾被清掉", async (t) => {
  const d = tmp(t);
  w(path.join(d, "a"), "a");
  const rmdirRejects = (cmd, args, opts) => (cmd === "rmdir" ? Promise.reject(new Error("boom")) : exec(cmd, args, opts));
  assert.deepEqual(await copyPath(rmdirRejects, path.join(d, "a"), path.join(d, "b")), { ok: true });
  assert.equal(fs.readFileSync(path.join(d, "b"), "utf8"), "a");
  noLeftovers(d);
});

const TRASH = "/usr/bin/trash";
const PROJECT_FILE = "/path/to/project/a.js";

const fakeTrash = ({ exists = true, onTrash }) => {
  const calls = [];
  let present = exists;
  const fake = async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "sh") return { code: present ? 0 : 1 };
    if (cmd !== TRASH) throw new Error(`unexpected ${cmd}`);
    const r = await onTrash();
    if (r.code === 0 && r.gone !== false) present = false;
    return r;
  };
  fake.calls = calls;
  return fake;
};

const trashCalls = (fake) => fake.calls.filter(([cmd]) => cmd === TRASH);

test("trashPath 成功：只呼叫一次 trash，參數是 -s 加路徑", async () => {
  const fake = fakeTrash({ onTrash: async () => ({ code: 0 }) });
  assert.deepEqual(await trashPath(fake, PROJECT_FILE), { ok: true });
  assert.deepEqual(trashCalls(fake), [[TRASH, ["-s", PROJECT_FILE]]]);
});

test("trashPath 結束碼 0 但路徑還在", async () => {
  const fake = fakeTrash({ onTrash: async () => ({ code: 0, gone: false }) });
  assert.deepEqual(await trashPath(fake, PROJECT_FILE), { ok: false, code: "failed", message: "not moved to the Trash" });
});

test("trashPath 失敗：沒有 Code= 時取 stderr 第一行", async () => {
  const fake = fakeTrash({ onTrash: async () => ({ code: 1, stderr: "some reason\nmore" }) });
  assert.deepEqual(await trashPath(fake, PROJECT_FILE), { ok: false, code: "failed", message: "some reason" });
});

test("trashPath 失敗：取 Code=<數字> 引號裡的句子", async () => {
  const stderr = [
    '2026-12-03 16:02:11.385 trash[89593:81402305] # Error attempting to move /path/to/project/ro/locked.txt to the trash folder, Error Domain=NSCocoaErrorDomain Code=513 "“locked.txt” couldn’t be moved to the trash because you don’t have permission to access it." UserInfo={NSURL=file:///path/to/project/ro/locked.txt, NSUserStringVariant=Trash, NSUnderlyingError=0x1 {Error Domain=NSOSStatusErrorDomain Code=-5000 "afpAccessDenied: Insufficient access privileges for operation"}}',
    "Terminating due to errors.",
  ].join("\n");
  const fake = fakeTrash({ onTrash: async () => ({ code: 5, stderr }) });
  assert.deepEqual(await trashPath(fake, PROJECT_FILE), {
    ok: false,
    code: "failed",
    message: "“locked.txt” couldn’t be moved to the trash because you don’t have permission to access it.",
  });
});

test("trashPath 失敗：很長的單行 stderr 截成 200 字", async () => {
  const fake = fakeTrash({ onTrash: async () => ({ code: 5, stderr: `${"x".repeat(500)}\nTerminating due to errors.` }) });
  const r = await trashPath(fake, PROJECT_FILE);
  assert.equal(r.code, "failed");
  assert.equal(r.message, "x".repeat(200));
});

test("trashPath 失敗：stderr 是空的", async () => {
  const fake = fakeTrash({ onTrash: async () => ({ code: 1, stderr: "" }) });
  assert.deepEqual(await trashPath(fake, PROJECT_FILE), { ok: false, code: "failed", message: "trash exited 1" });
});

test("trashPath 路徑一開始就不存在", async () => {
  const fake = fakeTrash({ exists: false, onTrash: async () => ({ code: 0 }) });
  assert.equal((await trashPath(fake, PROJECT_FILE)).code, "missing");
  assert.deepEqual(trashCalls(fake), []);
});

test("trashPath exec 對 trash reject 且沒有訊息", async () => {
  const fake = fakeTrash({ onTrash: async () => { throw new Error(); } });
  const r = await trashPath(fake, PROJECT_FILE);
  assert.equal(r.code, "failed");
  assert.notEqual(r.message, "");
});

for (const bad of ["", "/", "src/a.js", "/path/to/project/", undefined, null, 42]) {
  test(`trashPath 拒絕 ${JSON.stringify(bad) ?? "undefined"}`, async () => {
    const fake = fakeTrash({ onTrash: async () => ({ code: 0 }) });
    assert.deepEqual(await trashPath(fake, bad), { ok: false, code: "failed", message: `refusing to delete ${String(bad)}` });
    assert.deepEqual(fake.calls, []);
  });
}

test("真的丟進垃圾桶", { skip: process.env.AIDEA_TEST_TRASH !== "1" }, async (t) => {
  const d = tmp(t);
  const file = path.join(d, `aidea-trash-test-${Math.random().toString(36).slice(2)}.txt`);
  w(file);
  assert.deepEqual(await trashPath(exec, file), { ok: true });
  assert.equal(fs.existsSync(file), false);
});
