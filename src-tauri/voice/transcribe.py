"""Escanor speech-to-text helper: turns one WAV file into text with faster-whisper.

Usage: python3 transcribe.py <wav-path> <model-name> [<vocabulary-prompt>]

Prints only the recognised text on stdout (nothing at all when no speech was found).
Exit codes:
  0   success (including "no speech found")
  2   wrong arguments (usage line on stderr)
  10  faster-whisper is not installed (install hint on stderr)
  11  the wav file is missing, the model could not be loaded, or transcription failed (reason on stderr)

The settings are the ones measured by scripts/probes/probe-roundtrip.py: CPU, int8, English only, beam size 5,
voice-activity filtering on (silence and noise produced the invented text "You" without it) and a short
vocabulary prompt with the app's own words."""
import os
import sys

DEFAULT_PROMPT = "Escanor, REA, analyze, JavaScript, Electron, sandbox, Allow."
USAGE = "usage: transcribe.py <wav-path> <model-name> [<vocabulary-prompt>]"

EXIT_OK = 0
EXIT_USAGE = 2
EXIT_NOT_INSTALLED = 10
EXIT_FAILED = 11


def transcribe(wav_path, model_name, prompt, model_class):
    """Transcribe wav_path with model_class(model_name, device="cpu", compute_type="int8").
    Returns the text with all whitespace collapsed to single spaces ("" when there is no speech)."""
    model = model_class(model_name, device="cpu", compute_type="int8")
    segments, _info = model.transcribe(
        wav_path,
        language="en",
        beam_size=5,
        vad_filter=True,
        initial_prompt=prompt,
    )
    return " ".join(" ".join(segment.text for segment in segments).split())


def load_whisper():
    """Import faster-whisper lazily so a missing install is reported with its own exit code."""
    from faster_whisper import WhisperModel
    return WhisperModel


def run(argv, factory):
    """Run the helper. argv is sys.argv-like; factory returns the model class (it may raise ImportError)."""
    if len(argv) not in (3, 4):
        print(USAGE, file=sys.stderr)
        return EXIT_USAGE
    wav_path, model_name = argv[1], argv[2]
    prompt = argv[3] if len(argv) == 4 else DEFAULT_PROMPT
    if not os.path.isfile(wav_path):
        print(f"error: wav file not found: {wav_path}", file=sys.stderr)
        return EXIT_FAILED
    try:
        model_class = factory()
    except ImportError:
        print("error: faster-whisper is not installed (pip install faster-whisper)", file=sys.stderr)
        return EXIT_NOT_INSTALLED
    try:
        text = transcribe(wav_path, model_name, prompt, model_class)
    except Exception as error:  # the Rust side only needs the reason text and the exit code
        print(f"error: {error}", file=sys.stderr)
        return EXIT_FAILED
    if text:
        print(text)
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(run(sys.argv, load_whisper))
