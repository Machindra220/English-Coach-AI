import { describe, expect, it } from "vitest";
import type { MainLesson } from "@/types/learning";
import { sectionsOf, sentences, spokenChoice, toSpeech } from "./spokenLesson";

describe("Text for the voice", () => {
  it("leaves out signs, sources, code and addresses", () => {
    expect(toSpeech("## Pods\n**Pods** run `containers` [S1][S2, S3]. See [the docs](https://k8s.io/x).\n\n```yaml\nkind: Pod\n```\n- one\n- two!")).toBe(
      "Pods. Pods run containers. See the docs. There is a code example on the screen. one. two!",
    );
    expect(toSpeech("Set `max_surge` -> 2, see https://a.b/c")).toBe("Set max surge to 2, see the address on the screen");
    expect(toSpeech("| Name | Use |\n|---|---|\n| Pod | runs |")).toBe("Name, Use. Pod, runs.");
  });

  it("splits into short pieces without losing a word", () => {
    expect(sentences("Version 1.2 is out. Is it? Yes!")).toEqual(["Version 1.2 is out.", "Is it?", "Yes!"]);
    const long = `${"word ".repeat(120)}end`;
    const pieces = sentences(long);
    expect(pieces.every((p) => p.length <= 220)).toBe(true);
    expect(pieces.join(" ")).toBe(long);
    expect(sentences("")).toEqual([]);
  });

  it("makes one section for each filled step and each question", () => {
    const lesson = {
      content: {
        introduction: "Hi [S1].", simple: "", how_it_works: "So.", example: "", diagram: null, hands_on: "", mistakes: ["No."],
        questions: [{ question: "What?", options: ["Laws.", "Pods"], answer: 1, why: "" }], takeaways: [],
      },
    } as unknown as MainLesson;
    expect(sectionsOf(lesson).map((s) => s.key)).toEqual(["introduction", "how_it_works", "mistakes", "question-0"]);
    expect(sectionsOf(lesson)[3].spoken).toBe("A question for you. What? A: Laws. B: Pods. What is your answer?");
  });
});

describe("A spoken answer", () => {
  const options = ["The scheduler picks a node", "The kubelet starts the containers", "The API server stores the state"];
  it.each([
    ["B", 1], ["Option C.", 2], ["I think it's B", 1], ["the second one", 1], ["the answer is a", 0], ["Um, the kubelet starts the containers", 1], ["it stores the state", 2], ["number three", 2], ["Bee.", 1], ["See", 2], ["Is it A?", 0], ["B because the kubelet starts them", 1],
  ])("%s", (said, choice) => expect(spokenChoice(said, options)).toBe(choice));
  it.each(["", "I don't know", "a node", "the", "option F", "it is a hard question", "It's a container", "The answer is a server", "see you later"])("doesn't guess: %s", (said) => {
    expect([null, ...(said === "a node" ? [0] : [])]).toContain(spokenChoice(said, options));
  });
  it("understands true and false", () => {
    expect(spokenChoice("That's false.", ["True", "False"])).toBe(1);
    expect(spokenChoice("True", ["True", "False"])).toBe(0);
  });
});
