import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [, , name, separator, ...command] = process.argv;

if (!name || separator !== "--" || command.length === 0) {
  console.error(
    "usage: node scripts/prepush-stamp.mjs <name> -- <command> [args...]"
  );
  process.exit(2);
}

function runGit(args) {
  return spawnSync("git", args, { encoding: "utf8" });
}

function runCommand() {
  const result = spawnSync(command[0], command.slice(1), {
    stdio: "inherit",
  });
  if (result.error) {
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}

function headSha() {
  const result = runGit(["rev-parse", "HEAD"]);
  if (result.status !== 0) {
    return null;
  }
  const sha = result.stdout.trim();
  return sha.length > 0 ? sha : null;
}

function trackedTreeClean() {
  const result = runGit(["status", "--porcelain", "--untracked-files=no"]);
  return result.status === 0 && result.stdout.trim().length === 0;
}

function stampPath(commit) {
  const result = runGit(["rev-parse", "--git-path", "info"]);
  if (result.status !== 0) {
    return null;
  }
  const infoDir = result.stdout.trim();
  if (infoDir.length === 0) {
    return null;
  }
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "-");
  return join(infoDir, `prepush-stamp-${safeName}-${commit}`);
}

const sha = headSha();
if (sha === null || !trackedTreeClean()) {
  runCommand();
}

const path = stampPath(sha);
if (path !== null && existsSync(path)) {
  console.log(`prepush-stamp: skipping ${name} (${sha})`);
  process.exit(0);
}

const result = spawnSync(command[0], command.slice(1), { stdio: "inherit" });
if (result.error || result.status !== 0) {
  process.exit(result.error ? 1 : (result.status ?? 1));
}

if (path !== null && trackedTreeClean()) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${sha}\n`);
}
