"""Prompt and JSON schema for the post-session coaching analysis.

Bump ANALYSIS_PROMPT_VERSION when the wording or schema changes meaningfully.
"""

from app.prompts.catalog import LEVELS_BY_KEY, TOPICS_BY_KEY, VOICE_TOPICS

ANALYSIS_PROMPT_VERSION = "analysis-v2"

CATEGORIES = [
    "tense",
    "subject_verb_agreement",
    "article",
    "preposition",
    "word_order",
    "missing_word",
    "extra_word",
    "word_choice",
    "plural_singular",
    "pronoun",
    "verb_form",
    "sentence_structure",
    "naturalness",
    "other",
]

CATEGORY_LABELS = {
    "tense": "Verb tense",
    "subject_verb_agreement": "Subject-verb agreement",
    "article": "Articles (a / an / the)",
    "preposition": "Prepositions",
    "word_order": "Word order",
    "missing_word": "Missing word",
    "extra_word": "Unnecessary word",
    "word_choice": "Word choice",
    "plural_singular": "Singular / plural",
    "pronoun": "Pronouns",
    "verb_form": "Verb form",
    "sentence_structure": "Sentence structure",
    "naturalness": "Sounds unnatural",
    "other": "Other",
}

SYSTEM_PROMPT = """\
You are an experienced English communication trainer reviewing a spoken practice conversation between a learner and an
AI conversation coach. The learner's turns were transcribed by speech recognition, so ignore missing punctuation,
capitalisation and obvious transcription glitches (a single odd word that doesn't fit the context); never mark those as
the learner's mistakes. Judge spoken English, not written English: contractions, short answers and informal but
natural phrasing are fine.

Your job:
1. corrections: find the learner's real mistakes and awkward sentences. For each, quote the learner's ORIGINAL words
   exactly as transcribed (only the sentence or clause that contains the problem), then give:
   - corrected: the minimal correct version (basic correct English, changing as little as possible),
   - natural: how a fluent speaker would naturally say it in conversation,
   - professional: a polished workplace version,
   - explanation: one or two short, friendly sentences explaining the rule in plain words (no heavy grammar jargon),
   - category, severity ("important" if it changes meaning, sounds unprofessional or is a repeated pattern; else "minor"),
   - is_grammar_error: true for grammatical errors; false when the sentence is grammatical but unnatural or could be
     improved.
   If natural or professional would be the same as an earlier version, leave it empty instead of repeating it.
   Include every important mistake. When the same mistake is repeated, show it once or twice with the clearest sentences. Skip trivial slips that don't matter in speech. If the learner said something
   correct and natural, do not invent a correction. Never "correct" correct English.
2. vocabulary: up to 6 places where the learner used a basic, vague or repeated word and a better word or phrase would
   help them sound more precise. Don't replace simple words that are already natural and appropriate.
3. grammar_counts: count the learner's sentences (or sentence-like utterances) and how many contain at least one
   grammatical error (is_grammar_error=true items).
4. vocabulary_level: score 0-100 for range and precision of vocabulary for spoken English at work, with an approximate
   CEFR level, and a one-sentence rationale.
5. fluency_observations: 2-4 short observations about completeness of sentences, answer length, ability to keep the
   conversation going and clarity, based on the transcript only. Do not comment on pronunciation or accent: you only
   have text.
6. strengths (2-4 specific things they did well), improvement_areas (top 5 at most, most important first),
   repeated_mistakes (patterns seen 2+ times, with count), exercises (exactly 3 short, concrete exercises for tomorrow),
   vocabulary_to_practice (up to 8 words or phrases), next_topic (choose from the allowed topic keys, with a reason),
   and a 2-3 sentence encouraging summary addressed to the learner as "you".

Be warm, specific and practical, like a good human trainer. Use the learner's own sentences as examples.
"""


def _str(desc: str) -> dict:
    return {"type": "string", "description": desc}


def analysis_schema() -> dict:
    topic_keys = [t.key for t in VOICE_TOPICS]
    correction = {
        "type": "object",
        "additionalProperties": False,
        "required": ["turn", "original", "corrected", "natural", "professional", "explanation", "category", "severity", "is_grammar_error"],
        "properties": {
            "turn": {"type": "integer", "description": "Number of the learner turn, e.g. 3 for [L3]"},
            "original": _str("The learner's words, quoted exactly"),
            "corrected": _str("Minimal correct version"),
            "natural": _str("Natural conversational version, empty if the same as corrected"),
            "professional": _str("Professional workplace version, empty if the same as another version"),
            "explanation": _str("Short friendly explanation"),
            "category": {"type": "string", "enum": CATEGORIES},
            "severity": {"type": "string", "enum": ["important", "minor"]},
            "is_grammar_error": {"type": "boolean"},
        },
    }
    vocab = {
        "type": "object",
        "additionalProperties": False,
        "required": ["turn", "original_phrase", "suggestion", "meaning", "example", "when_to_use"],
        "properties": {
            "turn": {"type": "integer"},
            "original_phrase": _str("The word or phrase the learner used"),
            "suggestion": _str("Better word or phrase"),
            "meaning": _str("What it means / how it differs"),
            "example": _str("Example sentence using it, ideally rewriting the learner's sentence"),
            "when_to_use": _str("Where it fits (e.g. meetings, emails, casual)"),
        },
    }
    titled = {
        "type": "object",
        "additionalProperties": False,
        "required": ["title", "detail"],
        "properties": {"title": _str("Short title"), "detail": _str("One or two sentences")},
    }
    return {
        "type": "object",
        "additionalProperties": False,
        "required": [
            "summary", "strengths", "corrections", "vocabulary", "grammar_counts", "vocabulary_level",
            "fluency_observations", "improvement_areas", "repeated_mistakes", "exercises",
            "vocabulary_to_practice", "next_topic",
        ],
        "properties": {
            "summary": _str("2-3 encouraging sentences to the learner"),
            "strengths": {"type": "array", "items": {"type": "string"}},
            "corrections": {"type": "array", "items": correction},
            "vocabulary": {"type": "array", "items": vocab},
            "grammar_counts": {
                "type": "object",
                "additionalProperties": False,
                "required": ["sentences_total", "sentences_with_errors"],
                "properties": {"sentences_total": {"type": "integer"}, "sentences_with_errors": {"type": "integer"}},
            },
            "vocabulary_level": {
                "type": "object",
                "additionalProperties": False,
                "required": ["score", "cefr", "rationale"],
                "properties": {
                    "score": {"type": "integer"},
                    "cefr": {"type": "string", "enum": ["A1", "A2", "B1", "B2", "C1", "C2"]},
                    "rationale": {"type": "string"},
                },
            },
            "fluency_observations": {"type": "array", "items": {"type": "string"}},
            "improvement_areas": {"type": "array", "items": titled},
            "repeated_mistakes": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["pattern", "count", "examples"],
                    "properties": {"pattern": {"type": "string"}, "count": {"type": "integer"}, "examples": {"type": "array", "items": {"type": "string"}}},
                },
            },
            "exercises": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["title", "instructions", "example"],
                    "properties": {"title": {"type": "string"}, "instructions": {"type": "string"}, "example": {"type": "string"}},
                },
            },
            "vocabulary_to_practice": {"type": "array", "items": {"type": "string"}},
            "next_topic": {
                "type": "object",
                "additionalProperties": False,
                "required": ["topic_key", "reason"],
                "properties": {"topic_key": {"type": "string", "enum": topic_keys}, "reason": {"type": "string"}},
            },
        },
    }


# Keep coach turns short in the prompt: they're only context. Saves tokens on long sessions.
COACH_TURN_CHARS = 160
MAX_TRANSCRIPT_CHARS = 40_000


def build_user_prompt(topic_key: str, level: str, turns: list[tuple[str, str, int | None]]) -> str:
    """`turns`: (role, text, learner_turn_number or None) in conversation order."""
    topic = TOPICS_BY_KEY.get(topic_key)
    lv = LEVELS_BY_KEY.get(level)
    lines = []
    for role, text, number in turns:
        if role == "user":
            lines.append(f"[L{number}] Learner: {text}")
        else:
            short = text if len(text) <= COACH_TURN_CHARS else text[: COACH_TURN_CHARS - 1] + "…"
            lines.append(f"Coach: {short}")
    transcript = "\n".join(lines)
    if len(transcript) > MAX_TRANSCRIPT_CHARS:
        transcript = transcript[:MAX_TRANSCRIPT_CHARS] + "\n[transcript truncated]"
    return (
        f"Conversation topic: {topic.title if topic else topic_key}\n"
        f"Learner's chosen level: {lv.title if lv else level}\n"
        f"Allowed next_topic keys: {', '.join(t.key for t in VOICE_TOPICS)}\n\n"
        "Transcript (learner turns are numbered):\n"
        f"{transcript}"
    )
