"use strict";
/**
 * Versão da build publicada.
 * Muda automaticamente quando qualquer arquivo do cliente/servidor muda
 * (ou quando o deploy define BUILD_ID). O cliente usa isso para saber que
 * existe atualização no ar e recarregar sozinho — sem precisar dar F5.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ROOT } = require("./config");

const SERVER_STARTED_AT = Date.now();
const BUILD_FILES = ["web-export/index.html", "web-export/portal.html"];
const BUILD_DIRS = [
  "backend", "backend/src", "backend/src/anticheat", "backend/src/routes", "backend/src/world",
  "web-export/js", "web-export/js/bot", "web-export/js/ui", "web-export/css",
  "web-export/data/talents", "web-export/data/spawns"
];

function computeBuildId() {
  const envBuild = String(process.env.BUILD_ID || process.env.GIT_COMMIT || "").trim();
  if (envBuild) return envBuild.slice(0, 24);
  const hash = crypto.createHash("sha1");
  const files = BUILD_FILES.slice();
  for (const sub of BUILD_DIRS) {
    try {
      for (const entry of fs.readdirSync(path.join(ROOT, sub)).sort()) {
        if (!/\.(js|css|json|html)$/.test(entry)) continue;
        if (fs.statSync(path.join(ROOT, sub, entry)).isFile()) files.push(`${sub}/${entry}`);
      }
    } catch (_) {}
  }
  for (const rel of files) {
    try {
      hash.update(`${rel}:`);
      hash.update(fs.readFileSync(path.join(ROOT, rel)));
    } catch (_) {
      hash.update(`${rel}:missing`);
    }
  }
  return hash.digest("hex").slice(0, 12);
}

const BUILD_ID = computeBuildId();

function getVersionPayload() {
  return {
    ok: true,
    version: BUILD_ID,
    buildId: BUILD_ID,
    startedAt: SERVER_STARTED_AT,
    serverTime: Date.now(),
    uptimeMs: Date.now() - SERVER_STARTED_AT
  };
}

module.exports = { BUILD_ID, SERVER_STARTED_AT, computeBuildId, getVersionPayload };
