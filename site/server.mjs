#!/usr/bin/env node
/**
 * Tiny dependency-free static server for the SDGB Collection Archive.
 * Usage: node server.mjs [port] [--open]
 */

import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { exec } from "node:child_process";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const args = process.argv.slice(2);
const openBrowser = args.includes("--open");
const portArg = args.find((arg) => /^\d+$/.test(arg));
// 4173 sits inside a Windows reserved range on some machines (Hyper-V/WSL
// exclusions 4105-4204), so the default avoids it; occupied ports are skipped.
const preferredPort = Number(portArg || process.env.PORT || 8765);
const host = "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
};

function safeFilePath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  const relative = normalize(decoded).replace(/^([/\\])+/, "");
  const fullPath = resolve(join(ROOT, relative || "index.html"));
  if (fullPath !== ROOT && !fullPath.startsWith(ROOT + sep)) return null;
  return fullPath;
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }
  const requested = (req.url || "/").split("?")[0];
  let filePath = safeFilePath(requested === "/" ? "/index.html" : requested);
  if (!filePath) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, "index.html");
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  const stat = statSync(filePath);
  const ext = extname(filePath).toLowerCase();
  const isAsset = /\.(webp|png|jpg|jpeg|ico)$/i.test(filePath);
  const headers = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": isAsset ? "public, max-age=86400" : "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
});

function listen(port, attemptsLeft = 12) {
  server.once("error", (error) => {
    // EADDRINUSE: port busy. EACCES: Windows refuses the port (reserved /
    // excluded range, e.g. Hyper-V). Both are skipped when no port was given.
    const retryable = error.code === "EADDRINUSE" || error.code === "EACCES";
    if (retryable && attemptsLeft > 0 && !portArg) {
      server.setMaxListeners(server.getMaxListeners() + 1);
      console.warn(`[SDGB Archive] 端口 ${port} 不可用（${error.code}），尝试 ${port + 1} ...`);
      listen(port + 1, attemptsLeft - 1);
      return;
    }
    console.error(`[SDGB Archive] 启动失败：${error.message}`);
    process.exit(1);
  });
  server.listen(port, host, () => {
    const url = `http://${host}:${port}/`;
    console.log("");
    console.log("  舞萌DX 2027 · 全收藏品图鉴");
    console.log(`  本地预览：${url}`);
    console.log("  按 Ctrl+C 停止服务");
    console.log("");
    if (openBrowser) {
      const command =
        process.platform === "win32"
          ? `cmd /c start "" "${url}"`
          : process.platform === "darwin"
            ? `open "${url}"`
            : `xdg-open "${url}"`;
      exec(command, () => {});
    }
  });
}

listen(preferredPort);
