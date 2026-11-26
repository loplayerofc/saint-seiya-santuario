"use strict";
/**
 * Arquivos do cliente (web-export) com o portão de contas: a página do jogo
 * só abre para quem tem sessão válida.
 */
const fs = require("fs");
const path = require("path");
const { STATIC_ROOT } = require("./config");
const { BUILD_ID } = require("./buildInfo");
const { getSessionUser } = require("./auth");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

let cachedIndexBuildId = null;
let cachedIndexHtml = null;

// Reescreve "?v=..." de scripts/estilos do index.html com o BUILD_ID da build
// em execução. Evita que uma aba/proxy com HTML velho continue pedindo JS velho.
function withBuildCacheBusting(rawContent) {
  if (!BUILD_ID) return rawContent;
  if (cachedIndexBuildId === BUILD_ID && cachedIndexHtml) return cachedIndexHtml;
  const html = rawContent.toString("utf8").replace(
    /\.(js|css)\?v=[^"'\s>]*/g,
    (match, ext) => `.${ext}?v=${BUILD_ID}`
  );
  cachedIndexBuildId = BUILD_ID;
  cachedIndexHtml = Buffer.from(html, "utf8");
  return cachedIndexHtml;
}

function serveStaticFile(reqPath, res, req, bypassGate = false) {
  const cleanPath = reqPath.split("?")[0];
  let rel = cleanPath;
  if (cleanPath === "/" || cleanPath === "/portal" || cleanPath === "/portal/") {
    rel = fs.existsSync(path.join(STATIC_ROOT, "portal.html")) ? "/portal.html" : "/index.html";
  } else if (cleanPath === "/play" || cleanPath === "/play/" || cleanPath === "/game" || cleanPath === "/game/") {
    rel = "/index.html";
  } else if (cleanPath === "/status" || cleanPath === "/status/") {
    rel = "/status.html";
  }

  // Portão de acesso: o jogo só abre para quem tem conta (sessão válida).
  // Sem conta, o visitante volta para o portal com o modal de cadastro/login.
  const normalizedRel = path.posix.normalize(rel.replace(/\\/g, "/"));
  const isGamePage = normalizedRel === "/index.html";
  if (isGamePage && !bypassGate && !getSessionUser(req)) {
    const hasPortal = fs.existsSync(path.join(STATIC_ROOT, "portal.html"));
    if (hasPortal) {
      res.writeHead(302, {
        Location: "/?entrar=1",
        "Cache-Control": "no-store",
        "Set-Cookie": "ss_session=; Path=/; Max-Age=0; SameSite=Lax"
      });
      return res.end();
    }
    return serveStaticFile(cleanPath, res, req, true);
  }
  const fullPath = path.normalize(path.join(STATIC_ROOT, rel));
  if (!fullPath.startsWith(STATIC_ROOT)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(fullPath, (err, rawContent) => {
    if (err) {
      res.writeHead(404);
      return res.end("Not found");
    }
    // HTML do jogo: troca o "?v=..." de todo .js/.css pelo BUILD_ID atual.
    // Assim, mesmo que algum proxy/CDN tenha guardado o HTML antigo, um
    // simples reload (ou o reload automático) baixa os arquivos da build nova.
    const content = rel === "/index.html" ? withBuildCacheBusting(rawContent) : rawContent;
    const ext = path.extname(fullPath).toLowerCase();
    // Imagens: revalidação (no-cache + ETag/Last-Modified). Nunca "max-age longo":
    // sheets corrigidas ficavam presas 24h no cache do navegador (xadrez no sprite).
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Cache-Control": ext === ".png" ? "no-cache" : "no-store, no-cache, must-revalidate"
    });
    res.end(content);
  });
}

module.exports = { MIME, serveStaticFile, withBuildCacheBusting };
