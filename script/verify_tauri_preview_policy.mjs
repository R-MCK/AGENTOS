#!/usr/bin/env node
// Fail-closed static policy checks for the Tauri preview. This deliberately
// examines application-owned source/artifacts only; it is not a claim to
// inspect framework IPC inside Tauri's compiled executable or live traffic.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const require = createRequire(path.join(rootDir, "ui", "package.json"));
const ts = require("typescript");

const forbiddenIdentifiers = new Set([
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "invoke",
  "__TAURI_INTERNALS__",
]);
const sourceExtensions = new Set([".ts", ".tsx"]);
const tauriSurfaceExtensions = new Set([".rs", ".toml", ".json", ".yaml", ".yml"]);
const artifactExtensions = new Set([".js", ".mjs", ".cjs", ".html", ".css"]);

const credentialAssignment = /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key|password)\b\s*(?::\s*[^=;\n\x22\x27\x60]+)?\s*[:=]\s*[\x22\x27\x60][^\x22\x27\x60\s]{8,}/i;
const recognizableCredential = /(?:Bearer\s+[A-Za-z0-9._~-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:^|[^A-Za-z0-9_])(?:ghp_|github_pat_|sk-(?:proj-)?|rk-|pk_live_|xox[baprs]-)[A-Za-z0-9_=-]{8,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/;
const artifactTransport = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|invoke|__TAURI_INTERNALS__)\b|@tauri-apps(?:\/|["\x27])/;
const allowedArtifactOrigins = new Set([
  "https://react.dev/errors/",
  "https://base-ui.com/production-error",
  "http://json-schema.org/draft-04/schema#",
  "http://json-schema.org/draft-07/schema#",
  "https://json-schema.org/draft/2020-12/schema",
  "http://www.w3.org/1998/Math/MathML",
  "http://www.w3.org/1999/xlink",
  "http://www.w3.org/2000/svg",
  "http://www.w3.org/XML/1998/namespace",
  "http://[${e}]",
  "http://[${n.value}]",
]);

function fail(message) {
  throw new Error(message);
}

function regularFiles(paths, extensions) {
  const files = [];
  const visit = (entry) => {
    const stat = fs.lstatSync(entry);
    if (stat.isSymbolicLink()) fail(`${entry} must not be a symlink in a fail-closed policy scan`);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(entry, { withFileTypes: true })) visit(path.join(entry, child.name));
      return;
    }
    if (stat.isFile() && extensions.has(path.extname(entry).toLowerCase())) files.push(entry);
  };
  for (const entry of paths) visit(path.resolve(entry));
  return files.sort();
}

function isProductionUiSource(file) {
  return sourceExtensions.has(path.extname(file).toLowerCase()) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path.basename(file));
}

function assertNoCredentials(text, label) {
  if (credentialAssignment.test(text) || recognizableCredential.test(text)) {
    fail(`${label} contains an embedded credential pattern`);
  }
}

function staticString(node) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(node.left);
    const right = staticString(node.right);
    return left === null || right === null ? null : left + right;
  }
  return null;
}

function assertNoTransportReferences(text, label) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true, label.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) && node.text.startsWith("@tauri-apps/")) {
      fail(`${label} imports a Tauri transport API`);
    }
    if (ts.isPropertyAccessExpression(node) && forbiddenIdentifiers.has(node.name.text)) {
      fail(`${label} references forbidden transport property ${node.name.text}`);
    }
    if (ts.isElementAccessExpression(node) && forbiddenIdentifiers.has(staticString(node.argumentExpression))) {
      fail(`${label} references forbidden computed transport property`);
    }
    if (ts.isIdentifier(node) && forbiddenIdentifiers.has(node.text)) {
      fail(`${label} references forbidden transport identifier ${node.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function assertCapabilitiesDirectory(capabilitiesDir) {
  const expected = path.resolve(capabilitiesDir, "default.json");
  const files = [];
  const visit = (entry) => {
    const stat = fs.lstatSync(entry);
    if (stat.isSymbolicLink()) fail(`${entry} must not be a symlink in a fail-closed policy scan`);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(entry, { withFileTypes: true })) visit(path.join(entry, child.name));
    } else if (stat.isFile()) {
      files.push(entry);
    }
  };
  visit(path.resolve(capabilitiesDir));
  files.sort();
  if (files.length !== 1 || files[0] !== expected) fail("capabilities directory must contain exactly default.json and no other regular file");
}

function assertAllowedArtifactOrigins(text, label) {
  const origins = text.match(/https?:\/\/[^\s"'`\\]+/g) ?? [];
  if (origins.some(origin => !allowedArtifactOrigins.has(origin))) {
    fail(`${label} contains a non-allow-listed remote origin`);
  }
}

function assertFails(label, check) {
  try {
    check();
  } catch {
    return;
  }
  fail(`self-test did not reject ${label}`);
}

function selfTest() {
  for (const sample of [
    "globalThis['fetch']('/v1/control-plane/snapshot')",
    "globalThis['fe' + 'tch']('/v1/control-plane/snapshot')",
    "window.fetch?.('/v1/control-plane/snapshot')",
    "const request = globalThis.fetch; request('/v1/control-plane/snapshot')",
    "new window['WebSocket']('ws://localhost:5173')",
    "new EventSource('/v1/control-plane/events')",
    "new XMLHttpRequest()",
    "import { invoke as call } from '@tauri-apps/api/core'",
    "await import('@tauri-apps/api/core')",
  ]) assertFails("a transport reference", () => assertNoTransportReferences(sample, "fixture.ts"));

  assertNoTransportReferences('const note = "fetch"; // globalThis["fetch"]', "comment-only.ts");
  if (isProductionUiSource("App.test.tsx")) fail("self-test did not exclude a test file");
  assertFails("a Rust credential sample", () => assertNoCredentials('const API_KEY: &str = "redacted-test-value";', "fixture.rs"));
  assertAllowedArtifactOrigins('const endpoint = `http://[${e}]`;', "vendor.js");
  assertFails("a bracketed IPv6 endpoint", () => assertAllowedArtifactOrigins('const endpoint = "http://[2001:db8::1]/";', "fixture.js"));

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-tauri-policy-"));
  try {
    fs.writeFileSync(path.join(tempDir, "default.json"), "{}");
    assertCapabilitiesDirectory(tempDir);
    fs.writeFileSync(path.join(tempDir, "unexpected.TOML"), "");
    assertFails("an extra capability file", () => assertCapabilitiesDirectory(tempDir));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function main() {
  const [mode, ...paths] = process.argv.slice(2);
  if (mode === "self-test") return selfTest();
  if (paths.length === 0) fail("policy mode requires at least one path");
  if (mode === "source") {
    for (const file of regularFiles(paths, sourceExtensions).filter(isProductionUiSource)) {
      const text = fs.readFileSync(file, "utf8");
      assertNoTransportReferences(text, file);
      assertNoCredentials(text, file);
    }
    return;
  }
  if (mode === "tauri-surface") {
    for (const file of regularFiles(paths, tauriSurfaceExtensions)) assertNoCredentials(fs.readFileSync(file, "utf8"), file);
    return;
  }
  if (mode === "artifact") {
    for (const file of regularFiles(paths, artifactExtensions)) {
      const text = fs.readFileSync(file, "utf8");
      if (artifactTransport.test(text)) fail(`${file} contains a forbidden transport token`);
      assertNoCredentials(text, file);
      assertAllowedArtifactOrigins(text, file);
    }
    return;
  }
  if (mode === "capabilities") return assertCapabilitiesDirectory(paths[0]);
  fail(`unknown policy mode ${mode}`);
}

try {
  main();
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : "preview policy failed"}`);
  process.exit(1);
}
