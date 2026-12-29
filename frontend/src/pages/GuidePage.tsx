import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  Camera,
  ClipboardList,
  GraduationCap,
  History,
  KeyRound,
  LifeBuoy,
  type LucideIcon,
  Mic,
  NotebookPen,
  PenLine,
  Presentation,
  ShieldCheck,
  Sparkles,
  SunMoon,
  TrendingUp,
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
        <p className="text-sm text-muted-foreground">
          Starting the app: run the backend (<code>uvicorn app.main:app --port 8000</code> in <code>backend</code>) and the frontend (
          <code>npm run dev</code> in <code>frontend</code>), then open http://localhost:5173. The first time, also run <code>npm install</code>{" "}
          and <code>npm run vision:setup</code> in <code>frontend</code>; the README has the full steps.
        </p>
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
            Set <b>Your English level</b>. <b>Microphone</b> can stay on Automatic: noise reduction then matches the microphone you use.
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
        <li>
          Body-language progress is in <b>AI Presentation Coach → Progress</b> (see section 12). Progress Analytics links to it.
        </li>
        <li>All numbers come from your own sessions. Nothing is estimated or made up.</li>
      </Tips>
    ),
  },
  {
    id: "camera-setup",
    title: "9. Set up the AI Presentation Coach",
    icon: Camera,
    link: { to: "/presentation", label: "Open AI Presentation Coach" },
    body: (
      <>
        <p>
          The <b>AI Presentation Coach</b> watches your posture, head position, camera framing and hands while you speak, and gives calm
          tips. The camera is analysed in your browser, on this computer.
        </p>
        <Steps>
          <li>
            <b>Once per computer</b> (after downloading the app): in the <code>frontend</code> folder run <code>npm install</code>, then{" "}
            <code>npm run vision:setup</code>. This installs the camera library and the body-language models (about 17 MB). If you skip it, the
            page shows this command instead of starting.
          </li>
          <li>
            Open the app at <b>http://localhost:5173</b>. Browsers only allow the camera and microphone on <code>localhost</code> or HTTPS.
          </li>
          <li>
            Use Chrome or Edge, close other apps that use the camera (Teams, Zoom), and allow the camera when the browser asks. Voice modes
            also ask for the microphone.
          </li>
          <li>
            Place the camera at eye level, face a window or lamp (not with a bright window behind you), and sit about an arm's length away so
            your head and shoulders fit in the picture. Sit a little further back if you want hand feedback.
          </li>
          <li>
            Open <b>Before you start</b> on the Practice tab for a 30-second checklist, and read the <b>Body language guide</b> tab: each card
            shows the good posture, what to avoid, and why it matters.
          </li>
        </Steps>
        <Tip>
          After <code>git pull</code> run <code>npm install</code> again in <code>frontend</code> (and <code>pip install -r requirements.txt</code>{" "}
          in <code>backend</code>). You only need <code>npm run vision:setup</code> again on a fresh copy of the app.
        </Tip>
      </>
    ),
  },
  {
    id: "presentation",
    title: "10. Practise on camera",
    icon: Presentation,
    link: { to: "/presentation", label: "Start a practice" },
    body: (
      <>
        <p>Pick a mode on the Practice tab:</p>
        <Tips>
          <li>
            <b>Interview practice</b> (5, 10 or 15 min): the coach interviews you for the role you type, one question at a time with a
            follow-up. Choose <b>General</b>, <b>Technical</b> or <b>Behavioural (STAR)</b>, where follow-ups ask for the missing part of your
            answer: situation, task, action or result.
          </li>
          <li>
            <b>Presentation practice</b> (2, 5 or 10 min talk + 3 min questions): 8 topics, such as introducing yourself, a technical project,
            a client pitch, a product demo or a short speech. The coach listens silently until you press <b>Take questions</b>, then asks 2 or
            3 audience questions.
          </li>
          <li>
            <b>Business meeting practice</b> (5, 10 or 15 min): the coach plays a manager, stakeholder, teammate or client in 9 scenarios,
            including a project update, a delay, a daily stand-up, giving feedback, negotiating a deadline and a client call.
          </li>
          <li>
            <b>Free practice (camera only)</b> (2, 5 or 10 min): body-language tips only. No microphone, no AI, no cost. Pick a scenario
            for talking points, such as a stand-up update or a product demo.
          </li>
        </Tips>
        <p>The first three modes use your AI provider and API key, like Voice Practice. Without a key, only Free practice starts.</p>
        <Steps>
          <li>Choose the topic, length, sitting or standing, and a male or female coach. The coach shows the recommended posture.</li>
          <li>
            Press <b>Start camera</b>. Sit or stand upright for 5 seconds while the app learns your neutral position, so your camera height
            doesn't count against you. In voice modes the AI coach then greets you.
          </li>
          <li>
            Speak through the talking points or answer the coach. A tip appears only when the camera really sees something, at most every 12
            seconds, and waits while the coach is talking. Press <b>Why?</b> on a tip to see why it matters, or mute tips.
          </li>
          <li>
            Use <b>Pause</b> if you're interrupted. <b>End practice</b> stops the camera and microphone. A red <b>Camera on</b> (and{" "}
            <b>Mic on</b>) indicator shows whenever they are live.
          </li>
        </Steps>
        <Tip>
          A laptop camera usually sees your head and shoulders only, so hand and sitting/standing feedback may say “not visible”. That is
          normal. Head direction is not the same as eye contact: look at the camera lens, not at your own picture.
        </Tip>
      </>
    ),
  },
  {
    id: "presentation-report",
    title: "11. Read your presentation report",
    icon: ClipboardList,
    body: (
      <>
        <Tips>
          <li>
            <b>Free practice</b> shows a body-language summary: what went well, up to three things to work on (each with the measured number),
            every measurement, exercises, and a data-quality note (good, limited or not enough data).
          </li>
          <li>
            <b>Voice modes</b> give three tabs. <b>Improvement plan</b>: an AI summary, strengths, improvements, exercises and a suggested next
            session (<b>Set it up</b> fills it in for you). <b>Body language</b>: the camera summary. <b>Communication</b>: the usual grammar,
            vocabulary and fluency feedback. The plan appears a minute or two after the communication report.
          </li>
          <li>
            Every point in the plan is based on a real measurement, the report, or your exact words. Anything that can't be checked is removed.
            If the plan fails, press <b>Try again</b>.
          </li>
          <li>
            All sessions are kept under <b>Past sessions</b>, where you can reopen or delete them. Voice-mode conversations also appear in
            Practice History.
          </li>
        </Tips>
      </>
    ),
  },
  {
    id: "presentation-progress",
    title: "12. Track your body-language progress",
    icon: TrendingUp,
    link: { to: "/presentation?tab=progress", label: "See body-language progress" },
    body: (
      <>
        <p>
          The <b>Progress</b> tab in AI Presentation Coach shows your sessions, practice time, this month compared with last month, and the
          areas that come up most often.
        </p>
        <Tips>
          <li>
            The chart shows, per session, how often you faced the camera, kept your shoulders level, and looked down (lower is better). Press{" "}
            <b>Show as table</b> for the exact numbers.
          </li>
          <li>Filter by mode and by 30 days, 90 days or all time.</li>
          <li>
            Sessions marked “not enough data” are counted but not drawn, and a measurement the camera couldn't take shows as a gap, not a zero.
            The chart appears after 3 usable sessions.
          </li>
        </Tips>
      </>
    ),
  },
  {
    id: "theme",
    title: "13. Light and dark theme",
    icon: SunMoon,
    link: { to: "/settings", label: "Appearance settings" },
    body: (
      <Tips>
        <li>
          Press the sun or moon button at the bottom of the menu (top right on a phone) to switch the whole app between light and dark.
        </li>
        <li>
          In <b>Settings → Appearance</b> you can also pick <b>System</b>, which follows your computer's light or dark setting.
        </li>
        <li>The app follows your system theme until you choose one, and then remembers your choice on this browser.</li>
      </Tips>
    ),
  },
  {
    id: "account",
    title: "14. Your account and signing in",
    icon: KeyRound,
    body: (
      <Tips>
        <li>
          Everyone signs in with their own email and password. Your practice history, reports, notebooks, settings and API keys are
          private to your account.
        </li>
        <li>
          Tick <b>Remember me</b> on your own device to stay signed in for 30 days. Without it you are signed out after 12 hours or when
          you close the browser.
        </li>
        <li>
          Click your name at the bottom of the menu to open <b>Account settings</b> or <b>Log out</b>. Always log out on a shared
          computer.
        </li>
        <li>
          On the <b>Account</b> page you can change your name and your password. Changing your password signs you out on every other
          device, which is also the quick fix if you think someone else knows it.
        </li>
        <li>
          To invite someone, the person running the app types <code>python -m scripts.invite</code> in the <code>backend</code> folder
          and sends them the code. They enter it on the <b>Create account</b> page.
        </li>
        <li>
          Forgot your password? The person running the app can set a new one with <code>python -m scripts.reset_password --email
          you@example.com</code>.
        </li>
      </Tips>
    ),
  },
  {
    id: "learning",
    title: "15. Learn from your own documents and code",
    icon: GraduationCap,
    link: { to: "/learning", label: "Open AI Learning Studio" },
    body: (
      <>
        <Steps>
          <li>
            In <b>AI Learning Studio</b> press <b>New collection</b>. Drop PDF, Word, PowerPoint, Markdown or text files, or paste the link of a
            public GitHub repository, press <b>Check</b> and choose the files.
          </li>
          <li>
            Read what is sent to your AI provider and tick the box if you agree. Tick <b>Keyword search only</b> if the full text should not be
            sent for indexing.
          </li>
          <li>
            Open the collection, choose your level and press <b>Make a plan with AI</b>, or <b>Use the outline</b> for a free plan in the order of
            the material. For a single chapter, open it in the outline and press <b>Teach me this</b>.
          </li>
          <li>
            Open a topic and press <b>Start the lesson</b>. It is taught step by step: press <b>Continue</b> when you are ready, answer the check
            questions, then <b>Mark as completed</b>.
          </li>
          <li>
            Not clear yet? Use <b>Explain again</b>, <b>Simplify</b>, <b>More examples</b>, <b>Draw it</b> or <b>Deep dive</b>, or ask in{" "}
            <b>Ask AI</b>. You can also paste code or an error message there.
          </li>
          <li>
            Open the <b>Practice</b> tab of the topic for a quiz and flashcards, and <b>Hands-on</b> for a practical task with hints and a review of
            your work.
          </li>
          <li>
            Open <b>Voice Learning</b>. With <b>Teach me</b> your browser reads the lesson to you, section by section, and asks questions that you can
            answer by voice. With <b>Let me explain</b> you explain the topic in your own words, correct the text and press <b>Check my explanation</b>.
          </li>
          <li>
            Look at <b>Journal</b>: finished topics, quizzes, tasks and revisions are added for you, without AI. Write your own with <b>New entry</b>, or
            press <b>Help me reflect</b> and answer a few questions about today. <b>Overview</b> shows your study time, streak and what comes next.
          </li>
          <li>
            <b>Analytics</b> shows how well you know each topic, what changed, where your gaps are and one step for each. It is counted from your
            results without AI. <b>Goals</b> is optional: set a daily or weekly target, or topics to finish by a date.
          </li>
          <li>
            When the dashboard says something is due, press <b>Revise</b>. A few minutes on several days work better than one long session.
          </li>
        </Steps>
        <Tips>
          <li>
            No book or repository? Choose <b>A goal</b> in <b>New collection</b>, for example "learn Kubernetes". These lessons come from the AI's
            general knowledge and have no sources.
          </li>
          <li>
            Quizzes, flashcards, the recap and revision use saved questions and are free. Only answers in your own words are checked by AI.
          </li>
          <li>
            <b>Save to notes</b> keeps an answer or explanation. <b>Notes</b> at the top right shows all notes of the collection.
          </li>
          <li>
            Lessons and explanations are written once and saved, so opening them again is free. The small numbers open the passage a statement came
            from; text without a number is the tutor's own explanation.
          </li>
          <li>
            Your step in every lesson is saved. <b>Continue</b> on the dashboard brings you back to it.
          </li>
          <li>
            <b>Edit</b> in the plan overview lets you rename, move and remove topics or change your level. A new plan keeps your progress.
          </li>
          <li>
            <b>Find resources</b> under a lesson searches the web once, only when you press it. It needs OpenAI and costs about 1 to 4 cents.
          </li>
          <li>
            Tick <b>Only the open topic</b> to keep an answer to what you are studying. <b>Deep dive</b> uses a stronger model and costs more.
          </li>
          <li>
            Under <b>Material and privacy</b> you can add files, get the latest version of a repository, withdraw your consent or delete everything.
          </li>
        </Tips>
      </>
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
        <li>Twice a week, instead of the voice session: a 5-minute interview or presentation in AI Presentation Coach.</li>
      </Steps>
    ),
  },
  {
    id: "privacy",
    title: "Privacy and costs",
    icon: ShieldCheck,
    body: (
      <Tips>
        <li>Your API keys are encrypted on this computer's backend, belong to your account only, and are never sent to the browser.</li>
        <li>Audio is not recorded or stored. Only the text transcript of each session is saved, on this computer.</li>
        <li>Your speech and text are sent to the provider you chose, to run the conversation and write feedback.</li>
        <li>
          The Presentation Coach analyses your camera in the browser. No video or images are recorded, stored or sent to any AI provider; only
          summary numbers (such as “facing the camera 84% of the time”) are saved on this computer. The camera starts only when you press
          Start camera and stops when you end, leave the page or close the tab.
        </li>
        <li>
          In the Presentation Coach's voice modes, your voice goes to your AI provider as in Voice Practice. The AI never sees the camera; the
          improvement plan is written from the stored numbers, the report and your transcript.
        </li>
        <li>
          AI Learning Studio keeps your files on this computer. After you agree, passages of them go to your AI provider: once to build the search
          index, and a few with each question.
        </li>
        <li>
          In Voice Learning, your recording goes to your AI provider to be written down and is then dropped. The text stays on this computer; you can
          delete it below each result. Take the permission back in <b>Settings</b>.
        </li>
        <li>
          Your learning journal stays on this computer. Only <b>Write my entry</b> in Help me reflect sends something to your AI provider: your answers
          and the short list of today's results.
        </li>
        <li>
          Opening <b>Analytics</b> and <b>Goals</b> sends nothing. Only <b>Write a summary</b> does, and it sends topic names and counted results, never
          your answers or material.
        </li>
        <li><b>Settings, Your AI usage</b> shows which part of the app used how many tokens in the last 30 days.</li>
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
          <b>Presentation Coach says model files are missing</b>: run <code>npm run vision:setup</code> in the frontend folder once, then
          restart the app.
        </li>
        <li>
          <b>Presentation Coach page fails to load after an update</b>: run <code>npm install</code> in the frontend folder and restart{" "}
          <code>npm run dev</code>.
        </li>
        <li>
          <b>Tips seem wrong or too frequent</b>: check the light and that your head and shoulders are in the picture, and stay still during
          the 5-second calibration. Tips stop for anything the camera can't see clearly.
        </li>
        <li>
          <b>Camera blocked or busy</b>: allow the camera in the browser's site settings and close other apps that use it (Teams, Zoom).
        </li>
        <li>
          <b>The coach doesn't hear me</b>: allow the microphone in the browser's site settings, and check the right mic is selected in
          your system settings.
        </li>
        <li>
          <b>Transcripts miss words</b>: use a headset, choose your microphone yourself in Settings if Automatic doesn’t fit, or try the other provider.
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
