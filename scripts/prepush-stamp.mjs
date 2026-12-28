import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

const [, , name, separator, ...command] = process.argv;

if (!name || separator !== "--" || command.length === 0) {
  console.error(
    "usage: node scripts/prepush-stamp.mjs <name> -- <command> [args...]"
  );
  process.exit(2);
}

const IGNORED_UNTRACKED = new Set([".storybook/storybook.lock"]);
const QUOTED_PATH = /^"(.*)"$/;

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

function treeClean() {
  const result = runGit(["status", "--porcelain", "--untracked-files=all"]);
  if (result.status !== 0) {
    return false;
  }
  return result.stdout
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .every((line) => {
      if (!line.startsWith("?? ")) {
        return false;
      }
      const path = line
        .slice(3)
        .trim()
        .replace(QUOTED_PATH, "$1")
        .split(sep)
        .join("/");
      return IGNORED_UNTRACKED.has(path);
    });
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

function collectFiles(dir, base, acc) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (collectFiles(full, base, acc) === null) {
        return null;
      }
    } else if (entry.isFile()) {
      acc.push(relative(base, full));
    }
  }
  return acc;
}

function distHash() {
  const files = collectFiles("dist", "dist", []);
  if (files === null) {
    return null;
  }
  const hash = createHash("sha256");
  for (const file of files) {
    let content;
    try {
      content = readFileSync(join("dist", file));
    } catch {
      return null;
    }
    hash.update(file.split(sep).join("/"));
    hash.update("\0");
    hash.update(content);
    hash.update("\0");
  }
  return hash.digest("hex");
}

function readStamp(stampFile) {
  try {
    return readFileSync(stampFile, "utf8").split("\n");
  } catch {
    return null;
  }
}

function stampMatches(stampFile) {
  if (stampFile === null || !existsSync(stampFile)) {
    return false;
  }
  const lines = readStamp(stampFile);
  if (lines === null) {
    return false;
  }
  if (name !== "build") {
    return true;
  }
  const stored = lines[1] ?? "";
  if (stored.length === 0) {
    return false;
  }
  return distHash() === stored;
}

const sha = headSha();
if (sha === null || !treeClean()) {
  runCommand();
}

const path = stampPath(sha);
if (stampMatches(path)) {
  console.log(`prepush-stamp: skipping ${name} (${sha})`);
  process.exit(0);
}

const result = spawnSync(command[0], command.slice(1), { stdio: "inherit" });
if (result.error || result.status !== 0) {
  process.exit(result.error ? 1 : (result.status ?? 1));
}

if (path !== null && treeClean()) {
  mkdirSync(dirname(path), { recursive: true });
  const outputHash = name === "build" ? distHash() : null;
  writeFileSync(path, `${sha}\n${outputHash ?? ""}\n`);
}
