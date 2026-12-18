#!/usr/bin/env node
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

function newestMtime(dir) {
  let max = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) max = Math.max(max, newestMtime(full));
    else max = Math.max(max, fs.statSync(full).mtimeMs);
  }
  return max;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port);
  });
}

async function pickPort(startPort) {
  for (let p = startPort; p <= startPort + 50; p++) {
    if (await isPortFree(p)) return p;
  }
  throw new Error(`No free port found between ${startPort} and ${startPort + 50}`);
}

if (!fs.existsSync(path.join(root, "node_modules"))) {
  const hasLock = fs.existsSync(path.join(root, "package-lock.json"));
  runOrExit(npmCmd, [hasLock ? "ci" : "install", "--no-audit", "--no-fund"], "Installing dependencies");
}

const buildIdPath = path.join(root, ".next", "BUILD_ID");
const needsBuild =
  !fs.existsSync(buildIdPath) || newestMtime(path.join(root, "src")) > fs.statSync(buildIdPath).mtimeMs;

if (needsBuild) {
  runOrExit(npmCmd, ["run", "build"], "Building production bundle");
}

const basePort = Number(process.env.PORT || "3000");
const port = await pickPort(basePort);

console.log(`\n⚖️  Deposition Contradiction Detector`);
console.log(`   URL: http://localhost:${port}`);
console.log("   6 bundled cases work immediately offline in Sample Mode.");
console.log("   For live custom transcripts: click 'API Key' in the app or set a key in .env.local.\n");

const child = spawn(npxCmd, ["next", "start", "-p", String(port)], { stdio: "inherit", cwd: root });
child.on("exit", (code) => process.exit(code ?? 0));
