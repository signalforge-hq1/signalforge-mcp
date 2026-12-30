#!/usr/bin/env node
// Build a self-contained Claude Desktop extension in release/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "signalforge-mcpb-"));
const npm = process.env.npm_execpath;
const windows = process.platform === "win32";

function run(command, args, opts = {}) {
  execFileSync(command, args, { stdio: "inherit", cwd: root, ...opts });
}
function runNpm(args, cwd = root) {
  if (npm && npm.endsWith(".js")) run(process.execPath, [npm, ...args], { cwd });
  else run(windows ? "npm.cmd" : "npm", args, { cwd, shell: windows });
}
function mcpb(args) {
  if (process.env.MCPB_CLI) run(process.execPath, [path.resolve(process.env.MCPB_CLI), ...args]);
  else runNpm(["exec", "--yes", "--package=@anthropic-ai/mcpb@2.1.2", "--", "mcpb", ...args]);
}

try {
  runNpm(["run", "build"]);
  for (const file of ["manifest.json", "package.json", "package-lock.json", "README.md", "LICENSE"]) {
    fs.copyFileSync(path.join(root, file), path.join(temp, file));
  }
  fs.cpSync(path.join(root, "dist"), path.join(temp, "dist"), { recursive: true });
  runNpm(["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], temp);
  mcpb(["validate", path.join(temp, "manifest.json")]);
  const release = path.join(root, "release");
  fs.mkdirSync(release, { recursive: true });
  const output = path.join(release, `signalforge-mcp-${pkg.version}.mcpb`);
  mcpb(["pack", temp, output]);
  console.log(output);
  console.log("sha256: " + createHash("sha256").update(fs.readFileSync(output)).digest("hex"));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
