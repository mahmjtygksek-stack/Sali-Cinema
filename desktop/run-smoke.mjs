import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import electronPath from "electron";

const projectRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const outputPath = path.join(os.tmpdir(), `sali-cinema-desktop-smoke-${process.pid}.json`);
const userDataPath = path.join(os.tmpdir(), `sali-cinema-desktop-smoke-profile-${process.pid}`);
const smokePort = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen({ host: "127.0.0.1", port: 0 }, () => {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    server.close((error) => {
      if (error) reject(error);
      else resolve(port);
    });
  });
});

const child = spawn(electronPath, ["."], {
  cwd: projectRoot,
  env: {
    ...process.env,
    SALI_DESKTOP_SMOKE: "1",
    SALI_DESKTOP_SMOKE_OUTPUT: outputPath,
    SALI_DESKTOP_USER_DATA: userDataPath,
    SALI_DESKTOP_PORT: String(smokePort)
  },
  stdio: "inherit",
  windowsHide: true
});

const exitCode = await new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code) => resolve(code ?? 1));
});

if (fs.existsSync(outputPath)) {
  const report = fs.readFileSync(outputPath, "utf8");
  process.stdout.write(report);
  fs.rmSync(outputPath, { force: true });
}

process.exitCode = exitCode;
