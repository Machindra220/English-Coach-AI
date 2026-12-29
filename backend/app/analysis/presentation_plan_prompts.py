"""Prompt and strict schema for the AI Presentation Coach improvement plan.

The model only sees numbers measured by the camera (never images), the learner's
transcript and the communication report. Every point must cite its evidence;
points whose evidence can't be checked are dropped before saving.
"""

PLAN_PROMPT_VERSION = "pplan-v2"

SYSTEM_PROMPT = """\
You are an experienced presentation and English communication trainer writing a short, practical improvement plan
for a learner who just practised speaking on camera.

You receive:
1. CAMERA MEASUREMENTS: percentages and counts measured from the learner's webcam by on-device pose and face tracking.
   Items marked "not measured" could not be seen; say the assessment is limited for them and never guess.
   These are observable movement indicators only. Never infer confidence, emotions, personality, honesty or eye contact.
   "Facing the camera" means head direction, not eye contact.
2. COMMUNICATION REPORT: scores and corrections from a separate analysis of what they said (may be missing).
3. TRANSCRIPT: what the learner said (their words only, verbatim, including mistakes).

Rules:
- Use only this data. Do not invent observations.
- Every did_well and improve item must cite evidence:
  - evidence_type "camera": evidence is exactly one measurement key from the list (e.g. "head.looking_down_pct").
  - evidence_type "transcript": evidence is a short exact quote (3 to 15 words) copied from the learner's transcript.
  - evidence_type "report": evidence is one report key from the list (e.g. "grammar_score").
- Give up to 3 did_well and up to 3 improve items; fewer if the data doesn't support more.
- clarity and professionalism: 1 to 2 sentences each, based on the transcript. If there is too little speech, say so.
- Exercises must be concrete and doable in a few minutes.
- next_session: suggest the most useful next practice.
- Plain, encouraging English at the learner's level. Write to the learner as "you".
"""


def plan_schema() -> dict:
    item_props = {
        "point": {"type": "string"},
        "evidence_type": {"type": "string", "enum": ["camera", "transcript", "report"]},
        "evidence": {"type": "string"},
    }
    return {
        "type": "object",
        "additionalProperties": False,
        "required": ["summary", "clarity", "professionalism", "did_well", "improve", "body_language_exercises", "speaking_exercises", "next_session"],
        "properties": {
            "summary": {"type": "string"},
            "clarity": {"type": "string"},
            "professionalism": {"type": "string"},
            "did_well": {
                "type": "array",
                "items": {"type": "object", "additionalProperties": False, "required": list(item_props), "properties": item_props},
            },
            "improve": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": [*item_props, "suggestion"],
                    "properties": {**item_props, "suggestion": {"type": "string"}},
                },
            },
            "body_language_exercises": {"type": "array", "items": {"type": "string"}},
            "speaking_exercises": {"type": "array", "items": {"type": "string"}},
            "next_session": {
                "type": "object",
                "additionalProperties": False,
                "required": ["mode", "topic", "duration_min", "reason"],
                "properties": {
                    "mode": {"type": "string", "enum": ["interview", "presentation", "meeting", "camera_only"]},
                    "topic": {"type": "string"},
                    "duration_min": {"type": "integer", "enum": [2, 5, 10, 15]},
                    "reason": {"type": "string"},
                },
            },
        },
    }


TRANSCRIPT_CHARS = 9000
TRANSCRIPT_CHARS_WITH_REPORT = 5000

MODE_LABEL = {"interview": "Interview practice", "presentation": "Presentation practice", "meeting": "Business meeting practice", "camera_only": "Camera practice"}


def build_user_prompt(*, mode: str, scenario: str, topic: str | None, level: str, camera: dict[str, float | int | str | None],
                      report: dict[str, float | int | str | None] | None, corrections: list[tuple[str, str]], learner_turns: list[str]) -> str:
    cam_lines = [f"- {k}: {v}" for k, v in camera.items() if v is not None]
    missing = [k for k, v in camera.items() if v is None]
    if missing:
        cam_lines.append(f"- not measured: {', '.join(missing)}")
    if report:
        rep_lines = [f"- {k}: {'not assessed' if v is None else v}" for k, v in report.items()]
        rep_lines += [f'- correction: "{o}" -> "{c}"' for o, c in corrections[:8]]
    else:
        rep_lines = ["- (no communication report available)"]
    transcript = "\n".join(f"{i + 1}. {t}" for i, t in enumerate(learner_turns)) or "(no speech recorded)"
    # The report already covers the language of the whole talk; then the opening and the ending are enough here.
    limit = TRANSCRIPT_CHARS_WITH_REPORT if report else TRANSCRIPT_CHARS
    if len(transcript) > limit:
        ending = limit // 3
        transcript = transcript[: limit - ending] + "\n[...]\n" + transcript[-ending:]
    return (
        f"Practice: {MODE_LABEL.get(mode, mode)}. Scenario: {scenario}. Learner's topic/details: {topic or '-'}. Level: {level}.\n\n"
        "CAMERA MEASUREMENTS (percent of measured time unless stated):\n" + "\n".join(cam_lines) + "\n\n"
        "COMMUNICATION REPORT:\n" + "\n".join(rep_lines) + "\n\n"
        "TRANSCRIPT (learner only):\n" + transcript
    )
