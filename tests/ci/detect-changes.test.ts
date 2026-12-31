import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const detectorScript = join(
  repositoryRoot,
  ".github/actions/detect-changes/detect-changes.sh"
);

it("requires a nonempty, complete docs-only diff before skipping checks", () => {
  const repositoryDirectory = mkdtempSync(
    join(tmpdir(), "browser-toolkit-detect-changes-")
  );
  const outputPath = join(repositoryDirectory, ".git/test-output");
  const environment = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    PATH: process.env.PATH ?? "",
  };
  const git = (...args: string[]): string =>
    execFileSync("git", args, {
      cwd: repositoryDirectory,
      encoding: "utf8",
      env: environment,
    });
  const writeFile = (path: string, contents: string): void => {
    const absolutePath = join(repositoryDirectory, path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, contents);
  };
  const commit = (message: string): string => {
    git("add", "--all");
    git("commit", "--message", message);
    return git("rev-parse", "HEAD").trim();
  };
  const detect = (
    baseSha: string,
    headSha: string,
    eventName = "pull_request"
  ): string => {
    writeFileSync(outputPath, "");
    execFileSync("bash", [detectorScript], {
      cwd: repositoryDirectory,
      encoding: "utf8",
      env: {
        ...environment,
        DETECT_EVENT_NAME: eventName,
        DETECT_PULL_REQUEST_BASE_SHA: baseSha,
        GITHUB_OUTPUT: outputPath,
        GITHUB_SHA: headSha,
      },
    });
    return readFileSync(outputPath, "utf8");
  };

  try {
    git("init", "--initial-branch=main");
    git("config", "user.name", "Detect Changes Test");
    git("config", "user.email", "detect-changes@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFile("src/app.ts", "export const value = 1;\n");
    writeFile("docs/guide.md", "Initial guide.\n");
    const baseSha = commit("base");

    writeFile("docs/guide.md", "Updated guide.\n");
    const docsHeadSha = commit("documentation");
    expect(detect(baseSha, docsHeadSha)).toBe("docs-only=true\n");

    expect(detect(docsHeadSha, docsHeadSha)).toBe("docs-only=false\n");
    expect(detect("0".repeat(40), docsHeadSha)).toBe("docs-only=false\n");
    expect(detect(baseSha, docsHeadSha, "workflow_dispatch")).toBe(
      "docs-only=false\n"
    );

    git("mv", "src/app.ts", "docs/app.md");
    const renameHeadSha = commit("rename source into docs");
    expect(detect(baseSha, renameHeadSha)).toBe("docs-only=false\n");

    expect(detect("a".repeat(40), renameHeadSha)).toBe("docs-only=false\n");
  } finally {
    rmSync(repositoryDirectory, { force: true, recursive: true });
  }
});
