#!/usr/bin/env node
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";

function runOrExit(cmd, args, label) {
  console.log(`\n→ ${label}...`);
  const res = spawnSync(cmd, args, { stdio: "inherit", cwd: root });
  if (res.status !== 0) {
    console.error(`\n✖ Failed during: ${label}`);
    process.exit(res.status ?? 1);
  }
}

if (!fs.existsSync(path.join(root, "node_modules"))) {
  runOrExit(npmCmd, ["install", "--no-audit", "--no-fund"], "Installing dependencies");
}

if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) {
  runOrExit(npmCmd, ["run", "build"], "Building production bundle");
}

const port = process.env.PORT || "3000";
console.log(`\n⚖️  Deposition Contradiction Detector starting on http://localhost:${port}`);
console.log("   Bundled cases run immediately in Reference Replay mode.");
console.log("   Set ANTHROPIC_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY) in .env.local for live custom transcripts.\n");

const child = spawn(npxCmd, ["next", "start", "-p", port], { stdio: "inherit", cwd: root });
child.on("exit", (code) => process.exit(code ?? 0));
