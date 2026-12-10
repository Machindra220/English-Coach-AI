import type { PresentationScenario } from "@/types/api";

export interface ScenarioInfo {
  key: PresentationScenario;
  title: string;
  description: string;
  /** Talking points shown during practice. */
  points: string[];
}

export const SCENARIOS: ScenarioInfo[] = [
  {
    key: "self_introduction",
    title: "Self-introduction",
    description: "Introduce yourself as you would in an interview or a new team.",
    points: ["Your name and current role", "Your background and key skills", "One achievement you're proud of", "What you're looking for next"],
  },
  {
    key: "interview_answer",
    title: "Interview answer",
    description: "Answer a common interview question on camera.",
    points: ["Question: Tell me about yourself.", "Keep it to about 2 minutes", "Past, present, future", "Finish with why this role"],
  },
  {
    key: "project_update",
    title: "Project status update",
    description: "Give a short update as you would in a team meeting.",
    points: ["What was completed", "What's in progress", "Risks or blockers", "Next steps and dates"],
  },
  {
    key: "technical_explanation",
    title: "Explain a technical project",
    description: "Explain a system or feature you worked on to a mixed audience.",
    points: ["The problem it solves", "How it works, simply", "Your role", "Results or lessons"],
  },
  {
    key: "business_idea",
    title: "Present a business idea",
    description: "Pitch an idea clearly and confidently.",
    points: ["The problem", "Your solution", "Who it helps", "What you need to start"],
  },
  {
    key: "incident_explanation",
    title: "Explain a production incident",
    description: "Walk stakeholders through what happened and what's next.",
    points: ["What happened and impact", "Root cause", "How it was fixed", "How you'll prevent it"],
  },
  {
    key: "client_presentation",
    title: "Client presentation",
    description: "Present a proposal or results to a client.",
    points: ["The client's problem in one sentence", "Your proposal", "Benefits and cost", "Ask for the next step"],
  },
  {
    key: "product_demo",
    title: "Product demo",
    description: "Walk an audience through a product or feature.",
    points: ["Who it's for", "Show the main task, step by step", "One thing that makes it different", "Invite questions"],
  },
  {
    key: "short_speech",
    title: "Short speech",
    description: "Give a short talk to a general audience, such as a toast or a team welcome.",
    points: ["Open with a hook or a story", "One main message", "Pause after key lines", "Close with thanks"],
  },
  {
    key: "standup_update",
    title: "Stand-up update",
    description: "Give a 1-minute daily stand-up update.",
    points: ["Yesterday", "Today", "Blockers", "Keep it under a minute"],
  },
  {
    key: "free",
    title: "Free practice",
    description: "Choose your own topic and speak freely.",
    points: ["Speak at your own pace", "Pause between points", "Keep your head up and hands relaxed"],
  },
];

export const SCENARIO_BY_KEY = Object.fromEntries(SCENARIOS.map((s) => [s.key, s])) as Record<PresentationScenario, ScenarioInfo>;

export const DURATIONS_MIN = [2, 5, 10] as const;
