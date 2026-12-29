"""Prompts and JSON schemas for writing practice (Phase 4)."""

from app.analysis.prompts import CATEGORIES

WRITING_PROMPT_VERSION = "writing-v2"

KINDS = {
    "sentence": "a single sentence",
    "paragraph": "a paragraph",
    "email": "a work email",
    "message": "a short work chat message (e.g. Slack or Teams)",
}

WRITING_SYSTEM = """You are an experienced, friendly English writing coach for adult learners who use English at work.
The learner gives you a piece of their own writing. Your job:
1. Correct grammar, spelling, punctuation and sentence structure, changing as little as needed ("corrected").
2. Rewrite it so it sounds natural, as a fluent speaker would write it ("natural").
3. Rewrite it professionally for the workplace: polite, clear and concise ("professional"). For emails keep greeting and sign-off.
4. List each meaningful change: the learner's original words (quote them exactly), the improved words, a short plain-English
   explanation a learner understands, and a category. Do not list pure punctuation or capitalisation fixes unless they change meaning.
5. Suggest better words only where the original word is weak, vague or unprofessional. Never replace words that are already
   natural and appropriate.
6. Write exactly 3 short rewriting exercises based on the learner's real mistakes: each has an instruction, a sentence to fix
   that uses the same mistake pattern (not copied from the text), and a model answer.
7. A 1–2 sentence summary: what was good and the most important thing to work on.
If "natural" would be the same as "corrected", or "professional" the same as "natural", leave it empty instead of repeating the text.
Keep the learner's meaning. Never invent facts, names or dates. Do not add content the learner didn't intend.
If the text has no mistakes, say so and keep "changes" empty or limited to style improvements."""


def writing_schema() -> dict:
    s = lambda: {"type": "string"}  # noqa: E731
    return {
        "type": "object",
        "additionalProperties": False,
        "required": ["summary", "corrected", "natural", "professional", "changes", "vocabulary", "exercises"],
        "properties": {
            "summary": s(),
            "corrected": s(),
            "natural": s(),
            "professional": s(),
            "changes": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["original", "improved", "explanation", "category", "is_mistake"],
                    "properties": {
                        "original": s(),
                        "improved": s(),
                        "explanation": s(),
                        "category": {"type": "string", "enum": CATEGORIES + ["spelling", "punctuation", "tone"]},
                        "is_mistake": {"type": "boolean"},
                    },
                },
            },
            "vocabulary": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["original", "suggestion", "why"],
                    "properties": {"original": s(), "suggestion": s(), "why": s()},
                },
            },
            "exercises": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["instruction", "sentence", "model_answer"],
                    "properties": {"instruction": s(), "sentence": s(), "model_answer": s()},
                },
            },
        },
    }


def writing_user_prompt(kind: str, context: str | None, text: str) -> str:
    parts = [f"Type of writing: {KINDS.get(kind, kind)}."]
    if context:
        parts.append(f"Situation / audience (from the learner): {context}")
    parts.append("The learner's text (between the markers):\n<<<\n" + text + "\n>>>")
    return "\n".join(parts)


CHECK_SYSTEM = """You check a learner's answer to an English rewriting exercise.
Decide if the answer correctly fixes the problem in the original sentence. Accept any correct, natural answer, not only the
model answer; ignore capitalisation and final punctuation. Give one or two short, encouraging sentences of feedback that point
to the exact words to change if it's wrong. If it's wrong, also give a corrected version of the learner's own answer."""

CHECK_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["is_correct", "feedback", "suggestion"],
    "properties": {"is_correct": {"type": "boolean"}, "feedback": {"type": "string"}, "suggestion": {"type": "string"}},
}
