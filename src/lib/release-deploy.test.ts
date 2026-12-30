import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const MANIFEST = ".release-please-manifest.json";
/** What Vercel makes of the command's exit code. */
const SKIPPED = 0;
const BUILT = 1;

const { ignoreCommand } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  ignoreCommand: string;
};

// Git hooks export GIT_DIR and the like, which would aim at the real repository.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
) as NodeJS.ProcessEnv;

let repo: string;

function sh(script: string) {
  execFileSync("/bin/bash", ["-ec", script], { cwd: repo, env, stdio: "pipe" });
}

function commit(file: string, content: string) {
  writeFileSync(join(repo, file), content);
  sh(`git add -- ${file} && git commit -qm "change ${file}"`);
}

function exitCode(branch: string) {
  return spawnSync("/bin/bash", ["-c", ignoreCommand], {
    cwd: repo,
    env: { ...env, VERCEL_GIT_COMMIT_REF: branch },
  }).status;
}

describe("the production deployment filter (vercel.json)", () => {
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "release-deploy-"));
    sh(
      "git init -qb main && git config user.name t && git config user.email t@t && git config commit.gpgsign false",
    );
    commit(MANIFEST, "1.0.0");
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("skips an ordinary merge on main", () => {
    commit("app.ts", "change");

    expect(exitCode("main")).toBe(SKIPPED);
  });

  it("builds a squashed release", () => {
    commit(MANIFEST, "1.1.0");

    expect(exitCode("main")).toBe(BUILT);
  });

  it("builds a release merged with a merge commit", () => {
    sh("git switch -qc release");
    commit(MANIFEST, "1.1.0");
    sh("git switch -q main");
    commit("app.ts", "change");
    sh("git merge -q --no-ff -m release release");

    expect(exitCode("main")).toBe(BUILT);
  });

  it("skips the merge that follows a release", () => {
    commit(MANIFEST, "1.1.0");
    commit("app.ts", "change");

    expect(exitCode("main")).toBe(SKIPPED);
  });

  it("builds every other branch", () => {
    commit("app.ts", "change");

    expect(exitCode("feat/anything")).toBe(BUILT);
  });

  it("never builds the branches without a preview", () => {
    expect(exitCode("release-please--branches--main")).toBe(SKIPPED);
    expect(exitCode("dependabot/npm_and_yarn/next")).toBe(SKIPPED);
  });

  it("builds when there is nothing to compare with", () => {
    expect(exitCode("main")).toBe(BUILT);
  });
});
