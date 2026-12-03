// mv -n 會把檔案移進同名資料夾，rename(2) 對同一檔案的兩個硬連結會假裝成功，
// 所以先用 O_EXCL 或 mkdir 佔住目的，再 rename 蓋上去。
const MOVE_SCRIPT = String.raw`
use strict; use Fcntl; use File::Basename; use Errno qw(EXDEV);
my ($from, $to) = @ARGV;
my @f = lstat($from) or exit 2;
my @t = lstat($to);
sub names { opendir(my $d, $_[0]) or exit 1; my %n = map { $_ => 1 } readdir($d); closedir($d); \%n }
if (@t && $t[0] == $f[0] && $t[1] == $f[1]) {
  exit 17 unless dirname($from) eq dirname($to);
  my $n = names(dirname($from));
  exit 17 if $n->{basename($to)} || !$n->{basename($from)};
  rename($from, $to) or do { print STDERR "$!\n"; exit 1 };
  $n = names(dirname($to));
  exit(($n->{basename($to)} && !$n->{basename($from)}) ? 0 : 1);
}
exit 17 if @t;
my $isdir = -d $from && !-l $from;
if ($isdir) { mkdir($to) or exit($!{EEXIST} ? 17 : do { print STDERR "$!\n"; 1 }); }
else { sysopen(my $h, $to, O_WRONLY | O_CREAT | O_EXCL) or exit($!{EEXIST} ? 17 : do { print STDERR "$!\n"; 1 }); close($h); }
if (!rename($from, $to)) {
  my $xdev = $!{EXDEV}; my $e = "$!";
  $isdir ? rmdir($to) : unlink($to);
  print STDERR "$e\n"; exit($xdev ? 18 : 1);
}
`;

const EXIT_CODES = { 17: "exists", 2: "missing", 18: "xdev" };
const PRESENT = '[ -e "$1" ] || [ -L "$1" ]';

const dirname = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
const basename = (p) => p.slice(p.lastIndexOf("/") + 1);
const join = (dir, name) => `${dir}/${name}`;

const ok = () => ({ ok: true });
const fail = (code, message = "") => ({ ok: false, code, message });
const errorMessage = (e) => e.message;
const exitedWith = (program, r) => String(r.stderr ?? "").split("\n")[0] || `${program} exited ${r.code}`;

// 被拒絕時的錯誤可能沒有訊息，補上程式名稱才不會在畫面上出現空白的原因。
const run = async (exec, program, args, opts) => {
  try {
    return await exec(program, args, opts);
  } catch (e) {
    throw new Error((e && e.message) || `could not run ${program}`);
  }
};

const present = async (exec, p) => (await run(exec, "sh", ["-c", PRESENT, "sh", p])).code === 0;

const runCreate = async (exec, p, cmd, args) => {
  try {
    const r = await run(exec, cmd, args);
    if (r.code === 0) return ok();
    return (await present(exec, p)) ? fail("exists") : fail("failed", exitedWith(cmd, r));
  } catch (e) {
    return fail("failed", errorMessage(e));
  }
};

export const makeDir = (exec, p) => runCreate(exec, p, "mkdir", ["--", p]);

export const makeFile = (exec, p) => runCreate(exec, p, "sh", ["-c", "set -C; : > \"$1\"", "sh", p]);

export const movePath = async (exec, from, to) => {
  try {
    const r = await run(exec, "perl", ["-e", MOVE_SCRIPT, "--", from, to], { timeout: 10000 });
    if (r.code === 0) return ok();
    const code = EXIT_CODES[r.code];
    return code ? fail(code) : fail("failed", exitedWith("perl", r));
  } catch (e) {
    return fail("failed", errorMessage(e));
  }
};

const randomSuffix = () => Math.random().toString(36).slice(2, 8).padEnd(6, "0");

export const copyPath = async (exec, from, to) => {
  let tmp = null;
  try {
    if (await present(exec, to)) return fail("exists");
    if (!(await present(exec, from))) return fail("missing");

    // 先複製到同資料夾的暫存目錄再精確搬移，cp -R 不會拒絕覆蓋既有檔案。
    tmp = join(dirname(to), `.aidea-paste-${Date.now().toString(36)}${randomSuffix()}`);
    const made = await run(exec, "mkdir", ["--", tmp]);
    if (made.code !== 0) {
      const failure = fail("failed", exitedWith("mkdir", made));
      tmp = null;
      return failure;
    }

    const copied = await run(exec, "cp", ["-R", "--", from, `${tmp}/`], { timeout: 120000 });
    if (copied.code !== 0) return await cleanup(exec, tmp, fail("failed", exitedWith("cp", copied)));

    const moved = await movePath(exec, join(tmp, basename(from)), to);
    if (!moved.ok) return await cleanup(exec, tmp, moved);

    // 搬移成功就代表複製完成，收尾的失敗不能把結果改成失敗。
    try {
      const removed = await run(exec, "rmdir", ["--", tmp]);
      if (removed.code !== 0) await cleanup(exec, tmp, null);
    } catch {
      await cleanup(exec, tmp, null);
    }
    return ok();
  } catch (e) {
    return tmp ? cleanup(exec, tmp, fail("failed", errorMessage(e))) : fail("failed", errorMessage(e));
  }
};

const cleanup = async (exec, tmp, result) => {
  try {
    await run(exec, "rm", ["-rf", "--", tmp]);
  } catch {
    // 清不掉也要把原本的失敗原因回報出去
  }
  return result;
};

const TRASH_PROGRAM = "/usr/bin/trash";
const TRASH_MESSAGE_LIMIT = 200;

// trash 失敗時的 stderr 是一整行很長的 Cocoa 錯誤，只有引號裡的句子是給人看的。
const trashFailureMessage = (r) => {
  const stderr = String(r.stderr ?? "");
  const sentence = /Code=\d+ "([^"]+)"/.exec(stderr);
  if (sentence) return sentence[1];
  const firstLine = stderr.split("\n")[0].slice(0, TRASH_MESSAGE_LIMIT);
  return firstLine || `trash exited ${r.code}`;
};

// 拒絕相對路徑與根目錄，避免呼叫端的 bug 變成丟掉不該丟的東西。
const isTrashable = (p) => typeof p === "string" && p.startsWith("/") && p !== "/" && !p.endsWith("/");

export const trashPath = async (exec, p) => {
  if (!isTrashable(p)) return fail("failed", `refusing to delete ${String(p)}`);
  try {
    if (!(await present(exec, p))) return fail("missing");
    const r = await run(exec, TRASH_PROGRAM, ["-s", p], { timeout: 30000 });
    if (r.code !== 0) return fail("failed", trashFailureMessage(r));
    return (await present(exec, p)) ? fail("failed", "not moved to the Trash") : ok();
  } catch (e) {
    return fail("failed", errorMessage(e));
  }
};
