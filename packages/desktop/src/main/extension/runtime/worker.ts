export * as ExtensionWorker from "./worker.js"

/**
 * The trusted runner evaluated with `-e` inside the AppContainer.
 *
 * It is deliberately plain JavaScript with no imports: the launcher grants the staged directory and
 * the runtime's own directory, so a module loader would have to traverse the host filesystem. The
 * extension bundle is read from the staged directory, and every privileged operation is a mailbox
 * call answered by the trusted host. A compromised bundle can reach only this process's container,
 * which has no project, credential, or network grant.
 */

export type Config = {
  readonly extension: string
  readonly version: string
  readonly bundle: string
  readonly toChild: string
  readonly toHost: string
  readonly ready: string
  readonly fatal: string
}

export function source(config: Config) {
  return `"use strict";\nconst CONFIG = ${JSON.stringify(config)};\n${runner}`
}

const runner = String.raw`
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const handlers = new Map();
const finalizers = [];
const seen = new Set();
let context = undefined;
let activated = false;
let stopping = false;

function frameError(code, message) {
  return { code, message: String(message).slice(0, 2048) };
}

function writeAtomic(directory, name, value) {
  const target = path.join(directory, name);
  const temporary = target + "." + process.pid + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, target);
}

function readJson(file) {
  const text = fs.readFileSync(file, "utf8");
  if (text.length > ${4 * 1024 * 1024}) throw new Error("frame too large");
  return JSON.parse(text);
}

function answer(id, ok, result, error) {
  writeAtomic(CONFIG.toChild, id + ".response.json", ok
    ? { protocol: 1, id, ok: true, result }
    : { protocol: 1, id, ok: false, error });
}

async function callHost(authorization, method, params) {
  const id = crypto.randomUUID();
  writeAtomic(CONFIG.toHost, id + ".call.json", { protocol: 1, id, authorization, method, params });
  const response = path.join(CONFIG.toHost, id + ".response.json");
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (fs.existsSync(response)) {
      const value = readJson(response);
      fs.rmSync(response, { force: true });
      if (!value.ok) throw new Error(value.error && value.error.message ? value.error.message : "host refused the operation");
      return value.result;
    }
    await new Promise(function (resolve) { setTimeout(resolve, 10); });
  }
  throw new Error("host did not answer");
}

function makeContext(authorization) {
  return Object.freeze({
    id: CONFIG.extension,
    version: CONFIG.version,
    log: Object.freeze({
      write(level, message, data) {
        return callHost(authorization, "log.write", { level, message, data: data || {} });
      },
    }),
    storage: Object.freeze({
      get(key) { return callHost(authorization, "storage.get", { key }); },
      set(key, value) { return callHost(authorization, "storage.set", { key, value }); },
      remove(key) { return callHost(authorization, "storage.remove", { key }); },
    }),
    filesystem: Object.freeze({
      read(file) { return callHost(authorization, "filesystem.read", { path: file }); },
      write(file, content) { return callHost(authorization, "filesystem.write", { path: file, content }); },
      delete(file) { return callHost(authorization, "filesystem.delete", { path: file }); },
      list(directory) { return callHost(authorization, "filesystem.list", { path: directory }); },
    }),
    project: Object.freeze({
      info() { return callHost(authorization, "project.info", {}); },
    }),
    register(name, handler) {
      if (typeof name !== "string" || typeof handler !== "function") throw new Error("invalid handler");
      handlers.set(name, handler);
    },
    onDeactivate(handler) {
      if (typeof handler !== "function") throw new Error("invalid finalizer");
      finalizers.push(handler);
    },
  });
}

function load(source) {
  const module = { exports: {} };
  const evaluate = new Function("module", "exports", "require", source);
  evaluate(module, module.exports, function require(name) {
    throw new Error("The isolated extension runtime does not load modules: " + String(name));
  });
  const setup = module.exports.default;
  if (typeof setup !== "function") throw new Error("The main bundle must export a setup function.");
  return setup;
}

async function activate(authorization) {
  if (activated) return true;
  const source = fs.readFileSync(CONFIG.bundle, "utf8");
  if (source.length > ${4 * 1024 * 1024}) throw new Error("bundle too large");
  const setup = load(source);
  context = makeContext(authorization);
  await setup(context);
  activated = true;
  return true;
}

async function invoke(request) {
  const handler = handlers.get(request.name);
  if (typeof handler !== "function") throw new Error("Unknown extension operation: " + request.name);
  const result = await handler(request.input, makeContext(request.authorization));
  const encoded = JSON.stringify(result === undefined ? null : result);
  if (encoded.length > ${4 * 1024 * 1024}) throw new Error("result too large");
  return JSON.parse(encoded);
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const finalizer of finalizers.reverse()) {
    try { await finalizer(); } catch (error) { /* a finalizer cannot keep the host alive */ }
  }
  setTimeout(function () { process.exit(0); }, 150);
}

async function handleFile(file) {
  if (!file.endsWith(".request.json")) return;
  if (seen.has(file)) return;
  seen.add(file);
  let request;
  try { request = readJson(path.join(CONFIG.toChild, file)); } catch (error) {
    return;
  }
  try {
    if (request.protocol !== 1) throw new Error("Unsupported protocol");
    if (request.method === "activate") {
      await activate(request.authorization);
      answer(request.id, true, true);
      return;
    }
    if (request.method === "invoke") {
      if (!activated) throw new Error("Extension is not active");
      answer(request.id, true, await invoke(request));
      return;
    }
    if (request.method === "shutdown") {
      answer(request.id, true, true);
      await shutdown();
      return;
    }
    throw new Error("Unknown method: " + String(request.method));
  } catch (error) {
    answer(request.id, false, null, frameError("failed", error && error.message ? error.message : error));
  }
}

function poll() {
  if (stopping) return;
  let entries = [];
  try { entries = fs.readdirSync(CONFIG.toChild); } catch (error) { entries = []; }
  for (const entry of entries) {
    if (!entry.endsWith(".request.json")) continue;
    void handleFile(entry);
  }
  setTimeout(poll, 10);
}

try {
  writeAtomic(path.dirname(CONFIG.ready), path.basename(CONFIG.ready), { protocol: 1, pid: process.pid });
  poll();
} catch (error) {
  try { writeAtomic(path.dirname(CONFIG.fatal), path.basename(CONFIG.fatal), frameError("failed", error.message)); } catch (ignored) {}
  process.exit(1);
}
`
