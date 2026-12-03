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
const firstLine = (text) => String(text ?? "").split("\n")[0];
const errorMessage = (e) => (e && e.message) || String(e);

const present = async (exec, p) => (await exec("sh", ["-c", PRESENT, "sh", p])).code === 0;

const runCreate = async (exec, p, cmd, args) => {
  try {
    const r = await exec(cmd, args);
    if (r.code === 0) return ok();
    return (await present(exec, p)) ? fail("exists") : fail("failed", firstLine(r.stderr));
  } catch (e) {
    return fail("failed", errorMessage(e));
  }
};

export const makeDir = (exec, p) => runCreate(exec, p, "mkdir", ["--", p]);

export const makeFile = (exec, p) => runCreate(exec, p, "sh", ["-c", "set -C; : > \"$1\"", "sh", p]);

export const movePath = async (exec, from, to) => {
  try {
    const r = await exec("perl", ["-e", MOVE_SCRIPT, "--", from, to], { timeout: 10000 });
    if (r.code === 0) return ok();
    const code = EXIT_CODES[r.code];
    return code ? fail(code) : fail("failed", firstLine(r.stderr));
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
    const made = await exec("mkdir", ["--", tmp]);
    if (made.code !== 0) {
      const failure = fail("failed", firstLine(made.stderr));
      tmp = null;
      return failure;
    }

    const copied = await exec("cp", ["-R", "--", from, `${tmp}/`], { timeout: 120000 });
    if (copied.code !== 0) return await cleanup(exec, tmp, fail("failed", firstLine(copied.stderr)));

    const moved = await movePath(exec, join(tmp, basename(from)), to);
    if (!moved.ok) return await cleanup(exec, tmp, moved);

    await exec("rmdir", ["--", tmp]);
    return ok();
  } catch (e) {
    return tmp ? cleanup(exec, tmp, fail("failed", errorMessage(e))) : fail("failed", errorMessage(e));
  }
};

const cleanup = async (exec, tmp, result) => {
  try {
    await exec("rm", ["-rf", "--", tmp]);
  } catch {
    // 清不掉也要把原本的失敗原因回報出去
  }
  return result;
};
