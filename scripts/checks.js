import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { basename, join } from "node:path";
import { build, preview } from "vite";
import { chromium } from "playwright";

// Every tests/<area>/*-check.js is a suite, known by its file name.
const paths = new Map(
  readdirSync("tests", { recursive: true })
    .filter((path) => path.endsWith("-check.js"))
    .map((path) => [basename(path), join("tests", path)]),
);
const available = [...paths.keys()].sort();
const args = process.argv.slice(2);
const shard = args[0]?.match(/^--shard=(\d+)\/(\d+)$/);
let suites = args.length ? args.map((name) => basename(name)) : available;
if (shard) {
  const [, index, total] = shard.map(Number);
  if (args.length !== 1 || index < 1 || index > total)
    throw Error("Invalid shard");
  suites = available.filter((_, i) => i % total === index - 1);
}
if (!suites.length || suites.some((name) => !available.includes(name)))
  throw Error("Choose from " + available.join(", "));

const env = { ...process.env };
env.CHROMIUM ||= [
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
  chromium.executablePath(),
].find(existsSync);
if (!existsSync(env.CHROMIUM))
  throw Error("Set CHROMIUM or run npx playwright install chromium");
let server;
const results = [];
try {
  if (!env.URL) {
    await build({ base: "./" });
    server = await preview({
      preview: { host: "127.0.0.1", port: 0, open: false },
    });
    env.URL = server.resolvedUrls.local[0];
  }
  for (const suite of suites) {
    console.log(
      process.env.GITHUB_ACTIONS ? "::group::" + suite : "\nRunning " + suite,
    );
    const start = Date.now();
    const child = spawn(process.execPath, [paths.get(suite)], {
      env,
      stdio: "inherit",
      timeout: 600000,
    });
    const [code, signal] = await once(child, "close");
    const status = code === 0 ? "Passed" : "Failed (" + (signal || code) + ")";
    results.push([suite, status, Math.round((Date.now() - start) / 1000)]);
    if (process.env.GITHUB_ACTIONS) {
      console.log("::endgroup::");
      if (code !== 0)
        console.log("::error file=" + paths.get(suite) + "::" + status + " in " + suite);
    }
    if (code !== 0) process.exitCode = 1;
  }
} finally {
  await server?.close();
  const summary = [
    "## CAD checks",
    "",
    "| Suite | Result | Seconds |",
    "|---|---|---:|",
    ...results.map((row) => "| " + row.join(" | ") + " |"),
    "",
  ].join("\n");
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
