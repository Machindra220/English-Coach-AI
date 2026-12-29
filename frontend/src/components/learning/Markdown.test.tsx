import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { formatSmallUsd, linkSources } from "./format";
import { Markdown } from "./Markdown";

describe("Markdown", () => {
  it("turns source marks into buttons, but not inside code", async () => {
    const onSource = vi.fn();
    render(<Markdown text={"Pods are small [S1, S3].\n\n`list[S2]`"} onSource={onSource} />);
    await userEvent.click(screen.getByRole("button", { name: "Open source 3" }));
    expect(onSource).toHaveBeenCalledWith(3);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getByText("list[S2]").tagName).toBe("CODE");
    expect(linkSources("```\nx[S1]\n```")).toBe("```\nx[S1]\n```");
  });

  it("never creates page content, pictures or script links from a document", () => {
    const { container } = render(
      <Markdown text={'<img src=x onerror=alert(1)><script>alert(1)</script>\n\n![pic](https://evil.example/t.png) [a](javascript:alert(1)) [b](https://ok.example) [S1]'} />,
    );
    expect(container.querySelector("script, img, iframe")).toBeNull();
    expect(container.querySelectorAll("a")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "b" })).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(container.textContent).toContain("[Picture: pic]");
    expect(container.textContent).toContain("[S1]");
  });

  it("shows small costs without rounding them to zero", () => {
    expect([null, 0.00001, 0.00016, 0.5].map(formatSmallUsd)).toEqual(["cost unknown", "<$0.0001", "$0.0002", "$0.50"]);
  });
});
