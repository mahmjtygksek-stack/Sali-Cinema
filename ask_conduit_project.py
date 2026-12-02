import os
import json
import urllib.request
from pathlib import Path

BASE_URL = "https://conduit.ozdoev.net/api/v1/chat/completions"
MODEL = "claude-sonnet-4-6"

KEYWORDS = [
    "play", "Play", "oynat", "Oynat",
    "player", "Player",
    "source", "sources", "kaynak",
    "DetailView", "detail", "handlePlay",
    "openPlayer", "sendToKodi", "kodi",
    "Enter", "Keyboard", "keydown"
]

EXTS = {".js", ".jsx", ".ts", ".tsx", ".html", ".css", ".json"}

SKIP_DIRS = {
    "node_modules", ".git", "dist", "build", ".next",
    "coverage", ".vite"
}

def should_skip(path: Path):
    return any(part in SKIP_DIRS for part in path.parts)

def score_file(path: Path, text: str):
    score = 0
    lower = text.lower()
    for kw in KEYWORDS:
        if kw.lower() in lower:
            score += lower.count(kw.lower())
    if "detailview" in lower:
        score += 20
    if "play" in lower or "oynat" in lower:
        score += 20
    if "kodi" in lower:
        score += 10
    return score

root = Path.cwd()
candidates = []

for path in root.rglob("*"):
    if should_skip(path):
        continue
    if not path.is_file():
        continue
    if path.suffix not in EXTS:
        continue

    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        continue

    s = score_file(path, text)
    if s > 0:
        candidates.append((s, path, text))

candidates.sort(reverse=True, key=lambda x: x[0])
selected = candidates[:12]

project_context = []
for score, path, text in selected:
    rel = path.relative_to(root)
    trimmed = text[:12000]
    project_context.append(f"\n\n--- FILE: {rel} | SCORE: {score} ---\n{trimmed}")

prompt = f"""
Sen bir kod analiz asistanısın. Türkçe cevap ver.

Görev:
ÖNCE HİÇBİR DOSYAYI DEĞİŞTİRME.
Sadece projeyi analiz et.

Sali Cinema projesinde Play/Oynat tuşuna basınca:
- hangi dosyada hangi fonksiyon çalışıyor?
- kaynak/player akışı nerede yönetiliyor?
- DetailView, keyboard navigation, Enter/Play davranışı nerede?
- Kodi/player gönderimi hangi fonksiyonda?
- kaynak seçme ekranı eklemek için hangi dosyaya dokunmak gerekir?

Kısa, net rapor ver.
Dosya isimleriyle anlat.
Kod yazma, sadece analiz raporu ver.

İlgili dosya içerikleri:
{''.join(project_context)}
"""

api_key = os.environ.get("OPENAI_API_KEY")
if not api_key:
    raise SystemExit("OPENAI_API_KEY yok. Önce PowerShell'de $env:OPENAI_API_KEY='sk-cdt-...' gir.")

body = {
    "model": MODEL,
    "messages": [
        {"role": "user", "content": prompt}
    ],
    "stream": False,
    "max_tokens": 2000
}

req = urllib.request.Request(
    BASE_URL,
    data=json.dumps(body).encode("utf-8"),
    headers={
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    },
    method="POST"
)

try:
    with urllib.request.urlopen(req, timeout=120) as res:
        data = json.loads(res.read().decode("utf-8"))
except Exception as e:
    raise SystemExit(f"API isteği patladı: {e}")

content = data["choices"][0]["message"].get("content", "")
print("\n========== CONDUIT ANALİZ RAPORU ==========\n")
print(content)
print("\n==========================================\n")
