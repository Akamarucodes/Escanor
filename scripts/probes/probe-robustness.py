"""Robustness probe for Escanor's speech-to-text settings. Nobody has to speak: Escanor's own Piper voice (Alba) says
10 phrases and the audio is then damaged the way a real microphone damages it. Two Whisper settings are compared:

  current  what src-tauri/voice/transcribe.py does today (voice filter on, vocabulary prompt, beam 5)
  tuned    the same plus condition_on_previous_text=False and a more patient voice filter
           (threshold 0.35 instead of 0.5, so quiet speech is not cut; 600 ms of silence to split; 300 ms padding)

Conditions (the first one is the reference):
  clean16        Piper audio resampled to 16 kHz by PyAV (a good resampler)
  box48          the path the app takes: 48 kHz capture averaged down to 16 kHz in groups of three (src/mic.js downsample)
  quiet0.05      box48 scaled to a peak of 0.05, as a soft voice or a far microphone gives, NOT normalized (the app before)
  quiet0.05+norm the same, then normalized like src/mic.js normalizePeak (the app now)
  quiet0.015+norm an even quieter take (the gain cap of 20 leaves it at a peak of 0.3)
  noise10+norm   box48 plus room-like noise at 10 dB signal-to-noise, normalized
  noise3+norm    the same at 3 dB (very noisy)
Then 5 s of silence and 5 s of low noise are run through both settings: they must come back empty.

Run on the Mac, from the repo root:  ~/Library/Application\\ Support/com.vivekkumar.escanor/voice/venv/bin/python3 scripts/probes/probe-robustness.py
Needs faster-whisper and numpy (both are in the voice venv) and the installed Alba voice. FAST=1 uses base.en instead of
small.en. The damaged audio is synthetic, so this measures how much the settings help or hurt, not accuracy on a real room."""
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

APP = Path.home() / "Library/Application Support/com.vivekkumar.escanor/voice"
PIPER_PY = APP / "venv/bin/python3"
VOICE = "en_GB-alba-medium"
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
SR = 16000
PROMPT = "Escanor, REA, analyze, JavaScript, Electron, sandbox, Allow."
CONFIGS = {
    "current": dict(vad_filter=True, initial_prompt=PROMPT),
    "tuned": dict(
        vad_filter=True,
        initial_prompt=PROMPT,
        condition_on_previous_text=False,
        vad_parameters=dict(threshold=0.35, min_silence_duration_ms=600, speech_pad_ms=300),
    ),
}
NORMALIZE_TARGET = 0.8  # must match NORMALIZE_TARGET in src/mic.js
NORMALIZE_MAX_GAIN = 20  # must match NORMALIZE_MAX_GAIN in src/mic.js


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


def box_down_by_three(x48):
    """src/mic.js downsample(samples, 48000, 16000): every output sample is the mean of three input samples."""
    import numpy as np
    n = (len(x48) // 3) * 3
    return x48[:n].reshape(-1, 3).mean(axis=1).astype("float32")


def set_peak(x, peak):
    import numpy as np
    p = float(np.max(np.abs(x))) if len(x) else 0.0
    return x if p == 0 else (x * (peak / p)).astype("float32")


def normalize_peak(x):
    """src/mic.js normalizePeak: raise to a peak of 0.8, gain at most 20, silence and loud takes unchanged."""
    import numpy as np
    p = float(np.max(np.abs(x))) if len(x) else 0.0
    if p == 0 or p >= NORMALIZE_TARGET:
        return x.copy()
    return (x * min(NORMALIZE_MAX_GAIN, NORMALIZE_TARGET / p)).astype("float32")


def room_noise(n, rng):
    """Low-frequency-heavy noise (a one-pole low-pass of white noise), closer to a room than white noise is."""
    import numpy as np
    w = rng.normal(0, 1, n)
    out = np.empty(n)
    acc = 0.0
    for i in range(n):
        acc = 0.95 * acc + w[i]
        out[i] = acc
    return out.astype("float32")


def add_noise_snr(x, snr_db, rng):
    """Adds room noise so that rms(signal) / rms(noise) is snr_db decibels."""
    import numpy as np
    noise = room_noise(len(x), rng)
    sig = float(np.sqrt(np.mean(x.astype("float64") ** 2)))
    nz = float(np.sqrt(np.mean(noise.astype("float64") ** 2)))
    return (x + noise * (sig / (10 ** (snr_db / 20)) / nz)).astype("float32")


def synthesize(text, out):
    model = APP / "models" / f"{VOICE}.onnx"
    subprocess.run([str(PIPER_PY), "-m", "piper", "-m", str(model), "-f", str(out)],
                   input=text.encode(), check=True, capture_output=True, timeout=60)


def heard(model, audio, cfg):
    segments, _info = model.transcribe(audio, language="en", beam_size=5, **cfg)
    return " ".join(" ".join(s.text for s in segments).split())


def main():
    import numpy as np
    from faster_whisper import WhisperModel
    from faster_whisper.audio import decode_audio
    for need in (PIPER_PY, APP / "models" / f"{VOICE}.onnx"):
        if not Path(need).exists():
            sys.exit(f"missing: {need}")
    rng = np.random.default_rng(3)
    tmp = Path(tempfile.mkdtemp(prefix="escanor-robust-"))
    clean16, box16 = [], []
    for i, phrase in enumerate(PHRASES, 1):
        p = tmp / f"{i:02d}.wav"
        synthesize(phrase, p)
        clean16.append(np.asarray(decode_audio(str(p), sampling_rate=SR), dtype="float32"))
        box16.append(box_down_by_three(np.asarray(decode_audio(str(p), sampling_rate=48000), dtype="float32")))
    conditions = {
        "clean16": clean16,
        "box48": box16,
        "quiet0.05": [set_peak(x, 0.05) for x in box16],
        "quiet0.05+norm": [normalize_peak(set_peak(x, 0.05)) for x in box16],
        "quiet0.015+norm": [normalize_peak(set_peak(x, 0.015)) for x in box16],
        "noise10+norm": [normalize_peak(add_noise_snr(x, 10, rng)) for x in box16],
        "noise3+norm": [normalize_peak(add_noise_snr(x, 3, rng)) for x in box16],
    }
    name = "base.en" if os.environ.get("FAST") == "1" else "small.en"
    t0 = time.time()
    model = WhisperModel(name, device="cpu", compute_type="int8")
    print(f"##### {name} loaded in {time.time() - t0:.1f}s")
    rows = []
    for cname, clips in conditions.items():
        for kname, cfg in CONFIGS.items():
            exact = errs = total = 0
            t1 = time.time()
            for phrase, audio in zip(PHRASES, clips):
                try:
                    text = heard(model, audio, cfg)
                except Exception as e:  # a wrong setting name must show up here, loudly
                    sys.exit(f"transcribe failed for {kname}: {type(e).__name__}: {e}")
                e, n = word_errors(phrase, text)
                errs += e
                total += n
                exact += 1 if e == 0 else 0
                if e:
                    print(f"  [{cname} / {kname}] said {phrase!r} -> heard {text!r}")
            rows.append(f"{cname:16} {kname:8} {exact:2}/10 exact, WER {100 * errs / total:5.1f}%, {(time.time() - t1) / len(PHRASES):.1f}s per clip")
    print("\n##### silence and noise must come back empty")
    quiet_noise = (rng.normal(0, 0.01, SR * 5)).astype("float32")
    for label, audio in (("5 s silence", np.zeros(SR * 5, dtype="float32")), ("5 s low noise", quiet_noise),
                         ("5 s room noise, normalized", normalize_peak(room_noise(SR * 5, rng) * 0.002))):
        for kname, cfg in CONFIGS.items():
            print(f"  {label:28} {kname:8} -> heard {heard(model, audio, cfg)!r}")
    print("\n=== SUMMARY (condition, setting, exact phrases, word error rate) ===")
    print("\n".join(rows))


if __name__ == "__main__":
    main()
