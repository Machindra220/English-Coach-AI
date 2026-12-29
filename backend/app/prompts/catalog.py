"""Conversation topics, difficulty levels and durations offered for practice."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Topic:
    key: str
    title: str
    description: str
    scenario: str
    opening_hint: str
    # Hidden topics belong to another module (AI Presentation Coach) and aren't offered in Voice Practice.
    hidden: bool = False


@dataclass(frozen=True)
class Level:
    key: str
    title: str
    description: str
    guidance: str
    speech_speed: float


TOPICS: list[Topic] = [
    Topic("daily", "Daily English Conversation", "Everyday small talk about your day, plans and interests.",
          "A friendly everyday chat, like two colleagues or friends catching up.",
          "Ask how the learner's day is going."),
    Topic("office", "Office Communication", "Talking with teammates, updates, asking for help, status reports.",
          "Workplace conversation between colleagues: daily tasks, status updates, asking for and offering help, handling delays.",
          "Ask what they are working on today."),
    Topic("meetings", "Professional Meetings", "Stand-ups, sharing updates, agreeing and disagreeing politely.",
          "A team meeting. You play a colleague or manager; the learner gives updates, asks questions, agrees or disagrees politely.",
          "Open a short team meeting and ask the learner for their update."),
    Topic("client", "Client Communication", "Calls with clients: requirements, timelines, handling concerns.",
          "A call with a client. You play the client; the learner explains progress, clarifies requirements and handles concerns professionally.",
          "Introduce yourself as the client and ask for a quick project update."),
    Topic("interview", "Interview Preparation", "Practice answering common job interview questions.",
          "A job interview. You are a friendly interviewer for a role the learner chooses.",
          "Ask what role they want to practice for, then begin with 'Tell me about yourself.'"),
    Topic("business", "Business English", "Negotiations, proposals, emails read aloud, business vocabulary.",
          "Business scenarios: proposals, negotiations, pricing, deadlines and decisions.",
          "Ask what kind of business situation they deal with most."),
    Topic("general", "General Knowledge Discussions", "Discuss news, technology, culture and ideas.",
          "An open discussion on a general topic such as technology, travel, health, culture or current trends.",
          "Offer two or three interesting topics and let them choose."),
    Topic("self_intro", "Self Introduction", "Introduce yourself clearly and confidently.",
          "Helping the learner introduce themselves in different settings: new team, networking event, interview.",
          "Ask them to introduce themselves as if meeting a new team."),
    Topic("presentation", "Presentation Skills", "Explain ideas, structure a short talk, answer questions.",
          "The learner practices presenting a project or idea; you act as the audience and ask questions afterwards.",
          "Ask what they would like to present, then invite them to start."),
    Topic("free", "Free Conversation", "Talk about anything you like.",
          "A free, open conversation on any subject the learner chooses.",
          "Ask what they would like to talk about today."),
    # AI Presentation Coach (camera + voice). Instructions come from prompts/presentation_coach.py.
    Topic("pc_interview", "Presentation Coach: Interview", "Camera interview practice.",
          "A job interview practised on camera.", "Begin the interview.", hidden=True),
    Topic("pc_presentation", "Presentation Coach: Presentation", "Camera presentation practice.",
          "The learner gives a short presentation on camera; you are the audience.", "Invite them to start.", hidden=True),
    Topic("pc_meeting", "Presentation Coach: Business meeting", "Camera meeting practice.",
          "A workplace meeting practised on camera.", "Open the meeting.", hidden=True),
    # AI Learning Studio. Instructions come from prompts/learning_talk.py.
    Topic("learn_topic", "Learning Studio: Live tutor", "A conversation about a topic you are studying.",
          "A tutor talks with the learner about a topic from their own material.", "Ask what is still unclear.", hidden=True),
]

LEVELS: list[Level] = [
    Level("beginner", "Beginner", "Simple words, short questions, slow and clear speech.",
          "Use simple, common vocabulary and short sentences. Ask one short question at a time. "
          "Speak slowly and clearly. Use basic grammar. If the learner struggles, rephrase more simply "
          "or offer two choices to answer from.", 0.9),
    Level("intermediate", "Intermediate", "Longer conversations, natural vocabulary, workplace situations.",
          "Use natural everyday and workplace vocabulary. Ask open questions that need longer answers. "
          "Gently model better sentence structure in your replies.", 1.0),
    Level("advanced", "Advanced", "Complex discussions, professional vocabulary, negotiation and presentation.",
          "Hold complex, nuanced discussions with professional vocabulary and idioms where natural. "
          "Challenge the learner with follow-ups, counterpoints and realistic scenarios such as negotiations.", 1.05),
]

DURATIONS_MIN: list[int] = [5, 10, 15, 20, 30]

TOPICS_BY_KEY = {t.key: t for t in TOPICS}
VOICE_TOPICS: list[Topic] = [t for t in TOPICS if not t.hidden]
LEARNING_TOPIC = "learn_topic"
PRESENTATION_TOPIC_BY_MODE = {"interview": "pc_interview", "presentation": "pc_presentation", "meeting": "pc_meeting"}
LEVELS_BY_KEY = {lv.key: lv for lv in LEVELS}
