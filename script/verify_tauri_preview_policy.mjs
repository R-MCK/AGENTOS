#!/usr/bin/env node
// Fail-closed static policy checks for the Tauri preview. App-owned source is
// an exact syntax-local allowlist: no transport identifiers, dynamic imports,
// code creation, computed global access, navigation, or URL-scheme fragments.
// A fresh ui/dist AST inventory checks statically observable forbidden markers,
// calls, constructors, imports, routes, credentials, and origins. It permits
// exact inert vendor constants and direct defaultView fallback reads while
// guarding aliases from those reads; it is not arbitrary-JS interprocedural
// proof. Live traffic and compiled framework IPC remain outside this gate.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const require = createRequire(path.join(rootDir, "ui", "package.json"));
const ts = require("typescript");

const forbiddenIdentifiers = new Set([
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "Worker",
  "SharedWorker",
  "Image",
  "importScripts",
  "sendBeacon",
  "invoke",
  "__TAURI_INTERNALS__",
]);
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx"]);
const tauriSurfaceExtensions = new Set([".rs", ".toml", ".json", ".yaml", ".yml"]);
const artifactExtensions = new Set([".js", ".mjs", ".cjs", ".html", ".css"]);

const secretIdentifier = /^(?:api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key|password)$/i;
const credentialLexical = /(?:\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key|password)\b|\bbearer\s+[A-Za-z0-9._~-]{8,}|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:^|[^A-Za-z0-9_])(?:ghp_|github_pat_|sk-(?:proj-)?|rk-|pk_live_|xox[baprs]-)[A-Za-z0-9_=-]{8,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/i;
const artifactCredential = /(?:\bbearer\s+[A-Za-z0-9._~-]{8,}|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:^|[^A-Za-z0-9_])(?:ghp_|github_pat_|sk-(?:proj-)?|rk-|pk_live_|xox[baprs]-)[A-Za-z0-9_=-]{8,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/i;
const globalRoots = new Set(["window", "globalThis", "self"]);
const guardedSourceGlobals = new Set([...globalRoots, "top", "parent", "frames", "opener", "document", "navigator", "location", "open"]);
const forbiddenTransportProperties = new Set(forbiddenIdentifiers);
const forbiddenWindowProperties = new Set(["top", "parent", "frames", "opener", "defaultView"]);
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
const allowedArtifactOriginTemplates = new Set(["`http://[${e}]`", "`http://[${n.value}]`"]);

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
  if (credentialLexical.test(text)) {
    fail(`${label} contains an embedded credential pattern`);
  }
}

function assertNoArtifactCredentials(text, label) {
  if (artifactCredential.test(text)) fail(`${label} contains an embedded credential pattern`);
}

function staticString(node) {
  const value = unwrapExpression(node);
  if (ts.isStringLiteralLike(value)) return value.text;
  if (ts.isTemplateExpression(value)) {
    let text = value.head.text;
    for (const span of value.templateSpans) {
      const interpolation = staticString(span.expression);
      if (interpolation === null) return null;
      text += interpolation + span.literal.text;
    }
    return text;
  }
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(value.left);
    const right = staticString(value.right);
    return left === null || right === null ? null : left + right;
  }
  if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression) && value.expression.name.text === "join" && ts.isArrayLiteralExpression(unwrapExpression(value.expression.expression))) {
    const separator = value.arguments.length === 0 ? "," : staticString(value.arguments[0]);
    const items = unwrapExpression(value.expression.expression).elements.map(item => ts.isSpreadElement(item) ? null : staticString(item));
    return separator === null || items.some(item => item === null) ? null : items.join(separator);
  }
  return null;
}

function unwrapExpression(node) {
  let value = node;
  while (ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isTypeAssertionExpression(value) || ts.isNonNullExpression(value) || ts.isSatisfiesExpression(value)) value = value.expression;
  return value;
}

function identifierText(node) {
  return ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : null;
}

function rootIdentifier(node) {
  const value = unwrapExpression(node);
  return ts.isIdentifier(value) ? value.text : null;
}

const allowedGlobalProperties = new Set(["localStorage", "location", "history", "matchMedia", "setTimeout", "clearTimeout", "addEventListener", "removeEventListener"]);
const navigationProperties = new Set(["href", "origin", "protocol", "host", "hostname", "pathname", "search"]);
const navigationMethods = new Set(["assign", "replace", "reload"]);
const dangerousStringMethods = new Set(["fromCharCode", "raw"]);

function isGlobalIdentifier(node) {
  if (!ts.isIdentifier(node) || !guardedSourceGlobals.has(node.text)) return false;
  const parent = node.parent;
  return !(ts.isPropertyAccessExpression(parent) && parent.name === node) && !(ts.isPropertyAssignment(parent) && parent.name === node) && !isLocallyBoundIdentifier(node);
}

function isBindingName(node) {
  const parent = node.parent;
  return (ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent)) && parent.name === node;
}

function scopeDeclaresIdentifier(scope, name) {
  let found = false;
  const visit = (node) => {
    if (node !== scope && (ts.isFunctionLike(node) || ts.isBlock(node))) return;
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && bindingNames(node.name).includes(name)) found = true;
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
}

function isLocallyBoundIdentifier(node) {
  if (isBindingName(node)) return true;
  for (let current = node.parent; current !== undefined; current = current.parent) {
    if (ts.isFunctionLike(current) && current.parameters.some(parameter => bindingNames(parameter.name).includes(node.text))) return true;
    if ((ts.isBlock(current) || ts.isSourceFile(current)) && scopeDeclaresIdentifier(current, node.text)) return true;
  }
  return false;
}

function isAllowedGlobalUse(node) {
  const parent = node.parent;
  if (ts.isTypeOfExpression(parent)) return node.text !== "location" && node.text !== "open";
  if (ts.isCallExpression(parent) && parent.arguments.includes(node) && ts.isPropertyAccessExpression(parent.expression) && parent.expression.name.text === "bind") {
    return ts.isPropertyAccessExpression(parent.expression.expression) && rootIdentifier(parent.expression.expression.expression) === node.text;
  }
  let current = node;
  const names = [];
  while (ts.isPropertyAccessExpression(current.parent) && current.parent.expression === current) {
    current = current.parent;
    names.push(current.name.text);
  }
  if (node.text === "document") {
    return ["getElementById", "querySelector", "querySelectorAll"].includes(names.join(".")) && ts.isCallExpression(current.parent) && current.parent.expression === current;
  }
  if (names.length === 0 || !allowedGlobalProperties.has(names[0])) return false;
  const context = current.parent;
  const isCall = ts.isCallExpression(context) && context.expression === current;
  const chain = names.join(".");
  if (chain === "location.hash") return true;
  if (["localStorage.getItem", "localStorage.setItem", "history.replaceState", "matchMedia.bind", "setTimeout", "clearTimeout", "addEventListener", "removeEventListener"].includes(chain) && isCall) return true;
  return false;
}

function memberName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) return staticString(node.argumentExpression);
  return null;
}

function assertNoIndirectBrowserMember(node, label, boundedSource) {
  const property = memberName(node);
  if (boundedSource && property === "defaultView") fail(`${label} accesses forbidden browser property defaultView`);
  if (property !== null && forbiddenTransportProperties.has(property)) fail(`${label} references a forbidden browser property ${property}`);
  if (property !== null && forbiddenWindowProperties.has(property) && globalRoots.has(rootIdentifier(node.expression))) {
    fail(`${label} accesses an indirect browser global ${property}`);
  }
}

function isAllowedArtifactReflectUse(node) {
  const parent = node.parent;
  if (ts.isTypeOfExpression(parent)) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return parent.name.text === "construct";
  return ts.isElementAccessExpression(parent) && parent.expression === node && staticString(parent.argumentExpression) === "construct";
}

function bindingNames(name, result = []) {
  if (ts.isIdentifier(name)) result.push(name.text);
  else for (const element of name.elements) if (ts.isBindingElement(element)) bindingNames(element.name, result);
  return result;
}

function hasDefaultViewBinding(name) {
  if (ts.isIdentifier(name)) return false;
  return name.elements.some(element => ts.isBindingElement(element) && ((element.propertyName !== undefined && staticString(element.propertyName) === "defaultView") || hasDefaultViewBinding(element.name)));
}

function containsDefaultView(node) {
  if (ts.isFunctionLike(node)) return false;
  let found = false;
  const check = (child) => {
    if (memberName(child) === "defaultView") found = true;
    else if (child !== node && ts.isFunctionLike(child)) return;
    else ts.forEachChild(child, check);
  };
  check(node);
  return found;
}

function assertBoundedGlobalUses(expression, label) {
  const visit = (node) => {
    if (isGlobalIdentifier(node) && !isAllowedGlobalUse(node)) fail(`${label} captures or dynamically uses a global root`);
    ts.forEachChild(node, visit);
  };
  visit(expression);
}

function isLocationReference(node, isGuardedAlias = () => false) {
  const value = unwrapExpression(node);
  if (ts.isIdentifier(value)) return value.text === "location";
  if (!ts.isPropertyAccessExpression(value) && !ts.isElementAccessExpression(value)) return false;
  if (memberName(value) === "location" && (globalRoots.has(rootIdentifier(value.expression)) || isGuardedAlias(value.expression))) return true;
  return isLocationReference(value.expression, isGuardedAlias);
}

function assertNoNavigation(node, label, isGuardedAlias = () => false) {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "open") fail(`${label} opens external navigation`);
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const target = node.expression;
    const property = memberName(node);
    if (property === "open" && (globalRoots.has(rootIdentifier(target)) || isGuardedAlias(target) || containsDefaultView(target))) fail(`${label} opens external navigation`);
    if (property !== null && navigationMethods.has(property) && (isLocationReference(target, isGuardedAlias) || containsDefaultView(target))) {
      fail(`${label} mutates browser navigation`);
    }
  }
  if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.EqualsToken || node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken || node.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken)) {
    const target = unwrapExpression(node.left);
    if (ts.isIdentifier(target) && target.text === "location") fail(`${label} assigns browser navigation`);
    if ((ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) && (isLocationReference(target, isGuardedAlias) || containsDefaultView(target) || navigationProperties.has(memberName(target)))) fail(`${label} assigns browser navigation`);
  }
  if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)) {
    if (ts.isIdentifier(node.operand) && node.operand.text === "location") fail(`${label} updates browser navigation`);
    if ((ts.isPropertyAccessExpression(node.operand) || ts.isElementAccessExpression(node.operand)) && (isLocationReference(node.operand, isGuardedAlias) || containsDefaultView(node.operand) || navigationProperties.has(memberName(node.operand)))) fail(`${label} updates browser navigation`);
  }
}

function assertNoSchemeFragment(node, label) {
  const value = staticString(node);
  if (value !== null && /(?:https?|wss?):/i.test(value)) fail(`${label} contains a URL scheme fragment`);
  if (ts.isTemplateExpression(node) && /(?:https?|wss?):/i.test(node.head.text)) fail(`${label} contains a URL scheme fragment`);
}

function assertNoTransportReferences(text, label, scriptKind, boundedSource = true) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true, scriptKind);
  const aliasScopes = [new Map()];
  const setBinding = (name, guarded) => aliasScopes.at(-1).set(name, guarded);
  const isGuardedAlias = (name) => {
    for (let index = aliasScopes.length - 1; index >= 0; index -= 1) {
      if (aliasScopes[index].has(name)) return aliasScopes[index].get(name) === true;
    }
    return false;
  };
  const containsGuardedValue = (candidate) => {
    let found = false;
    const check = (child) => {
      if (child !== candidate && ts.isFunctionLike(child)) return;
      if (globalRoots.has(rootIdentifier(child)) || ts.isIdentifier(child) && isGuardedAlias(child.text) || containsDefaultView(child)) found = true;
      else ts.forEachChild(child, check);
    };
    check(candidate);
    return found;
  };
  const expressionUsesGuardedAlias = candidate => ts.isIdentifier(unwrapExpression(candidate)) && isGuardedAlias(rootIdentifier(candidate));
  const isAliasScope = node => ts.isFunctionLike(node) || ts.isBlock(node) || ts.isModuleBlock(node);
  const visit = (node) => {
    if (isAliasScope(node)) {
      aliasScopes.push(new Map());
      if (ts.isFunctionLike(node)) for (const parameter of node.parameters) for (const name of bindingNames(parameter.name)) setBinding(name, false);
      ts.forEachChild(node, visit);
      aliasScopes.pop();
      return;
    }
    if (ts.isStringLiteralLike(node) && node.text.startsWith("@tauri-apps/")) {
      fail(`${label} imports a Tauri transport API`);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) fail(`${label} contains a dynamic import expression`);
    if (boundedSource && ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Function") fail(`${label} creates dynamic code with Function`);
    if (boundedSource && ts.isIdentifier(node) && ["eval", "Function", "Reflect", "WebAssembly"].includes(node.text)) fail(`${label} references a dynamic-code primitive ${node.text}`);
    if (!boundedSource && ts.isIdentifier(node) && node.text === "Reflect" && !isAllowedArtifactReflectUse(node)) fail(`${label} uses Reflect outside the exact Reflect.construct dependency shape`);
    if (boundedSource && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "String" && dangerousStringMethods.has(node.name.text)) {
      fail(`${label} references a string-construction primitive`);
    }
    if (boundedSource && ts.isElementAccessExpression(node) && rootIdentifier(node.expression) === "String" && dangerousStringMethods.has(staticString(node.argumentExpression))) {
      fail(`${label} references a string-construction primitive`);
    }
    if (boundedSource && isGlobalIdentifier(node) && !isAllowedGlobalUse(node)) fail(`${label} captures or dynamically uses a global root`);
    if (boundedSource && ts.isVariableDeclaration(node) && node.initializer) {
      assertBoundedGlobalUses(node.initializer, label);
    } else if (!boundedSource && ts.isVariableDeclaration(node)) {
      const guarded = node.initializer !== undefined && (containsGuardedValue(node.initializer) || hasDefaultViewBinding(node.name));
      for (const name of bindingNames(node.name)) setBinding(name, guarded);
    }
    if (ts.isElementAccessExpression(node) && (globalRoots.has(rootIdentifier(node.expression)) || !boundedSource && (expressionUsesGuardedAlias(node.expression) || containsDefaultView(node.expression)))) {
      fail(`${label} uses computed global access`);
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) assertNoIndirectBrowserMember(node, label, boundedSource);
    if (ts.isIdentifier(node) && forbiddenIdentifiers.has(node.text)) {
      fail(`${label} references forbidden transport identifier ${node.text}`);
    }
    if (boundedSource && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && secretIdentifier.test(node.name.text)) fail(`${label} declares a secret-like identifier`);
    if (boundedSource && ts.isPropertyAssignment(node) && secretIdentifier.test(identifierText(node.name) ?? "")) fail(`${label} declares a secret-like property`);
    if (boundedSource && (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node)) && secretIdentifier.test(identifierText(node.name) ?? "")) fail(`${label} declares a secret-like property`);
    if (boundedSource && ts.isBindingElement(node) && ts.isIdentifier(node.name) && secretIdentifier.test(node.name.text)) fail(`${label} binds a secret-like identifier`);
    if (boundedSource && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const target = ts.isIdentifier(node.left) ? node.left.text : ts.isPropertyAccessExpression(node.left) ? node.left.name.text : null;
      if (target !== null && secretIdentifier.test(target)) fail(`${label} assigns a secret-like identifier`);
    }
    if (boundedSource && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node))) assertNoSchemeFragment(node, label);
    if (boundedSource && ts.isReturnStatement(node) && node.expression) assertBoundedGlobalUses(node.expression, label);
    if (boundedSource && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) assertBoundedGlobalUses(node.right, label);
    assertNoNavigation(node, label, expressionUsesGuardedAlias);
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function assertCapabilitiesDirectory(capabilitiesDir) {
  const directory = path.resolve(capabilitiesDir);
  const entries = fs.readdirSync(directory);
  if (entries.length !== 1 || entries[0] !== "default.json") fail("capabilities directory must contain only default.json");
  const defaultPath = path.join(directory, "default.json");
  const stat = fs.lstatSync(defaultPath);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("capabilities/default.json must be one regular non-symlink file");
}

function assertAllowedArtifactOrigins(text, label) {
  const origins = text.match(/https?:\/\/[^\s"'`\\]+/g) ?? [];
  if (origins.some(origin => !allowedArtifactOrigins.has(origin))) {
    fail(`${label} contains a non-allow-listed remote origin`);
  }
}

function assertStaticArtifactOrigins(source, label) {
  const visit = (node) => {
    const value = staticString(node);
    if (value !== null) {
      assertAllowedArtifactOrigins(value, label);
      if (/(?:https?|wss?):/i.test(value) && !allowedArtifactOrigins.has(value)) fail(`${label} contains a partially dynamic URL scheme`);
    }
    if (ts.isTemplateExpression(node) && /^https?:\/\//.test(node.head.text) && !allowedArtifactOriginTemplates.has(node.getText(source))) {
      fail(`${label} contains a dynamically constructed remote origin`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function assertArtifactJavaScript(text, label) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  // Bundled dependencies use typeof Reflect and Reflect.construct. All other
  // Reflect shapes, including Reflect.get and aliases, are fail-closed.
  assertNoTransportReferences(text, label, ts.ScriptKind.JS, false);
  assertStaticArtifactOrigins(source, label);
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
    "const g = globalThis; g['fetch']('/v1/control-plane/snapshot')",
    "const { fetch: request } = globalThis; request('/v1/control-plane/snapshot')",
    "const navigationTarget = window.location; navigationTarget.assign('https:' + host)",
    "const seed = globalThis && {};",
    "const seed = globalThis ?? {};",
    "const seed = condition ? globalThis : window;",
    "function globalSeed() { return globalThis } const seed = globalSeed();",
    "let seed; seed = globalThis && {};",
    "const documentWindow = document.defaultView; documentWindow.fetch('/v1/control-plane/snapshot')",
    "const ownerWindow = element.ownerDocument.defaultView; ownerWindow.fetch('/v1/control-plane/snapshot')",
    "const documentWindow = document['default' + 'View']; documentWindow.fetch('/v1/control-plane/snapshot')",
    "const frameWindow = window.top; frameWindow.fetch('/v1/control-plane/snapshot')",
    "const openerWindow = globalThis['opener']; openerWindow.fetch('/v1/control-plane/snapshot')",
    "const parentWindow = parent; parentWindow.fetch('/v1/control-plane/snapshot')",
    "const frameWindow = frames; frameWindow.fetch('/v1/control-plane/snapshot')",
    "document.location.assign('/v1/control-plane/snapshot')",
    "navigator.sendBeacon('/v1/control-plane/snapshot')",
    "new Worker('worker.js')",
    "new SharedWorker('worker.js')",
    "new Image()",
    "importScripts('worker.js')",
    "self['localStorage']",
    "new window['WebSocket']('ws://localhost:5173')",
    "new EventSource('/v1/control-plane/events')",
    "new XMLHttpRequest()",
    "import { invoke as call } from '@tauri-apps/api/core'",
    "await import('@tauri-apps/api/core')",
    "await import(['@tauri-apps', 'api'].join('/'))",
    "eval('fetch')",
    "new Function('return fetch')",
    "Reflect.get(globalThis, 'fetch')",
    "String.fromCharCode(102)",
    "String['raw']`fetch`",
    "String[('from' + 'CharCode')](102)",
    "String.raw`fetch`",
    "WebAssembly.compile(new Uint8Array())",
    "window.open('https:' + host)",
    "location.assign('https:' + host)",
    "window.location.href = 'https:' + host",
    "window.location.hash = '#/external'",
    "location = 'https:' + host",
    "location['assign']('/v1/control-plane/snapshot')",
    "location['replace']('/v1/control-plane/snapshot')",
    "location['href'] = '/v1/control-plane/snapshot'",
    "const locationAlias = location",
    "function locationValue() { return location }",
    "useLocation(location)",
    "open('/v1/control-plane/snapshot')",
    "open['call'](null, '/v1/control-plane/snapshot')",
    "const scheme = 'https:'",
    "const endpoint = `wss:${host}`",
  ]) assertFails("a transport or dynamic-code reference", () => assertNoTransportReferences(sample, "fixture.ts", ts.ScriptKind.TS));

  assertNoTransportReferences('const note = "fetch"; // globalThis["fetch"]\nwindow.localStorage.getItem("preview")\nwindow.location.hash\nwindow.history.replaceState(null, "", "#/")\ndocument.getElementById("root")\ndocument.querySelector("[data-safe]")\ndocument.querySelectorAll("button")', "comment-only.ts", ts.ScriptKind.TS);
  assertNoTransportReferences('window.location.hash', "allowed-location-hash.ts", ts.ScriptKind.TS);
  if (isProductionUiSource("App.test.tsx")) fail("self-test did not exclude a test file");
  if (isProductionUiSource("legacy.jsx") === false) fail("self-test did not include JSX source");
  assertFails("a TypeScript concatenated credential", () => assertNoTransportReferences('const apiKey = "redacted" + "-value";', "fixture.ts", ts.ScriptKind.TS));
  assertFails("a secret-like property", () => assertNoTransportReferences('const value = { access_token: "redacted-value" };', "fixture.ts", ts.ScriptKind.TS));
  assertFails("a Rust credential sample", () => assertNoCredentials('const API_KEY: &str = "redacted-test-value";', "fixture.rs"));
  assertFails("a case-insensitive bearer sample", () => assertNoCredentials('const note = "BEARER redacted-token";', "fixture.rs"));
  assertFails("a JWT-shaped sample", () => assertNoCredentials('const note = "eyJabcdefgh.abcdefgh.abcdefgh";', "fixture.rs"));
  assertAllowedArtifactOrigins('const endpoint = `http://[${e}]`;', "vendor.js");
  assertFails("a bracketed IPv6 endpoint", () => assertAllowedArtifactOrigins('const endpoint = "http://[2001:db8::1]/";', "fixture.js"));
  assertFails("an array-joined remote origin", () => assertArtifactJavaScript('const endpoint = ["https:", "", "example.invalid"].join("/");', "fixture.js"));
  assertFails("an escaped remote origin", () => assertArtifactJavaScript('const endpoint = "\\x68\\x74\\x74\\x70\\x73://example.invalid";', "fixture.js"));
  assertFails("a template remote origin", () => assertArtifactJavaScript('const host = "example.invalid"; const endpoint = `https://${host}`;', "fixture.js"));
  assertFails("a dynamic import URL", () => assertArtifactJavaScript('import("https://example.invalid/module.js")', "fixture.js"));
  assertFails("a Reflect global access", () => assertArtifactJavaScript('Reflect.get(window, "fetch")', "fixture.js"));
  assertFails("an aliased Reflect global access", () => assertArtifactJavaScript('const g = globalThis; Reflect.get(g, "fetch")', "fixture.js"));
  assertFails("an aliased computed global access", () => assertArtifactJavaScript('const g = globalThis; g[key]', "fixture.js"));
  assertFails("a partially dynamic joined URL", () => assertArtifactJavaScript('const host = input; const endpoint = ["https:", "", host].join("/");', "fixture.js"));
  assertArtifactJavaScript('const w = node.ownerDocument.defaultView; w.document;', "vendor-default-view.js");
  assertFails("a defaultView-derived artifact alias", () => assertArtifactJavaScript('const w = node.ownerDocument["default" + "View"]; w["fetch"]("/v1/control-plane/snapshot");', "fixture.js"));
  assertFails("a direct defaultView navigation", () => assertArtifactJavaScript('node.ownerDocument.defaultView.location.assign(path);', "fixture.js"));
  assertFails("a direct defaultView computed access", () => assertArtifactJavaScript('node.ownerDocument.defaultView[key];', "fixture.js"));
  assertFails("a static computed artifact navigation", () => assertArtifactJavaScript('location["assign"](path);', "fixture.js"));
  assertFails("a window frame artifact access", () => assertArtifactJavaScript('const w = window["opener"];', "fixture.js"));
  assertFails("a conditional Reflect global alias", () => assertArtifactJavaScript('const g = globalThis && window; Reflect.get(g, key);', "fixture.js"));
  assertFails("a computed Reflect get", () => assertArtifactJavaScript('Reflect["g" + "et"](globalThis, key);', "fixture.js"));
  assertFails("a destructured Reflect get alias", () => assertArtifactJavaScript('const { get } = Reflect; get(globalThis, key);', "fixture.js"));

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-tauri-policy-"));
  try {
    fs.writeFileSync(path.join(tempDir, "default.json"), "{}");
    assertCapabilitiesDirectory(tempDir);
    fs.writeFileSync(path.join(tempDir, "unexpected.TOML"), "");
    assertFails("an extra capability file", () => assertCapabilitiesDirectory(tempDir));
    fs.rmSync(path.join(tempDir, "unexpected.TOML"));
    fs.mkdirSync(path.join(tempDir, "nested"));
    assertFails("a nested capability directory", () => assertCapabilitiesDirectory(tempDir));
    fs.rmSync(path.join(tempDir, "nested"), { recursive: true });
    const fifoPath = path.join(tempDir, "unexpected.fifo");
    if (spawnSync("mkfifo", [fifoPath]).status === 0) assertFails("a FIFO capability entry", () => assertCapabilitiesDirectory(tempDir));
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
      assertNoTransportReferences(text, file, file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX : file.endsWith(".js") ? ts.ScriptKind.JS : ts.ScriptKind.TS);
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
      assertNoArtifactCredentials(text, file);
      if (file.endsWith(".js") || file.endsWith(".mjs") || file.endsWith(".cjs")) assertArtifactJavaScript(text, file);
      else assertAllowedArtifactOrigins(text, file);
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
