/** AI Presentation Coach practice modes (Phase 2). Camera-only = Phase 1 free practice. */
import type { InterviewType, MeetingScenarioKey, PresentationMode, PresentationScenario, PresentationTopicKey, VoicePresentationMode } from "@/types/api";

export interface ModeInfo {
  key: PresentationMode;
  title: string;
  description: string;
  durations: number[];
  /** Voice modes use the AI coach (microphone + provider). */
  voice: boolean;
}

export const MODES: ModeInfo[] = [
  {
    key: "interview",
    title: "Interview practice",
    description: "The coach interviews you for a role, one question at a time, with a follow-up to each answer.",
    durations: [5, 10, 15],
    voice: true,
  },
  {
    key: "presentation",
    title: "Presentation practice",
    description: "Present a topic without interruptions. Press “Take questions” and the coach asks 2 or 3 audience questions.",
    durations: [2, 5, 10],
    voice: true,
  },
  {
    key: "meeting",
    title: "Business meeting practice",
    description: "The coach plays a manager, stakeholder or client and asks for clarification, sometimes pushing back.",
    durations: [5, 10, 15],
    voice: true,
  },
  {
    key: "camera_only",
    title: "Free practice (camera only)",
    description: "Body-language tips only, as before. No microphone, no AI calls, no cost.",
    durations: [2, 5, 10],
    voice: false,
  },
];

export const MODE_BY_KEY = Object.fromEntries(MODES.map((m) => [m.key, m])) as Record<PresentationMode, ModeInfo>;

export const MODE_LABEL: Record<PresentationMode, string> = {
  interview: "Interview",
  presentation: "Presentation",
  meeting: "Meeting",
  camera_only: "Camera only",
};

/** Extra time for questions after a presentation talk. */
export const QA_MINUTES = 3;

export const PRESENTATION_TOPICS: { key: PresentationTopicKey; title: string; scenario: PresentationScenario; points: string[] }[] = [
  { key: "self_introduction", title: "Introduce yourself", scenario: "self_introduction", points: ["Your name and current role", "Background and key skills", "One achievement", "What you're looking for next"] },
  { key: "technical_project", title: "Explain a technical project", scenario: "technical_explanation", points: ["The problem it solves", "How it works, simply", "Your role", "Results or lessons"] },
  { key: "business_idea", title: "Present a business idea", scenario: "business_idea", points: ["The problem", "Your solution", "Who it helps", "What you need to start"] },
  { key: "production_incident", title: "Explain a production incident", scenario: "incident_explanation", points: ["What happened and impact", "Root cause", "How it was fixed", "How you'll prevent it"] },
  { key: "status_update", title: "Project status update", scenario: "project_update", points: ["What was completed", "What's in progress", "Risks or blockers", "Next steps and dates"] },
  { key: "client_pitch", title: "Pitch to a client", scenario: "client_presentation", points: ["The client's problem", "Your proposal", "Benefits and cost", "Ask for the next step"] },
  { key: "product_demo", title: "Give a product demo", scenario: "product_demo", points: ["Who it's for", "The main task, step by step", "What makes it different", "Invite questions"] },
  { key: "public_speech", title: "Short speech", scenario: "short_speech", points: ["Open with a hook or a story", "One main message", "Pause after key lines", "Close with thanks"] },
];

export const MEETING_SCENARIOS: { key: MeetingScenarioKey; title: string; scenario: PresentationScenario; points: string[] }[] = [
  { key: "project_update", title: "Giving a project update", scenario: "project_update", points: ["Progress since last time", "Next steps and dates", "Answer follow-up questions directly"] },
  { key: "technical_issue", title: "Explaining a technical issue", scenario: "technical_explanation", points: ["Explain it without jargon", "Say what it affects", "Give a clear next step"] },
  { key: "delay", title: "Discussing a delay", scenario: "project_update", points: ["Say it early and clearly", "Explain the reason briefly", "Give a new date and a plan"] },
  { key: "stakeholder_questions", title: "Handling stakeholder questions", scenario: "project_update", points: ["Pause before answering", "Answer the question asked", "Say “I'll find out” when unsure"] },
  { key: "risks", title: "Explaining risks and mitigation", scenario: "project_update", points: ["Name the main risks", "How likely and how serious", "What you'll do about each"] },
  { key: "daily_standup", title: "Daily stand-up", scenario: "standup_update", points: ["Yesterday, today, blockers", "Keep it under a minute", "Ask for help if you're blocked"] },
  { key: "giving_feedback", title: "Giving feedback", scenario: "free", points: ["Describe what happened, not the person", "Explain the effect", "Agree on a next step together"] },
  { key: "negotiation", title: "Negotiating a deadline", scenario: "free", points: ["Explain your estimate calmly", "Offer options and trade-offs", "Confirm what you agreed"] },
  { key: "client_call", title: "Client call", scenario: "client_presentation", points: ["Summarise progress", "Acknowledge concerns", "Say clearly what happens next"] },
];

export const BEHAVIOURAL_POINTS = ["Use STAR: situation, task, action, result", "Say what you did, not just the team", "End with the result and what you learned", "Keep each answer to about 2 minutes"];

export const INTERVIEW_POINTS = ["One question at a time: answer, then pause", "Use examples: situation, action, result", "Keep answers to 1–2 minutes", "Look at the camera when you finish"];

export interface ModeConfig {
  mode: PresentationMode;
  interviewType: InterviewType;
  role: string;
  presentationTopic: PresentationTopicKey;
  meetingScenario: MeetingScenarioKey;
}

/** The Phase 1 scenario stored with the camera summary for a voice mode. */
export function scenarioFor(cfg: ModeConfig): PresentationScenario {
  if (cfg.mode === "interview") return "interview_answer";
  if (cfg.mode === "presentation") return PRESENTATION_TOPICS.find((t) => t.key === cfg.presentationTopic)?.scenario ?? "free";
  if (cfg.mode === "meeting") return MEETING_SCENARIOS.find((t) => t.key === cfg.meetingScenario)?.scenario ?? "project_update";
  return "free";
}

const INTERVIEW_TITLE: Record<InterviewType, string> = { general: "Interview", technical: "Technical interview", behavioural: "Behavioural interview" };

export function titleFor(cfg: ModeConfig): string {
  if (cfg.mode === "interview") return `${INTERVIEW_TITLE[cfg.interviewType]}${cfg.role.trim() ? `: ${cfg.role.trim()}` : ""}`;
  if (cfg.mode === "presentation") return `Presentation: ${PRESENTATION_TOPICS.find((t) => t.key === cfg.presentationTopic)?.title ?? ""}`;
  if (cfg.mode === "meeting") return `Meeting: ${MEETING_SCENARIOS.find((t) => t.key === cfg.meetingScenario)?.title ?? ""}`;
  return "Free practice";
}

export function pointsFor(cfg: ModeConfig): string[] {
  if (cfg.mode === "interview") return cfg.interviewType === "behavioural" ? BEHAVIOURAL_POINTS : INTERVIEW_POINTS;
  if (cfg.mode === "presentation") return PRESENTATION_TOPICS.find((t) => t.key === cfg.presentationTopic)?.points ?? [];
  if (cfg.mode === "meeting") return MEETING_SCENARIOS.find((t) => t.key === cfg.meetingScenario)?.points ?? [];
  return [];
}

export const VOICE_TOPIC: Record<VoicePresentationMode, string> = {
  interview: "pc_interview",
  presentation: "pc_presentation",
  meeting: "pc_meeting",
};

/** Cue sent when the learner presses “Take questions”. */
export const TAKE_QUESTIONS_CUE =
  "The learner has finished presenting. Thank them in one short sentence, then ask your first audience question about what they said. Ask 2 or 3 questions in total, one at a time.";
