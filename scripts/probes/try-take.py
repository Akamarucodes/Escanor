"""Runs Whisper on a recorded take in several settings and prints what each one hears, to find out why a take comes back empty.
Run with the voice environment's Python:
  ~/Library/Application\\ Support/com.vivekkumar.escanor/voice/venv/bin/python3 scripts/probes/try-take.py [take.wav]
Default take: the voice folder's takes/last-empty-take.wav (the newest take the app got no text from)."""
import array, importlib.util, os, sys, wave

HERE = os.path.dirname(os.path.abspath(__file__))
HELPER = os.path.join(HERE, "..", "..", "src-tauri", "voice", "transcribe.py")
VOICE = os.path.expanduser("~/Library/Application Support/com.vivekkumar.escanor/voice")


def wav_stats(path):
    """Length, rate, peak and the loudest 100 ms block (rms) of a 16-bit mono WAV."""
    with wave.open(path, "rb") as w:
        rate, n, width, ch = w.getframerate(), w.getnframes(), w.getsampwidth(), w.getnchannels()
        raw = w.readframes(n)
    if width != 2:
        return {"rate": rate, "seconds": n / rate if rate else 0, "note": f"not 16-bit ({width * 8})"}
    s = array.array("h"); s.frombytes(raw)
    if ch > 1:
        s = s[::ch]
    vals = [v / 32768.0 for v in s]
    block = max(1, rate // 10)
    loud = 0.0
    for i in range(0, len(vals), block):
        b = vals[i:i + block]
        loud = max(loud, (sum(x * x for x in b) / len(b)) ** 0.5)
    return {"rate": rate, "seconds": round(len(vals) / rate, 2) if rate else 0, "peak": round(max((abs(v) for v in vals), default=0), 3), "loudest_100ms_rms": round(loud, 3)}


def variants(prompt):
    """(label, transcribe options) for every setting that is tried."""
    base = dict(language="en", beam_size=5)
    return [
        ("A. the app today: prompt + voice filter", dict(base, vad_filter=True, initial_prompt=prompt)),
        ("B. NO prompt + voice filter", dict(base, vad_filter=True)),
        ("C. prompt, no voice filter", dict(base, vad_filter=False, initial_prompt=prompt)),
        ("D. NO prompt, NO voice filter", dict(base, vad_filter=False)),
        ("E. NO prompt, NO filter, no repeats (condition_on_previous_text off)", dict(base, vad_filter=False, condition_on_previous_text=False)),
    ]


def main(argv, factory):
    spec = importlib.util.spec_from_file_location("transcribe", HELPER)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    path = argv[1] if len(argv) > 1 else os.path.join(VOICE, "takes", "last-empty-take.wav")
    if not os.path.isfile(path):
        print(f"no take at {path} (the app keeps one only when Whisper found nothing)")
        return 1
    print("take:", path); print("stats:", wav_stats(path))
    model = factory()("small.en", device="cpu", compute_type="int8")
    for label, options in variants(mod.DEFAULT_PROMPT):
        segs, _ = model.transcribe(path, **options)
        print(label + ":", repr(" ".join(" ".join(x.text for x in segs).split())))
    return 0


if __name__ == "__main__":
    def load():
        from faster_whisper import WhisperModel
        return WhisperModel
    sys.exit(main(sys.argv, load))
