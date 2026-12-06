"""Review Summariser - zero-dependency Python server (Python 3.9+)."""
import json, os, re, csv, time, threading, webbrowser, urllib.request, urllib.error
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
THEMES = ["Food Quality", "Service & Staff", "Cleanliness", "Wait Time", "Value & Price",
          "Room & Comfort", "Location", "Ambience & Noise", "Booking & Billing", "Amenities"]
SENTIMENTS = ["positive", "negative", "mixed"]

def load_env():
    p = ROOT / ".env"
    if p.exists():
        for line in p.read_text(encoding="utf-8-sig").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

load_env()
PORT = int(os.environ.get("PORT", "8000"))
MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
FALLBACK = os.environ.get("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")

# ---------------- Gemini ----------------
class AIError(Exception):
    pass

def parse_json(text):
    text = re.sub(r"^```(?:json)?|```$", "", text.strip()).strip()
    data = json.loads(text)
    if isinstance(data, dict):
        data = data.get("results", [])
    if not isinstance(data, list):
        raise ValueError("not a list")
    return [d for d in data if isinstance(d, dict)]

def call_gemini(prompt):
    key = os.environ.get("GEMINI_API_KEY", "")
    if not key:
        raise AIError("No API key. Add one in Settings or use Demo mode.")
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}],
                       "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3}}).encode()
    last = "unknown error"
    for model in [MODEL, MODEL, FALLBACK]:
        req = urllib.request.Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                res = json.load(r)
            parts = res["candidates"][0]["content"]["parts"]
            return parse_json("".join(p.get("text", "") for p in parts if not p.get("thought"))), model
        except urllib.error.HTTPError as e:
            try:
                msg = json.load(e)["error"]["message"]
            except Exception:
                msg = e.reason
            last = f"{model}: HTTP {e.code} - {msg}"
            if e.code in (400, 401, 403):
                break
            if e.code in (429, 500, 503):
                time.sleep(15 if e.code == 429 else 4)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            last = f"Network problem: {e}"
            time.sleep(3)
        except (KeyError, IndexError, ValueError):
            last = f"{model} returned an unreadable answer"
    raise AIError(last)

# ---------------- Demo mode (keyword rules, NOT AI) ----------------
KEYS = {
 "Food Quality": "food|dish|chicken|breakfast|pizza|dessert|paneer|biryani|soup|fish|prawn|khana|tasted",
 "Service & Staff": "staff|waiter|receptionist|front desk|service|greeted|nobody",
 "Cleanliness": "clean|hygien|housekeeping|sticky|stain|hair|mould|cockroach|dirty|washroom",
 "Wait Time": "wait|check-in|queue|minutes|seated|slow|hour",
 "Value & Price": "value|price|overpriced|expensive|rates",
 "Room & Comfort": r"\broom\b|bed|mattress|air condition|hot water|slept",
 "Location": "location|parking|metro|area|road|find|setting",
 "Ambience & Noise": "ambience|atmosphere|music|noise|decor|gloomy|crowded",
 "Booking & Billing": "booking|bill|charged|reservation request",
 "Amenities": "pool|gym|wifi|spa|lift"}
POS = "lovely|great|excellent|perfect|fresh|delicious|wonderful|outstanding|warm|attentive|brilliant|help|smile|spotless|hygienic|superb|quick|smooth|immediately|generous|reasonabl|spacious|comfortabl|easy|beautiful|calm|special|effortless|accurate|honoured|fast|treat|impressed|recommend|happily|accha|under fifteen"
NEG = "cold|rubbery|bland|stale|salty|smelled|rude|ignored|dismissive|sticky|hair|mould|cockroach|waited|forty minutes|queue|overpriced|tiny|not justified|cramped|did not|no hot water|hard to find|far from|difficult|loud|noise kept|gloomy|twice|never ordered|disappear|barely|closed|out of order|disappointed|not what|not be coming|fix this|poisoning|two hour|slow|dirty"
URGENT = "poison|doctor|injur|cockroach|charged twice|unsafe|discriminat|allerg"

def demo_analyze(r):
    t = r["review"].lower()
    p, n = len(re.findall(POS, t)), len(re.findall(NEG, t))
    s = "mixed" if p and n else "negative" if n else "positive"
    return {"id": r["id"], "sentiment": s, "themes": [k for k, v in KEYS.items() if re.search(v, t)],
            "urgent": bool(re.search(URGENT, t)), "summary": " ".join(r["review"].split()[:10])}

def demo_draft(r):
    topics = " and ".join(x.lower().replace(" & ", " and ") for x in r.get("themes", [])[:2]) or "your visit"
    opening = {"positive": f"Thank you for your kind words about {topics}. We are delighted you enjoyed your experience.",
               "negative": f"Thank you for telling us about {topics}. We are truly sorry that we let you down.",
               "mixed": f"Thank you for your balanced feedback on {topics}. We are sorry that parts of your visit fell short."}[r.get("sentiment", "mixed")]
    if r.get("urgent"):
        end = "We take this concern very seriously. Please contact our manager directly so it can be looked into properly."
    elif r.get("sentiment") == "positive":
        end = "Your feedback means a lot to our team, and we look forward to welcoming you again."
    else:
        end = "Your comments will be shared with our team, and we hope to give you a better experience in future."
    return {"id": r["id"], "reply": f"Dear Guest,\n\n{opening} {end}\n\nWarm regards,\nGuest Relations Team"}

# ---------------- Tasks ----------------
def run_task(task, reviews, instructions, mode, tone="", feedback=""):
    if mode == "demo":
        fn = demo_analyze if task == "analyze" else demo_draft
        return [fn(r) for r in reviews], "demo-rules"
    if task == "analyze":
        fields = ["id", "type", "business", "review"]  # gold labels and ratings are never sent
        schema = f'Return ONLY a JSON array. Each item: {{"id": string, "sentiment": one of {SENTIMENTS}, "themes": array chosen from {json.dumps(THEMES)}, "urgent": boolean, "summary": string}}'
    else:
        fields = ["id", "type", "business", "review", "sentiment", "themes", "urgent"]
        schema = 'Return ONLY a JSON array. Each item: {"id": string, "reply": string}'
        if tone:
            instructions += f"\nTone: {tone}."
        if feedback:
            instructions += f"\nThe human reviewer asked for this change (follow it unless it breaks a rule above): {feedback}"
    data = [{k: r.get(k) for k in fields} for r in reviews]
    out, model = call_gemini(f"{instructions}\n\n{schema}\n\n<reviews>\n{json.dumps(data, ensure_ascii=False)}\n</reviews>")
    return clean(task, reviews, out), model

def clean(task, reviews, out):
    """Validate model output: keep only known ids, themes and sentiments."""
    by_id = {str(o.get("id")): o for o in out}
    result = []
    for r in reviews:
        o = by_id.get(str(r["id"]))
        if not o:
            continue
        if task == "analyze":
            s = str(o.get("sentiment", "")).lower()
            themes = o.get("themes") if isinstance(o.get("themes"), list) else []
            result.append({"id": r["id"], "sentiment": s if s in SENTIMENTS else "unknown",
                           "themes": [t for t in THEMES if t in themes],
                           "urgent": o.get("urgent") is True or bool(re.search(URGENT, r["review"].lower())),
                           "summary": str(o.get("summary", ""))[:200]})
        elif str(o.get("reply", "")).strip():
            result.append({"id": r["id"], "reply": str(o["reply"]).strip()})
    return result

def sample():
    with open(ROOT / "data" / "reviews.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))

# ---------------- HTTP ----------------
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT / "static"), **k)

    def log_message(self, *a):
        pass

    def local(self):
        return self.headers.get("Host", "").split(":")[0] in ("localhost", "127.0.0.1")

    def send_json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if not self.local():
            return self.send_error(403)
        if self.path == "/api/config":
            return self.send_json({"hasKey": bool(os.environ.get("GEMINI_API_KEY")), "model": MODEL, "themes": THEMES,
                                   "prompts": json.loads((ROOT / "prompts.json").read_text(encoding="utf-8"))})
        if self.path == "/api/sample":
            return self.send_json(sample())
        super().do_GET()

    def do_POST(self):
        if not self.local() or "application/json" not in self.headers.get("Content-Type", ""):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if size > 2_000_000:
                return self.send_json({"error": "Request too large"}, 413)
            d = json.loads(self.rfile.read(size))
            if self.path == "/api/key":
                os.environ["GEMINI_API_KEY"] = str(d.get("key", "")).strip()  # memory only
                return self.send_json({"hasKey": bool(os.environ["GEMINI_API_KEY"])})
            task = {"/api/analyze": "analyze", "/api/draft": "draft"}.get(self.path)
            if not task:
                return self.send_json({"error": "Not found"}, 404)
            res, model = run_task(task, d["reviews"][:25], str(d.get("instructions", "")), d.get("mode", "demo"),
                                  str(d.get("tone", "")), str(d.get("feedback", "")))
            self.send_json({"results": res, "model": model})
        except AIError as e:
            self.send_json({"error": str(e)}, 502)
        except Exception as e:
            self.send_json({"error": f"Bad request: {e}"}, 400)

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://localhost:{PORT}"
    print(f"\n  Review Summariser is running at {url}\n  Press Ctrl+C to stop.\n")
    if not os.environ.get("NO_BROWSER"):
        threading.Timer(0.8, webbrowser.open, [url]).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
