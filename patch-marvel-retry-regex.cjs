const fs = require("fs");

const path = "scripts/build-marvel-preload.mjs";
let text = fs.readFileSync(path, "utf8");

const newTmdbFn = [
  "async function tmdb(pathname, params = {}) {",
  "  const url = new URL(TMDB_API_BASE + pathname);",
  "  for (const [key, value] of Object.entries(params)) {",
  "    if (value !== undefined && value !== null && value !== \"\") url.searchParams.set(key, String(value));",
  "  }",
  "",
  "  const maxAttempts = 6;",
  "",
  "  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {",
  "    try {",
  "      const response = await fetch(url, {",
  "        headers: { Authorization: \"Bearer \" + TOKEN, accept: \"application/json\" }",
  "      });",
  "",
  "      if (response.ok) return response.json();",
  "",
  "      const retryable = response.status === 429 || response.status >= 500;",
  "      if (!retryable || attempt === maxAttempts) {",
  "        throw new Error(response.status + \" \" + response.statusText + \" \" + url.pathname);",
  "      }",
  "",
  "      const waitMs = 900 * attempt * attempt;",
  "      console.warn(\"TMDb retry \" + attempt + \"/\" + maxAttempts + \": \" + response.status + \" \" + url.pathname + \" - \" + waitMs + \"ms bekleniyor\");",
  "      await new Promise((resolve) => setTimeout(resolve, waitMs));",
  "    } catch (error) {",
  "      if (attempt === maxAttempts) throw error;",
  "",
  "      const waitMs = 900 * attempt * attempt;",
  "      console.warn(\"TMDb network retry \" + attempt + \"/\" + maxAttempts + \": \" + url.pathname + \" - \" + waitMs + \"ms bekleniyor\");",
  "      await new Promise((resolve) => setTimeout(resolve, waitMs));",
  "    }",
  "  }",
  "",
  "  throw new Error(\"TMDb request failed \" + url.pathname);",
  "}"
].join("\n");

const re = /async function tmdb\(pathname,\s*params\s*=\s*\{\}\)\s*\{[\s\S]*?\r?\n\}\r?\n\r?\nasync function downloadImage/;

if (!re.test(text)) {
  console.error("tmdb fonksiyonu yine bulunamadı. Şu satırları kontrol et:");
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (line.includes("tmdb(") || line.includes("downloadImage") || line.includes("TMDB_API_BASE")) {
      console.log(String(index + 1).padStart(4, " ") + ": " + line);
    }
  });
  process.exit(1);
}

text = text.replace(re, newTmdbFn + "\n\nasync function downloadImage");

text = text.replaceAll(
  "await new Promise((resolve) => setTimeout(resolve, 90));",
  "await new Promise((resolve) => setTimeout(resolve, 240));"
);

fs.writeFileSync(path, text, "utf8");
console.log("Marvel scriptine retry/backoff başarıyla eklendi.");
