import type { SearchMode } from "@/types/learning";

/** What is sent to the AI provider, in plain words. Shown wherever consent is asked. */
export function ConsentNotice({ provider, providerName, mode, goal }: { provider: string; providerName: string; mode: SearchMode; goal?: boolean }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
      {goal && <li>Your goal, the topics of the roadmap, your questions and a short memory of the conversation. There is no document to send.</li>}
      {!goal && mode === "hybrid" && <li>To make your material searchable by meaning, its text is sent once to {providerName}.</li>}
      {!goal && <li>Each question sends your question, up to 6 short matching passages and a short memory of the conversation.</li>}
      {!goal && <li>A lesson, a quiz or a hands-on task sends the text of the topic you open, a few pages at a time. An AI learning plan sends the headings and the first words below them.</li>}
      <li>Quiz answers in your own words, and work you hand in for review, are sent to be checked. Your notes stay on this computer.</li>
      <li>Explaining a topic by voice sends your recording and its text. You are asked before the first recording.</li>
      <li>Finding web resources sends the name and goal of the topic to a web search, not your text. Nothing is searched unless you ask.</li>
      {!goal && <li>Files stay on this computer. Text that looks like a password or key is hidden first, but check for confidential content yourself.</li>}
      {provider === "gemini" ? (
        <li>
          With a <b>free-tier</b> Gemini key, Google may use what you send to improve its products and people may review it. Don't use it for private
          material.
        </li>
      ) : (
        <li>OpenAI doesn't train on API data by default and may keep it for up to 30 days to check for abuse.</li>
      )}
    </ul>
  );
}

export function SearchModeChoice({ value, onChange, disabled }: { value: SearchMode; onChange: (m: SearchMode) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={value === "keyword"}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked ? "keyword" : "hybrid")}
      />
      <span>
        <span className="font-medium">Keyword search only</span>
        <span className="block text-muted-foreground">
          Doesn't send the full text for indexing. Questions work best when they use the same words as the material.
        </span>
      </span>
    </label>
  );
}
