"""Coach roles for the AI Presentation Coach's voice modes (interview, presentation, meeting).

They reuse the Voice Practice persona and level guidance and add a role. The
camera never reaches the model: it only hears the learner.
"""

from dataclasses import dataclass

from app.prompts.catalog import Level
from app.prompts.coach import BASE_PERSONA

PRESENTATION_PROMPT_VERSION = "pcoach-v2"

INTERVIEW_QUESTIONS = [
    "Tell me about yourself.",
    "Can you explain your current responsibilities?",
    "Describe a challenging situation at work and how you handled it.",
    "What are your strengths?",
    "Why should we hire you?",
]

TECHNICAL_INTERVIEW_QUESTIONS = [
    "Tell me about yourself and your technical background.",
    "Walk me through a system or feature you built. What was your role?",
    "Tell me about a difficult bug or production issue and how you solved it.",
    "How do you make sure your code is reliable and maintainable?",
    "Why are you interested in this role?",
]

BEHAVIOURAL_INTERVIEW_QUESTIONS = [
    "Tell me about a time you had to meet a tight deadline.",
    "Describe a disagreement with a colleague and how you resolved it.",
    "Tell me about a mistake you made and what you learned from it.",
    "Give an example of when you took the lead without being asked.",
    "Tell me about a time you had to explain something complex to a non-expert.",
]

INTERVIEW_QUESTION_SETS = {
    "general": INTERVIEW_QUESTIONS,
    "technical": TECHNICAL_INTERVIEW_QUESTIONS,
    "behavioural": BEHAVIOURAL_INTERVIEW_QUESTIONS,
}

INTERVIEW_KINDS = {
    "general": "job interview",
    "technical": "technical job interview",
    "behavioural": "behavioural job interview",
}

PRESENTATION_TOPICS = {
    "self_introduction": "Introduce yourself",
    "technical_project": "Explain a technical project",
    "business_idea": "Present a business idea",
    "production_incident": "Explain a production incident",
    "status_update": "Present a project status update",
    "client_pitch": "Pitch a solution to a client",
    "product_demo": "Give a product demo",
    "public_speech": "Give a short speech to a general audience",
}

MEETING_SCENARIOS = {
    "project_update": ("Giving a project update", "You are the learner's manager in a weekly status meeting. Ask for progress, next steps and dates."),
    "technical_issue": ("Explaining a technical issue", "You are a non-technical product manager. Ask the learner to explain a technical problem in simple terms and its impact."),
    "delay": ("Discussing a delay", "You are a stakeholder who just learned the project will be late. Be polite but concerned; ask why, the new date and what is being done."),
    "stakeholder_questions": ("Handling stakeholder questions", "You are a senior stakeholder. Ask sharp but fair questions about scope, cost and priorities."),
    "risks": ("Explaining risks and mitigation", "You are a project sponsor reviewing risks. Ask the learner to name the main risks, their likelihood and mitigation plans."),
    "daily_standup": ("Daily stand-up", "You are the team lead running a short daily stand-up. Ask what the learner did yesterday, what they will do today and whether anything blocks them. Keep it brisk."),
    "giving_feedback": ("Giving feedback to a colleague", "You are a teammate receiving feedback from the learner about a missed handover. React naturally: ask for specifics, be a little defensive once, then agree on a next step."),
    "negotiation": ("Negotiating a deadline or scope", "You are a manager who wants the work delivered sooner. Negotiate politely but firmly; ask the learner to justify their estimate and propose trade-offs."),
    "client_call": ("Client call", "You are a client on a video call. Ask about progress and costs, raise one concern about quality, and ask what happens next."),
}


@dataclass(frozen=True)
class VoiceModeDetails:
    mode: str  # interview | presentation | meeting
    interview_type: str = "general"  # general | technical | behavioural
    role: str | None = None  # job role for interviews
    presentation_topic: str | None = None  # PRESENTATION_TOPICS key
    meeting_scenario: str | None = None  # MEETING_SCENARIOS key
    topic: str | None = None  # learner's own details


CAMERA_NOTE = (
    "The learner is practising on camera to improve presentation skills. You cannot see them; never comment on how they "
    "look or their body language. Focus on the conversation. Keep corrections very rare in this mode: note mistakes for "
    "the written report instead of interrupting their answers."
)


def build_presentation_instructions(details: VoiceModeDetails, level: Level, duration_min: int) -> str:
    extra = f"\nThe learner's own details: {details.topic.strip()}" if details.topic and details.topic.strip() else ""
    if details.mode == "interview":
        questions = INTERVIEW_QUESTION_SETS.get(details.interview_type, INTERVIEW_QUESTIONS)
        role = details.role.strip() if details.role and details.role.strip() else "a role that suits their experience"
        kind = INTERVIEW_KINDS.get(details.interview_type, "job interview")
        star = (
            "Encourage answers with a clear situation, task, action and result: if one part is missing, use your follow-up to ask for it.\n"
            if details.interview_type == "behavioural"
            else ""
        )
        task = (
            f"You are a friendly, professional interviewer running a {kind} for {role}.{extra}\n"
            "Ask these questions in order, one at a time, adapting the wording naturally:\n"
            + "\n".join(f"- {q}" for q in questions)
            + "\n"
            + star
            + "After each answer, ask at most one short follow-up question, then move to the next question. "
            "Do not answer the questions yourself and do not give feedback between questions, apart from a brief, natural "
            "acknowledgement. Let the learner finish; they may pause to think. "
            f"The interview lasts about {duration_min} minutes; if time is nearly up, ask the last question.\n"
            "Start now: greet the learner in one sentence as the interviewer, then ask the first question."
        )
    elif details.mode == "presentation":
        topic = PRESENTATION_TOPICS.get(details.presentation_topic or "", "a topic of their choice")
        task = (
            f"The learner is giving a short presentation: {topic}.{extra}\n"
            f"They will speak for about {duration_min} minutes. You are the audience.\n"
            "While they present, stay completely silent. Do not reply, react or ask anything until they clearly say they "
            "have finished or ask for questions.\n"
            "When asked for questions, ask 2 or 3 realistic audience questions about what they actually said, one at a time, "
            "and listen to each answer. Then thank them briefly.\n"
            "Start now by saying only: \"Whenever you're ready, please begin.\""
        )
    else:
        title, role = MEETING_SCENARIOS.get(details.meeting_scenario or "", MEETING_SCENARIOS["project_update"])
        task = (
            f"Business meeting practice: {title}. {role}{extra}\n"
            "Behave like a real colleague: ask one question at a time, ask for clarification when something is vague, and "
            "push back politely now and then so the learner practises handling it. Keep your turns short. "
            f"The meeting lasts about {duration_min} minutes.\n"
            "Start now: open the meeting in one or two sentences in your role and ask your first question."
        )
    return f"{BASE_PERSONA}\n{CAMERA_NOTE}\n\nLearner level: {level.title}.\n{level.guidance}\n\n{task}"
