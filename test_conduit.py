import os, json, urllib.request, urllib.error

api_key = os.environ.get("OPENAI_API_KEY")
if not api_key:
    print("OPENAI_API_KEY yok. Önce PowerShell'de $env:OPENAI_API_KEY='sk-cdt-...' gir.")
    raise SystemExit

body = {
    "model": "claude-sonnet-4-6",
    "messages": [
        {"role": "user", "content": "Sadece test başarılı yaz."}
    ],
    "stream": False
}

req = urllib.request.Request(
    "https://conduit.ozdoev.net/api/v1/chat/completions",
    data=json.dumps(body).encode("utf-8"),
    headers={
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    },
    method="POST"
)

try:
    with urllib.request.urlopen(req, timeout=60) as res:
        data = json.loads(res.read().decode("utf-8"))
        print(data["choices"][0]["message"].get("content"))
except urllib.error.HTTPError as e:
    print("HTTP ERROR:", e.code)
    print(e.read().decode("utf-8", errors="ignore"))
except Exception as e:
    print("ERROR:", e)
