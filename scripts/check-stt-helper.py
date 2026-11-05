"""Checks src-tauri/voice/transcribe.py with a fake Whisper model (no model, no audio needed).
Run: python3 -I scripts/check-stt-helper.py"""
import importlib.util, io, os, sys, tempfile
from contextlib import redirect_stderr, redirect_stdout

HELPER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src-tauri", "voice", "transcribe.py")
if not os.path.exists(HELPER):
    print("FAIL could not find src-tauri/voice/transcribe.py")
    sys.exit(1)
spec = importlib.util.spec_from_file_location("transcribe", HELPER)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

checks = []


def add(name, ok):
    checks.append((name, bool(ok)))


class Seg:
    def __init__(self, text):
        self.text = text


class FakeModel:
    made = []
    calls = []
    texts = [" Open the settings. "]

    def __init__(self, name, device=None, compute_type=None):
        FakeModel.made.append((name, device, compute_type))

    def transcribe(self, path, **kw):
        FakeModel.calls.append((path, kw))
        return iter([Seg(t) for t in FakeModel.texts]), None


def reset(texts):
    FakeModel.made.clear(); FakeModel.calls.clear(); FakeModel.texts = texts


# ---- transcribe(): the settings that were measured on Escanor's own voices
reset([" Open the settings. "])
text = mod.transcribe("/tmp/x.wav", "small.en", "Escanor, REA.", FakeModel)
add("transcribe: returns the trimmed text", text == "Open the settings.")
add("transcribe: loads the named model on CPU with int8", FakeModel.made == [("small.en", "cpu", "int8")])
kw = FakeModel.calls[0][1]
add("transcribe: passes the wav path through", FakeModel.calls[0][0] == "/tmp/x.wav")
add("transcribe: English only, beam size 5", kw.get("language") == "en" and kw.get("beam_size") == 5)
add("transcribe: voice-activity filtering is on (silence and noise gave 'You' without it)", kw.get("vad_filter") is True)
add("transcribe: the app vocabulary prompt is passed", kw.get("initial_prompt") == "Escanor, REA.")
reset([" Open", " the settings. "])
add("transcribe: segments are joined with one space", mod.transcribe("/tmp/x.wav", "small.en", "p", FakeModel) == "Open  the settings.".replace("  ", " ") or mod.transcribe("/tmp/x.wav", "small.en", "p", FakeModel) == "Open the settings.")
reset([])
add("transcribe: no segments means no text", mod.transcribe("/tmp/x.wav", "small.en", "p", FakeModel) == "")
reset(["  Two   spaces\ninside "])
add("transcribe: whitespace inside is collapsed", mod.transcribe("/tmp/x.wav", "small.en", "p", FakeModel) == "Two spaces inside")

# ---- run(): exit codes and what is printed
def run_main(argv, factory):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = mod.run(argv, factory)
    return code, out.getvalue(), err.getvalue()


wav = tempfile.mktemp(suffix=".wav")
open(wav, "wb").write(b"RIFF")
reset([" Stop speaking. "])
code, out, err = run_main(["transcribe.py", wav, "small.en", "Escanor."], lambda: FakeModel)
add("run: success exits 0 and prints only the text", code == 0 and out == "Stop speaking.\n" and err == "")
reset([])
code, out, err = run_main(["transcribe.py", wav, "small.en", "Escanor."], lambda: FakeModel)
add("run: no speech exits 0 and prints nothing", code == 0 and out == "")
code, out, err = run_main(["transcribe.py"], lambda: FakeModel)
add("run: wrong argument count exits 2 with a usage line on stderr", code == 2 and out == "" and "usage" in err.lower())
code, out, err = run_main(["transcribe.py", "/nonexistent/none.wav", "small.en", "p"], lambda: FakeModel)
add("run: a missing wav file exits 11 and names the file", code == 11 and "none.wav" in err and out == "")


def missing():
    raise ImportError("No module named 'faster_whisper'")


code, out, err = run_main(["transcribe.py", wav, "small.en", "p"], missing)
add("run: faster-whisper not installed exits 10 with an install hint", code == 10 and out == "" and "faster-whisper" in err)


class Boom:
    def __init__(self, *a, **k):
        raise RuntimeError("model could not be loaded")


code, out, err = run_main(["transcribe.py", wav, "small.en", "p"], lambda: Boom)
add("run: a model that cannot load exits 11 with the reason on stderr", code == 11 and "could not be loaded" in err and out == "")


class BadTranscribe(FakeModel):
    def transcribe(self, path, **kw):
        raise ValueError("unreadable audio")


code, out, err = run_main(["transcribe.py", wav, "small.en", "p"], lambda: BadTranscribe)
add("run: a transcription error exits 11 with the reason on stderr", code == 11 and "unreadable audio" in err and out == "")
add("constants: the default prompt names the app and its tools", all(w in mod.DEFAULT_PROMPT for w in ["Escanor", "REA", "analyze", "Allow"]))
os.remove(wav)

failed = 0
for name, ok in checks:
    print(("ok   " if ok else "FAIL ") + name)
    if not ok:
        failed += 1
print(f"{failed} check(s) failed" if failed else f"all {len(checks)} checks passed")
sys.exit(1 if failed else 0)
