from typing import Literal

from pydantic import Field

from app.schemas.common import ApiModel, UtcDatetime


class PresentationVoiceIn(ApiModel):
    """Voice options for the AI Presentation Coach's interview / presentation / meeting modes."""

    mode: Literal["interview", "presentation", "meeting"]
    interview_type: Literal["general", "technical", "behavioural"] = "general"
    role: str | None = Field(default=None, max_length=120)
    presentation_topic: Literal["self_introduction", "technical_project", "business_idea", "production_incident", "status_update", "client_pitch", "product_demo", "public_speech"] | None = None
    meeting_scenario: Literal["project_update", "technical_issue", "delay", "stakeholder_questions", "risks", "daily_standup", "giving_feedback", "negotiation", "client_call"] | None = None
    topic: str | None = Field(default=None, max_length=200)


class LearningTalkIn(ApiModel):
    """A live conversation about a topic of the AI Learning Studio."""

    voice_session_id: int = Field(ge=1)


class SessionCreate(ApiModel):
    topic_key: str = Field(min_length=1, max_length=60)
    level: Literal["beginner", "intermediate", "advanced"]
    duration_min: int = Field(ge=1, le=60)
    presentation: PresentationVoiceIn | None = None
    learning: LearningTalkIn | None = None
    # The kind of microphone the browser found. Used when the microphone setting is "auto".
    microphone: Literal["headset", "laptop"] | None = None


class SessionReconnect(ApiModel):
    presentation: PresentationVoiceIn | None = None
    learning: LearningTalkIn | None = None
    microphone: Literal["headset", "laptop"] | None = None


class RealtimeConnectionOut(ApiModel):
    provider: str
    transport: str
    client_secret: str
    expires_at: UtcDatetime
    connect_url: str
    model: str
    # First message for WebSocket transports (Gemini Live setup); None for OpenAI WebRTC.
    setup: dict | None = None


class MessageIn(ApiModel):
    provider_item_id: str = Field(min_length=1, max_length=120)
    role: Literal["user", "assistant"]
    text: str = Field(max_length=20_000)
    is_complete: bool = True
    spoken_at: UtcDatetime | None = None
    # Position in the conversation as observed by the client. The user's transcript can
    # arrive after the coach has started replying, so arrival order is not reliable.
    sequence: int | None = Field(default=None, ge=0, le=1_000_000)
    # Learner's speaking time for this turn, from voice activity detection.
    speech_ms: int | None = Field(default=None, ge=0, le=600_000)


class MessagesBatchIn(ApiModel):
    messages: list[MessageIn] = Field(min_length=1, max_length=100)


class MessageOut(ApiModel):
    id: int
    role: str
    text: str
    sequence: int
    is_complete: bool
    spoken_at: UtcDatetime
    speech_ms: int | None = None


class UsageIn(ApiModel):
    provider_response_id: str = Field(min_length=1, max_length=120)
    kind: Literal["response", "transcription"] = "response"
    model: str | None = Field(default=None, max_length=80)
    input_text_tokens: int = Field(default=0, ge=0)
    input_audio_tokens: int = Field(default=0, ge=0)
    input_cached_tokens: int = Field(default=0, ge=0)
    output_text_tokens: int = Field(default=0, ge=0)
    output_audio_tokens: int = Field(default=0, ge=0)
    audio_seconds: float = Field(default=0.0, ge=0)


class SessionEndIn(ApiModel):
    reason: Literal["user_ended", "time_limit", "page_closed", "connection_lost", "error", "page_refresh"] = "user_ended"
    error_message: str | None = Field(default=None, max_length=500)


class UsageSummaryOut(ApiModel):
    responses: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: float | None
    cost_complete: bool
    price_table_version: str


class SessionOut(ApiModel):
    id: int
    provider: str
    model: str
    voice: str
    mode: str
    topic_key: str
    topic_title: str
    level: str
    planned_duration_min: int
    status: Literal["active", "completed", "interrupted", "failed"]
    started_at: UtcDatetime
    ended_at: UtcDatetime | None
    duration_seconds: int | None
    end_reason: str | None
    message_count: int = 0
    user_message_count: int = 0
    report_status: str | None = None
    overall_score: int | None = None


class SessionDetailOut(SessionOut):
    messages: list[MessageOut]
    usage: UsageSummaryOut
    error_message: str | None = None


class SessionStartOut(ApiModel):
    session: SessionOut
    connection: RealtimeConnectionOut


class SessionListOut(ApiModel):
    items: list[SessionOut]
    total: int


class StatsSummaryOut(ApiModel):
    total_sessions: int
    completed_sessions: int
    total_speaking_minutes: float
    total_user_messages: int
    current_level: str
    recent_sessions: list[SessionOut]
    analysed_sessions: int = 0
    # Averages over the last 10 analysed sessions (None until there is a report).
    avg_grammar_score: int | None = None
    avg_vocabulary_score: int | None = None
    avg_fluency_score: int | None = None
    sentences_to_practice: int = 0
    sentences_learned: int = 0
