import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuidePage } from "./GuidePage";
import { renderWithProviders } from "@/test/render";

describe("GuidePage", () => {
  it("walks through setup and every module, with links to each", () => {
    renderWithProviders(<GuidePage />);
    expect(screen.getByRole("heading", { name: "How to use English Coach AI" })).toBeInTheDocument();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toMatch(/Get started/);
    expect(headings.join(" ")).toMatch(/Writing.*Progress|writing.*progress/i);
    for (const [name, href] of [
      ["Open Settings", "/settings"],
      ["Start voice practice", "/practice"],
      ["Open Mistake Notebook", "/mistakes"],
      ["Open Vocabulary", "/vocabulary"],
      ["Open Writing Practice", "/writing"],
      ["Open Progress Analytics", "/analytics"],
      ["Open AI Presentation Coach", "/presentation"],
      ["Open AI Learning Studio", "/learning"],
      ["See body-language progress", "/presentation?tab=progress"],
    ]) {
      expect(screen.getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", href);
    }
    // Table of contents jumps to sections on the page.
    const toc = screen.getByRole("navigation", { name: "Guide contents" });
    const first = toc.querySelector("a")!;
    expect(document.querySelector(first.getAttribute("href")!)).not.toBeNull();
    expect(screen.getByText(/Audio is not recorded or stored/)).toBeInTheDocument();
  });

  it("covers the Presentation Coach setup, modes, report, progress and the theme", () => {
    renderWithProviders(<GuidePage />);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
    for (const h of [/Set up the AI Presentation Coach/, /Practise on camera/, /presentation report/, /body-language progress/, /Light and dark theme/]) {
      expect(headings.some((t) => h.test(t))).toBe(true);
    }
    expect(screen.getAllByText("npm run vision:setup").length).toBeGreaterThan(0);
    expect(screen.getByText(/Behavioural \(STAR\)/)).toBeInTheDocument();
    expect(screen.getByText(/The AI never sees the camera/)).toBeInTheDocument();
  });
});
