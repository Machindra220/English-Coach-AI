/** Turns saved lessons into text that sounds right when it is read aloud. No AI. */
import type { LessonQuestion, MainLesson } from "@/types/learning";

export interface SpokenSection {
  key: string;
  title: string;
  /** Shown on the screen, as Markdown. */
  text: string;
  /** What the voice says. */
  spoken: string;
  question?: LessonQuestion;
}

const CODE_NOTE = " There is a code example on the screen. ";

/** Markdown without its signs, citation numbers, code blocks and addresses. */
export function toSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, CODE_NOTE)
    .replace(/\s*\[S\d+(?:\s*[,;]\s*S\d+)*\]/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "the address on the screen")
    .replace(/^[ \t]*\|?[ \t:|-]+\|[ \t:|-]*$/gm, "") // the line below a table's header
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => `${row.split("|").map((x) => x.trim()).filter(Boolean).join(", ")}.`)
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(.*)$/gm, (_, item: string) => (/[.!?:;]\s*$/.test(item) ? item : `${item}.`))
    .replace(/^#{1,6}\s+(.*)$/gm, "$1.")
    .replace(/^>\s?/gm, "")
    .replace(/[*_~`]/g, (sign, at: number, all: string) => (sign === "_" && /\w/.test(all[at - 1] ?? "") && /\w/.test(all[at + 1] ?? "") ? " " : ""))
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/\s*(?:→|->|=>)\s*/g, " to ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Short pieces, because some browsers stop in the middle of long texts, and so that a pause loses only one sentence. */
export function sentences(text: string, max = 220): string[] {
  const out: string[] = [];
  for (const sentence of text.replace(/([.!?]["')]?)\s+/g, "$1\n").split("\n")) {
    let rest = sentence.trim();
    while (rest.length > max) {
      const cut = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf("; ", max));
      const at = cut > max / 3 ? cut + 1 : Math.max(rest.lastIndexOf(" ", max), 1);
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

export const LETTERS = ["A", "B", "C", "D", "E", "F"];

export function sectionsOf(lesson: MainLesson): SpokenSection[] {
  const c = lesson.content;
  const section = (key: string, title: string, text: string): SpokenSection | null => (text.trim() ? { key, title, text, spoken: `${title}. ${toSpeech(text)}` } : null);
  const list = (items: string[]) => items.map((x) => `- ${x}`).join("\n");
  return [
    section("introduction", "What it is and why it matters", c.introduction),
    section("simple", "In simple words", c.simple),
    section("how_it_works", "How it works", c.how_it_works),
    section("example", "A practical example", c.example),
    section("hands_on", "Try it yourself", c.hands_on),
    section("mistakes", "Common mistakes", list(c.mistakes)),
    ...c.questions.map(
      (q, i): SpokenSection => ({
        key: `question-${i}`,
        title: `Check yourself ${i + 1} of ${c.questions.length}`,
        text: q.question,
        spoken: `A question for you. ${toSpeech(q.question)} ${q.options.map((o, n) => `${LETTERS[n]}: ${toSpeech(o).replace(/[.!?]+$/, "")}.`).join(" ")} What is your answer?`,
        question: q,
      }),
    ),
    section("takeaways", "Remember", list(c.takeaways)),
  ].filter((s) => s !== null);
}

const NUMBERS = ["first|one|1st|1", "second|two|2nd|2", "third|three|3rd|3", "fourth|four|4th|4", "fifth|five|5th|5", "sixth|six|6th|6"];
const HEARD_LETTERS: Record<string, string> = { ay: "a", hey: "a", be: "b", bee: "b", see: "c", sea: "c", dee: "d", ee: "e" };
const FILLERS = /\b(um+|uh+|er+m?|well|so|i think|i guess|it'?s|it is|is|the answer|my answer|answer|option|letter|number|would be|probably|maybe|please|one)\b/g;
const wordsOf = (text: string) => new Set(toSpeech(text).toLowerCase().match(/[a-z0-9]{2,}/g) ?? []);

/** Which option was said: a letter, "the second one", or its words. Null if that isn't clear; nothing is guessed. */
export function spokenChoice(said: string, options: string[]): number | null {
  const text = said.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  // "It's a container" isn't the letter A, so a lone "a" counts only at the end. Letters are often heard as words.
  const named =
    text.match(/\b(?:option|letter) ([a-f])\b/) ??
    text.match(/\b(?:answer|answer is|it's|it is|is it|say|choose|take) (?:([b-f])\b|(a)$)/) ??
    text.match(/^(?:um+ |uh+ |i think |the )*(?:([b-f])\b|(a|ay|hey|be|bee|see|sea|dee|ee)$)/);
  const letter = named?.slice(1).find(Boolean);
  if (letter) {
    const n = "abcdef".indexOf(HEARD_LETTERS[letter] ?? letter);
    return n < options.length ? n : null;
  }
  const exact = options.findIndex((o) => toSpeech(o).toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim() === text);
  if (exact >= 0) return exact;
  const place = NUMBERS.findIndex((n) => new RegExp(`\\b(?:the (?:${n})(?: one| option| answer)?|(?:number|option) (?:${n}))$`).test(text));
  if (place >= 0 && place < options.length) return place;

  const mine = wordsOf(text.replace(FILLERS, " "));
  const all = options.map(wordsOf);
  // Only words that tell the options apart count.
  const scores = all.map((set, i) => {
    const own = [...set].filter((w) => !all.every((other) => other.has(w)));
    const hits = own.filter((w) => mine.has(w)).length;
    return { i, share: own.length ? hits / own.length : 0 };
  });
  scores.sort((a, b) => b.share - a.share);
  return scores[0].share >= 0.5 && scores[0].share > (scores[1]?.share ?? 0) + 0.2 ? scores[0].i : null;
}
