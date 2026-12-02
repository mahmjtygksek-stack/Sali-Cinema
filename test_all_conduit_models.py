import os, json, urllib.request, urllib.error

api_key = os.environ.get("OPENAI_API_KEY")
if not api_key:
    print("OPENAI_API_KEY yok. Önce $env:OPENAI_API_KEY='sk-cdt-...' gir.")
    raise SystemExit

models = [
    "gpt-4o",
    "gpt-4.1",
    "gpt-5",
    "gpt-5-mini",
    "qwen3-coder",
    "qwen3-max",
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-3-pro",
    "deepseek-v3.2",
    "deepseek-r1",
    "claude-sonnet-4-6",
    "claude-opus-4-8"
]

url = "https://conduit.ozdoev.net/api/v1/chat/completions"

for model in models:
    body = {
        "model": model,
        "messages": [
            {"role": "user", "content": "Sadece test başarılı yaz."}
        ],
        "stream": False
    }

    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        },
        method="POST"
    )

    print("\n==============================")
    print("MODEL:", model)

    try:
        with urllib.request.urlopen(req, timeout=90) as res:
            data = json.loads(res.read().decode("utf-8"))
            content = data["choices"][0]["message"].get("content", "")
            print("CEVAP:", content[:500])
    except urllib.error.HTTPError as e:
        print("HTTP ERROR:", e.code)
        print(e.read().decode("utf-8", errors="ignore")[:500])
    except Exception as e:
        print("ERROR:", e)
