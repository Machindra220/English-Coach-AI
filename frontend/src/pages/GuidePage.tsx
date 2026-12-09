import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  History,
  KeyRound,
  LifeBuoy,
  type LucideIcon,
  Mic,
  NotebookPen,
  PenLine,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";

interface Section {
  id: string;
  title: string;
  icon: LucideIcon;
  link?: { to: string; label: string };
  body: ReactNode;
}

const Steps = ({ children }: { children: ReactNode }) => <ol className="flex list-decimal flex-col gap-1.5 pl-5">{children}</ol>;
const Tips = ({ children }: { children: ReactNode }) => <ul className="flex list-disc flex-col gap-1.5 pl-5">{children}</ul>;
const Tip = ({ children }: { children: ReactNode }) => (
  <p className="rounded-md border border-primary/20 bg-primary-soft px-3 py-2 text-sm">
    <span className="font-medium">Tip: </span>
    {children}
  </p>
);

const SECTIONS: Section[] = [
  {
    id: "start",
    title: "1. Get started in 3 minutes",
    icon: KeyRound,
    link: { to: "/settings", label: "Open Settings" },
    body: (
      <>
        <p>English Coach AI uses your own AI account (“bring your own key”). You pay the provider directly, usually a few cents per session.</p>
        <Steps>
          <li>
            Open <b>Settings</b> and choose an <b>AI provider</b>: OpenAI or Google Gemini.
          </li>
          <li>
            Create an API key: OpenAI at platform.openai.com/api-keys, or Gemini at aistudio.google.com/app/apikey.
          </li>
          <li>
            Paste the key and press <b>Verify &amp; save</b>. The key is tested first and only saved if it works. It is stored encrypted on
            this computer and never kept in your browser.
          </li>
          <li>
            Set <b>Your English level</b> and the <b>Microphone</b> you use (laptop mic or headset).
          </li>
        </Steps>
        <Tip>You can save keys for both providers and switch between them at any time. Past sessions keep working either way.</Tip>
      </>
    ),
  },
  {
    id: "provider",
    title: "2. Choose the right AI provider",
    icon: Sparkles,
    link: { to: "/settings", label: "Compare providers" },
    body: (
      <>
        <Tips>
          <li>
            <b>OpenAI</b>: very natural voices and a separate transcription model with noise reduction, which helps with accents and
            noisy rooms. It costs more per minute.
          </li>
          <li>
            <b>Google Gemini</b>: a lower audio price and a free tier for trying things out. Your speech is transcribed by the voice model
            itself.
          </li>
        </Tips>
        <p>
          The <b>Compare providers</b> table in Settings shows prices, features and your own numbers for each provider: sessions, speaking
          time, average score and estimated cost. Try a few sessions with each and keep the one that understands you best.
        </p>
      </>
    ),
  },
  {
    id: "voice",
    title: "3. Have a voice conversation",
    icon: Mic,
    link: { to: "/practice", label: "Start voice practice" },
    body: (
      <>
        <Steps>
          <li>
            Go to <b>Voice Practice</b>, pick a topic (for example Office Communication or Job Interview), your level and a session
            length.
          </li>
          <li>Press start and allow the microphone. The coach greets you and asks the first question.</li>
          <li>Speak naturally. The live transcript shows what the coach heard. Use Pause if you need a moment, and End when you're done.</li>
        </Steps>
        <Tips>
          <li>Answer in full sentences, not single words. Longer answers give the coach more to correct.</li>
          <li>Use earphones if you can, so the coach doesn't hear itself.</li>
          <li>If words are often cut off, try a different Microphone setting in Settings.</li>
          <li>10 to 15 minutes a day works better than one long session a week.</li>
        </Tips>
      </>
    ),
  },
  {
    id: "report",
    title: "4. Read your feedback report",
    icon: History,
    link: { to: "/history", label: "Open Practice History" },
    body: (
      <>
        <p>
          When a session ends, the coach analyses the transcript and writes a report (it takes about a minute). Open it from{" "}
          <b>Practice History</b>.
        </p>
        <Tips>
          <li>Scores for grammar, vocabulary and fluency, plus an estimated CEFR level.</li>
          <li>Each mistake with your original sentence, a corrected version, a more natural version and a professional version.</li>
          <li>Better words to use, recurring mistakes, and exercises for next time.</li>
        </Tips>
        <Tip>Listen to the corrected sentence and say it out loud right away. Repeating the fix is how it sticks.</Tip>
      </>
    ),
  },
  {
    id: "mistakes",
    title: "5. Practise your mistakes",
    icon: NotebookPen,
    link: { to: "/mistakes", label: "Open Mistake Notebook" },
    body: (
      <>
        <p>
          Every mistake from your reports goes into the <b>Mistake Notebook</b>. Filter by type (verb forms, prepositions, articles…) or
          search for a word.
        </p>
        <Steps>
          <li>Press Listen to hear the correct sentence.</li>
          <li>Press Record and say it. You see exactly which words matched and which need work.</li>
          <li>When you can say it right, mark it as learned. It moves to the Learned tab.</li>
        </Steps>
        <Tip>Practise the mistake types marked “Getting worse” or “Steady” in Progress Analytics first.</Tip>
      </>
    ),
  },
  {
    id: "vocabulary",
    title: "6. Build your vocabulary",
    icon: BookOpen,
    link: { to: "/vocabulary", label: "Open Vocabulary" },
    body: (
      <p>
        <b>Vocabulary</b> collects the better words and phrases your coach suggested. Listen to each example sentence, use the word on
        purpose in your next conversation, then mark it learned. Your “words learned” count on the Dashboard comes from here.
      </p>
    ),
  },
  {
    id: "writing",
    title: "7. Improve your writing",
    icon: PenLine,
    link: { to: "/writing", label: "Open Writing Practice" },
    body: (
      <>
        <Steps>
          <li>
            Open <b>Writing Practice</b> and choose what you're writing: a sentence, paragraph, email or chat message.
          </li>
          <li>Optionally say who it's for (for example “my manager”), so the tone is right.</li>
          <li>Paste your text and press Check my writing.</li>
          <li>
            Compare your text side by side with the <b>Corrected</b>, <b>Natural</b> and <b>Professional</b> versions, and read why each
            change was made.
          </li>
          <li>Do the three rewriting exercises. They use the same mistakes in new sentences.</li>
        </Steps>
        <Tip>Check real emails and messages before you send them. “Repeated writing mistakes” shows what to watch for.</Tip>
      </>
    ),
  },
  {
    id: "progress",
    title: "8. Track your progress",
    icon: BarChart3,
    link: { to: "/analytics", label: "Open Progress Analytics" },
    body: (
      <Tips>
        <li>
          The <b>Dashboard</b> shows your streak, words learned, this week's practice and your next recommended steps.
        </li>
        <li>
          <b>Progress Analytics</b> shows weekly speaking time, score trends for grammar, vocabulary and fluency, your most frequent
          mistakes (and whether each is improving), and practice recommendations.
        </li>
        <li>All numbers come from your own sessions. Nothing is estimated or made up.</li>
      </Tips>
    ),
  },
  {
    id: "routine",
    title: "A simple daily routine (20 minutes)",
    icon: CalendarCheck,
    body: (
      <Steps>
        <li>2 min: open the Dashboard and read your top recommendation.</li>
        <li>10 min: one voice session on a topic you need for work.</li>
        <li>5 min: read the report, then practise 3 sentences in the Mistake Notebook.</li>
        <li>3 min: check one real email or message in Writing Practice.</li>
      </Steps>
    ),
  },
  {
    id: "privacy",
    title: "Privacy and costs",
    icon: ShieldCheck,
    body: (
      <Tips>
        <li>Your API keys are encrypted on this computer's backend and are never sent to the browser.</li>
        <li>Audio is not recorded or stored. Only the text transcript of each session is saved, on this computer.</li>
        <li>Your speech and text are sent to the provider you chose, to run the conversation and write feedback.</li>
        <li>Cost figures are estimates from token counts. Your provider's billing page shows the real charges.</li>
      </Tips>
    ),
  },
  {
    id: "help",
    title: "Troubleshooting",
    icon: LifeBuoy,
    body: (
      <Tips>
        <li>
          <b>“Key rejected”</b>: create a new key, and check that billing (OpenAI) or the Generative Language API (Gemini) is enabled.
        </li>
        <li>
          <b>The coach doesn't hear me</b>: allow the microphone in the browser's site settings, and check the right mic is selected in
          your system settings.
        </li>
        <li>
          <b>Transcripts miss words</b>: use a headset, set Microphone to “Headset or earbuds”, or try the other provider.
        </li>
        <li>
          <b>A report failed</b>: open the session in Practice History and press Try again.
        </li>
        <li>
          <b>Quota or rate limit</b>: wait a minute, or check your plan and usage on the provider's website.
        </li>
      </Tips>
    ),
  },
];

/** How to use the app: a step-by-step guide, linked from the main menu below Settings. */
export function GuidePage() {
  return (
    <PageContainer>
      <PageHeader
        title="How to use English Coach AI"
        description="A short guide to getting set up and making steady progress. Follow the steps in order the first time."
      />
      <nav aria-label="Guide contents" className="mb-6">
        <ul className="flex flex-wrap gap-2">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="inline-flex rounded-full border border-border bg-surface px-3 py-1 text-sm hover:bg-muted">
                {s.title.replace(/^\d+\.\s*/, "")}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex flex-col gap-4">
        {SECTIONS.map((s) => (
          <Card key={s.id} id={s.id} className="scroll-mt-6">
            <CardContent className="flex flex-col gap-3 pt-5 text-[15px] leading-relaxed">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <s.icon className="size-5 text-primary" aria-hidden />
                  {s.title}
                </h2>
                {s.link && (
                  <Link to={s.link.to} className="text-sm font-medium text-primary hover:underline">
                    {s.link.label} →
                  </Link>
                )}
              </div>
              {s.body}
            </CardContent>
          </Card>
        ))}
      </div>
    </PageContainer>
  );
}
