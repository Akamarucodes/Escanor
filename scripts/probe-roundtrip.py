"""Round-trip probe: Escanor's own Piper voices say 10 phrases, Whisper transcribes them back.

Tests the transcription pipeline on clear normal speech without anyone speaking (a proxy: synthetic speech is cleaner
than a real microphone). Also tests silence and low room-like noise, where Whisper is known to invent text, with and
without voice-activity filtering. Reads the Piper voices installed by the app; needs faster-whisper and numpy."""
import re, subprocess, sys, tempfile, time, wave
from pathlib import Path

APP = Path.home() / "Library/Application Support/com.vivekkumar.escanor/voice"
PIPER_PY = APP / "venv/bin/python3"
VOICES = {"alba": "en_GB-alba-medium", "jenny": "en_GB-jenny_dioco-medium"}
PHRASES = [
    "Greetings Escanor, how are you today",
    "Analyze the media preview extension",
    "Remember that I prefer short answers",
    "What did I ask you to remember",
    "Forget that I like tea",
    "Explain what this application does",
    "Open the settings",
    "Delete this chat",
    "Write a test for the summarize function",
    "Stop speaking",
]
MODELS = ["base.en", "small.en"]
CONFIGS = {
    "plain": {},
    "vad+prompt": {"vad_filter": True, "initial_prompt": "Escanor, REA, analyze, JavaScript, Electron, sandbox, Allow."},
}
SR = 16000


def words(s):
    return re.findall(r"[a-z0-9']+", s.lower())


def word_errors(ref, hyp):
    """Word-level edit distance (substitutions + insertions + deletions) and the reference length."""
    r, h = words(ref), words(hyp)
    prev = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        cur = [i] + [0] * len(h)
        for j in range(1, len(h) + 1):
            cost = 0 if r[i - 1] == h[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
        prev = cur
    return prev[len(h)], len(r)


def write_wav(path, samples):
    import numpy as np
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())


def synthesize(voice_id, text, out):
    model = APP / "models" / f"{voice_id}.onnx"
    subprocess.run([str(PIPER_PY), "-m", "piper", "-m", str(model), "-f", str(out)],
                   input=text.encode(), check=True, capture_output=True, timeout=60)


def heard_text(model, path, cfg):
    segs, _ = model.transcribe(str(path), language="en", beam_size=5, **cfg)
    return " ".join(s.text for s in segs).strip()


def main():
    import numpy as np
    for need in [PIPER_PY] + [APP / "models" / f"{v}.onnx" for v in VOICES.values()]:
        if not need.exists():
            sys.exit(f"missing: {need}")
    from faster_whisper import WhisperModel
    tmp = Path(tempfile.mkdtemp(prefix="escanor-roundtrip-"))
    clips = {}
    for vname, vid in VOICES.items():
        for i, phrase in enumerate(PHRASES, 1):
            p = tmp / f"{vname}{i:02d}.wav"
            synthesize(vid, phrase, p)
            clips[(vname, i)] = p
    rng = np.random.default_rng(1)
    silence = tmp / "silence.wav"; write_wav(silence, np.zeros(SR * 5, dtype="float32"))
    noise = tmp / "noise.wav"; write_wav(noise, rng.normal(0, 0.01, SR * 5).astype("float32"))
    summary = []
    for mname in MODELS:
        t0 = time.time()
        model = WhisperModel(mname, device="cpu", compute_type="int8")
        print(f"\n##### {mname} loaded in {time.time() - t0:.1f}s")
        for cname, cfg in CONFIGS.items():
            for vname in VOICES:
                exact = errs = total = 0
                t1 = time.time()
                for i, phrase in enumerate(PHRASES, 1):
                    heard = heard_text(model, clips[(vname, i)], cfg)
                    e, n = word_errors(phrase, heard)
                    errs += e; total += n; exact += 1 if e == 0 else 0
                    if e:
                        print(f"  [{mname} {cname} {vname}] said {phrase!r} -> heard {heard!r}")
                dur = time.time() - t1
                summary.append(f"{mname:8} {cname:11} {vname:6} {exact}/10 exact, WER {100 * errs / total:5.1f}%, {dur / len(PHRASES):.1f}s per clip")
            for label, path in (("silence", silence), ("noise", noise)):
                print(f"  [{mname} {cname}] 5 s of {label} -> heard {heard_text(model, path, cfg)!r}")
    print("\n=== SUMMARY ===")
    print("\n".join(summary))


if __name__ == "__main__":
    main()
