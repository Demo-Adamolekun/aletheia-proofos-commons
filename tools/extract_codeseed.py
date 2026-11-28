"""Extract files from the v16 codeseed markdown into a target directory and verify byte counts + SHA-256."""
import hashlib, os, re, sys, json

src, dest = sys.argv[1], sys.argv[2]
data = open(src, 'rb').read()
text = data.decode('utf-8')
pat = re.compile(r'^=== BEGIN FILE: (.+?) \| bytes=(\d+) \| sha256=([0-9a-f]{64}) ===\n', re.M)
results = {"ok": 0, "mismatch": [], "unsafe": []}
matches = list(pat.finditer(text))
for m in matches:
    path, nbytes, digest = m.group(1), int(m.group(2)), m.group(3)
    start = m.end()
    end_marker = f"\n=== END FILE: {path} ==="
    end = text.find(end_marker, start)
    body = text[start:end]
    raw = body.encode('utf-8')
    # The writer may append a newline before END marker; try exact then strip one trailing newline.
    candidates = [raw, raw + b"\n", raw[:-1] if raw.endswith(b"\n") else raw]
    chosen = None
    for c in candidates:
        if len(c) == nbytes and hashlib.sha256(c).hexdigest() == digest:
            chosen = c; break
    norm = os.path.normpath(path)
    if norm.startswith('..') or os.path.isabs(norm):
        results["unsafe"].append(path); continue
    out = os.path.join(dest, norm)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if chosen is None:
        results["mismatch"].append({"path": path, "declared": nbytes, "got": len(raw)})
        chosen = raw
    else:
        results["ok"] += 1
    with open(out, 'wb') as f:
        f.write(chosen)
print(json.dumps({"files": len(matches), **results}, indent=1)[:3000])
