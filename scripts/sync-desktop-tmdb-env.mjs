import fs from "node:fs";
import path from "node:path";

const sourcePath = path.resolve(process.argv[2] || ".env.local");
const targetPath = path.resolve(process.argv[3] || "desktop.env");

const parseEnv = (raw) => Object.fromEntries(
  raw.split(/\r?\n/)
    .map((line) => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2].replace(/^(['"])(.*)\1$/, "$2").trim()])
);

if (!fs.existsSync(sourcePath)) throw new Error("Kaynak .env.local bulunamadi.");
const source = parseEnv(fs.readFileSync(sourcePath, "utf8"));
const token = String(source.TMDB_TOKEN || source.VITE_TMDB_TOKEN || "").trim();
if (!token) throw new Error("TMDB token bulunamadi.");

const current = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, "utf8") : "";
const line = `TMDB_TOKEN=${token}`;
const pattern = /^\s*#?\s*TMDB_TOKEN\s*=.*$/m;
const next = pattern.test(current)
  ? current.replace(pattern, line)
  : `${current.replace(/\s*$/, "")}\n${line}\n`;

fs.mkdirSync(path.dirname(targetPath), { recursive: true });
fs.writeFileSync(targetPath, next, "utf8");
console.log("TMDB_DESKTOP_ENV_SYNCED");
