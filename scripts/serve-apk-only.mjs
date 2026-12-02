import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const apkPath = path.resolve(
  process.env.SALI_APK_PATH || "release/android/current/Sali-Cinema-Android-arm64.apk"
);
const port = Number(process.env.SALI_APK_PORT || 8765);
const host = String(process.env.SALI_APK_HOST || "0.0.0.0");

if (!apkPath || !fs.existsSync(apkPath)) {
  console.error("APK bulunamadi.");
  process.exit(1);
}

const filename = path.basename(apkPath);
const size = fs.statSync(apkPath).size;
const contentType = filename.toLowerCase().endsWith(".zip")
  ? "application/zip"
  : "application/vnd.android.package-archive";

const server = http.createServer((request, response) => {
  const url = new URL(request.url || "/", "http://127.0.0.1");
  if (url.pathname === "/") {
    response.writeHead(302, { Location: "/apk" });
    response.end();
    return;
  }

  if (url.pathname !== "/apk" || !["GET", "HEAD"].includes(request.method || "")) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Bulunamadi");
    return;
  }

  const commonHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Connection": "close",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Content-Type": contentType
  };
  const range = String(request.headers.range || "");
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);

  if (match) {
    const start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : size - 1;
    const end = Math.min(requestedEnd, size - 1);
    if (!Number.isFinite(start) || start < 0 || start > end || start >= size) {
      response.writeHead(416, { "Content-Range": `bytes */${size}` });
      response.end();
      return;
    }
    response.writeHead(206, {
      ...commonHeaders,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`
    });
    if (request.method === "HEAD") response.end();
    else fs.createReadStream(apkPath, { start, end }).pipe(response);
    return;
  }

  response.writeHead(200, { ...commonHeaders, "Content-Length": String(size) });
  if (request.method === "HEAD") response.end();
  else fs.createReadStream(apkPath).pipe(response);
});

server.listen(port, host, () => {
  console.log(`APK_ONLY_READY http://${host}:${port}/apk ${size}`);
});
