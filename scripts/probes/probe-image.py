#!/usr/bin/env python3
"""Probe: do Escanor's free Gemini models accept an image on the OpenAI-compatible endpoint, and do they see it?

Sends a tiny generated PNG (left half red, right half blue) as a base64 data URL to each model and asks what colours
it shows. Prints the HTTP status, the reply, and a verdict. Uses the Gemini key from Escanor's private key file (the file
Escanor itself uses since P62); the key is never printed and never put on a command line (curl reads it from stdin).

Only the two default models are probed, not gemini-3.5-flash (its free quota is 20 requests a day).

  python3 scripts/probes/probe-image.py          real probe (2 requests)
  python3 scripts/probes/probe-image.py --dry    only builds and checks the PNG and the request body, no network
  python3 scripts/probes/probe-image.py --check-key    only reads the key file and says how many characters it has, no network
"""
import base64, json, struct, subprocess, sys, tempfile, zlib, os

URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
MODELS = ["gemini-flash-lite-latest", "gemma-4-26b-a4b-it"]
SERVICE, ACCOUNT = "com.vivekkumar.escanor", "gemini-api-key"
KEY_FILE = os.path.join(os.path.expanduser("~"), "Library", "Application Support", SERVICE, "keys", SERVICE + "__" + ACCOUNT + ".key")
QUESTION = "What colours do you see in this image, and where is each one? Answer in one short sentence."


def make_png(width=128, height=64):
    """Left half red, right half blue, 8-bit RGB."""
    rows = b""
    for _ in range(height):
        rows += b"\x00" + (b"\xff\x00\x00" * (width // 2)) + (b"\x00\x00\xff" * (width - width // 2))

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def check_png(data):
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "bad signature"
    pos, seen = 8, []
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        kind, body = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + length]
        (crc,) = struct.unpack(">I", data[pos + 8 + length:pos + 12 + length])
        assert crc == zlib.crc32(kind + body) & 0xFFFFFFFF, "bad crc in " + kind.decode()
        seen.append(kind.decode())
        if kind == b"IDAT":
            raw = zlib.decompress(body)
            w, h = struct.unpack(">II", data[16:24])
            assert len(raw) == h * (1 + 3 * w), "wrong pixel data size"
            assert raw[1:4] == b"\xff\x00\x00" and raw[1 + 3 * (w - 1):1 + 3 * w] == b"\x00\x00\xff", "wrong colours"
        pos += 12 + length
    assert seen == ["IHDR", "IDAT", "IEND"], seen
    return True


def body_for(model, png):
    b64 = base64.b64encode(png).decode("ascii")
    return {
        "model": model,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": QUESTION},
                {"type": "image_url", "image_url": {"url": "data:image/png;base64," + b64}},
            ],
        }],
    }


def read_key():
    try:
        with open(KEY_FILE) as f:
            key = f.read().strip()
    except OSError:
        key = ""
    if not key:
        sys.exit("No Gemini key in %s. Open Escanor Settings and paste the key there." % KEY_FILE)
    return key


def call(key, body):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(body, f)
        path = f.name
    try:
        cfg = 'header = "Authorization: Bearer %s"\nheader = "Content-Type: application/json"\n' % key
        r = subprocess.run(["/usr/bin/curl", "-sS", "-m", "90", "-K", "-", "-o", "-", "-w", "\n%{http_code}",
                            "--data-binary", "@" + path, URL],
                           input=cfg, capture_output=True, text=True)
    finally:
        os.unlink(path)
    out = r.stdout
    code = out.rsplit("\n", 1)[-1].strip() if "\n" in out else "?"
    text = out.rsplit("\n", 1)[0] if "\n" in out else out
    return code, text, r.stderr.strip()


def reply_of(text):
    try:
        j = json.loads(text)
    except ValueError:
        return None, text[:300]
    if isinstance(j, list) and j:
        j = j[0]
    try:
        return j["choices"][0]["message"]["content"], None
    except (KeyError, IndexError, TypeError):
        err = j.get("error", j) if isinstance(j, dict) else j
        return None, (err.get("message") if isinstance(err, dict) else str(err))[:300]


def main():
    if "--check-key" in sys.argv:
        print("key ok: %d characters read from %s" % (len(read_key()), KEY_FILE))
        return
    png = make_png()
    check_png(png)
    print("png ok: %d bytes, left red, right blue" % len(png))
    if "--dry" in sys.argv:
        b = body_for(MODELS[0], png)
        part = b["messages"][0]["content"][1]["image_url"]["url"]
        assert part.startswith("data:image/png;base64,") and base64.b64decode(part.split(",", 1)[1]) == png
        print("request body ok: text part + image_url data URL (%d chars), models %s" % (len(part), MODELS))
        return
    key = read_key()
    for model in MODELS:
        code, text, err = call(key, body_for(model, png))
        reply, problem = reply_of(text)
        print("\n== %s" % model)
        print("HTTP %s" % code)
        if err:
            print("curl: " + err[:200])
        if reply is not None:
            low = reply.lower()
            sees = "red" in low and "blue" in low
            print("reply: " + reply.strip()[:300])
            print("VERDICT: " + ("SEES THE IMAGE (named red and blue)" if sees else "answered but did NOT name red and blue"))
        else:
            print("error: " + str(problem))
            print("VERDICT: NO IMAGE SUPPORT (or request refused)")


if __name__ == "__main__":
    main()
