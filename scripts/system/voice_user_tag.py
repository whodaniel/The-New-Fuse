#!/usr/bin/env python3
"""Format user voice utterances with speaker routing tags (U2A)."""

from __future__ import annotations

import os
import random
import re
import sys
import time

U2A_RE = re.compile(r"^\[U2A\b[^\]]*\]\s*(.+)$", re.IGNORECASE)

# Canonical Whisper/browser silence-hallucination & filler drop list shared
# across voice_server.py and stream_watch.py (single source of truth).
NOISE_TRANSCRIPTS = {
    "transcription",
    "thank you",
    "thanks",
    "thanks for watching",
    "thank you for watching",
    "thank you for watching okay",
    "thanks for listening",
    "you",
    "mm",
    "mmm",
    "hmm",
    "uh",
    "um",
    "ah",
    "oh",
    "bye",
    "okay",
    "ok",
    "subtitle",
    "subtitles",
    "subtitles by",
    "music",
    "applause",
    "silence",
    "blank audio",
    "clears throat",
    "cough",
    "coughing",
    "sigh",
    "sighs",
    "laughter",
    "laughs",
    "the end",
    # Observed Whisper silence-loop hallucinations on macOS mic idle buffers.
    "and the other one",
    "and the new one",
    "and the",
    "and data",
    "and then we ll see our next video",
    "and then we can change the world thank you for watching okay",
}

# Pure stage directions / non-speech Whisper annotations like "(clears throat)." or "[Music]".
STAGE_DIRECTION_RE = re.compile(r"^[\(\[\*][^\)\]\*]{1,60}[\)\]\*][\.\!\?]*$")

_RECENT_SHORT_PHRASES: list[tuple[float, str]] = []
_REPEAT_HALLUCINATION_WINDOW_SEC = float(
    os.environ.get("VOICE_REPEAT_HALLUCINATION_WINDOW_SEC", "600")
)
_REPEAT_HALLUCINATION_MAX_TOKENS = 6
_REPEAT_HALLUCINATION_THRESHOLD = int(
    os.environ.get("VOICE_REPEAT_HALLUCINATION_THRESHOLD", "2")
)


def is_noise_transcript(text: str, *, track_repeats: bool = False) -> bool:
    """Drop Whisper/browser filler, stage directions, and silence-loop hallucinations."""
    cleaned = " ".join((text or "").split()).strip()
    if not cleaned:
        return True
    if STAGE_DIRECTION_RE.match(cleaned):
        return True
    letters = re.sub(r"[^a-z0-9]+", "", cleaned.lower())
    if len(letters) < 4:
        return True
    norm = re.sub(r"[^a-z0-9\s]+", " ", cleaned.lower())
    norm = " ".join(norm.split())
    if norm in NOISE_TRANSCRIPTS:
        return True
    tokens = norm.split()
    if len(tokens) == 1 and tokens[0] in NOISE_TRANSCRIPTS:
        return True
    # Single-word stutter loops from Whisper on ambient audio (e.g. "Oh, no, no, no, no, no!").
    if len(tokens) >= 4:
        counts: dict[str, int] = {}
        for tok in tokens:
            counts[tok] = counts.get(tok, 0) + 1
        dominant = max(counts.values())
        if dominant / len(tokens) >= 0.75:
            return True
    if track_repeats and len(tokens) <= _REPEAT_HALLUCINATION_MAX_TOKENS:
        now = time.time()
        cutoff = now - _REPEAT_HALLUCINATION_WINDOW_SEC
        _RECENT_SHORT_PHRASES[:] = [
            (ts, phrase) for (ts, phrase) in _RECENT_SHORT_PHRASES if ts >= cutoff
        ]
        consecutive = 0
        for _, prev in reversed(_RECENT_SHORT_PHRASES):
            if prev == norm:
                consecutive += 1
            else:
                break
        _RECENT_SHORT_PHRASES.append((now, norm))
        if consecutive >= _REPEAT_HALLUCINATION_THRESHOLD:
            return True
    return False


def normalize_profile(raw: str | None) -> str:
    profile = (raw or "main").strip().lower()
    profile = re.sub(r"[^a-z0-9_-]+", "_", profile).strip("_")
    return profile or "main"


def default_speaker_name() -> str:
    for key in ("VOICE_SPEAKER_NAME", "USER", "LOGNAME"):
        value = os.environ.get(key, "").strip()
        if value:
            return value
    return "operator"


def default_speaker_id(speaker_name: str) -> str:
    explicit = os.environ.get("VOICE_SPEAKER_ID", "").strip()
    if explicit:
        return explicit
    token = re.sub(r"[^A-Z0-9]+", "_", speaker_name.upper()).strip("_") or "OPERATOR"
    return f"TNF:USER:{token}:001"


def format_user_utterance(
    text: str,
    *,
    profile: str | None = None,
    speaker_name: str | None = None,
    speaker_id: str | None = None,
) -> str:
    body = re.sub(r"\s+", " ", (text or "").strip())
    if not body:
        return ""

    resolved_profile = normalize_profile(profile or os.environ.get("VOICEBRIDGE_PROFILE", "main"))
    resolved_name = (speaker_name or default_speaker_name()).strip()
    resolved_id = (speaker_id or default_speaker_id(resolved_name)).strip()
    msg_id = f"{int(time.time())}-{os.getpid()}-{random.randint(0, 99999)}"
    return (
        f"[U2A from:{resolved_name} speaker:{resolved_id} profile:{resolved_profile} id:{msg_id}] "
        f"{body}"
    )


def body_for_injection(text: str) -> str:
    stripped = (text or "").strip()
    if not stripped:
        return ""
    match = U2A_RE.match(stripped)
    if match:
        return match.group(1).strip()
    return stripped


def parse_user_utterance(text: str) -> dict[str, str]:
    stripped = (text or "").strip()
    match = re.match(
        r"^\[U2A\b[^\]]*from:([^\s\]]+)[^\]]*speaker:([^\s\]]+)[^\]]*profile:([^\s\]]+)[^\]]*id:([^\s\]]+)\]\s*(.*)$",
        stripped,
        re.IGNORECASE | re.DOTALL,
    )
    if not match:
        return {
            "from": default_speaker_name(),
            "speaker": default_speaker_id(default_speaker_name()),
            "profile": normalize_profile(os.environ.get("VOICEBRIDGE_PROFILE", "main")),
            "id": "",
            "body": stripped,
            "tagged": stripped,
        }
    return {
        "from": match.group(1).strip(),
        "speaker": match.group(2).strip(),
        "profile": normalize_profile(match.group(3)),
        "id": match.group(4).strip(),
        "body": match.group(5).strip(),
        "tagged": stripped,
    }


if __name__ == "__main__":
    raw = " ".join(sys.argv[1:]).strip()
    if not raw and not sys.stdin.isatty():
        raw = sys.stdin.read().strip()
    tagged = format_user_utterance(raw)
    if tagged:
        print(tagged)
