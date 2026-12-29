import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./AppLayout";
import { renderWithProviders } from "@/test/render";

describe("AppLayout", () => {
  it("links every module, with How to Use right below Settings", () => {
    renderWithProviders(
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<div>home</div>} />
        </Route>
      </Routes>,
    );
    expect(screen.getByRole("link", { name: /Voice Practice/ })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: /Settings/ })).toHaveAttribute("href", "/settings");
    expect(screen.getByRole("link", { name: /Writing Practice/ })).toHaveAttribute("href", "/writing");
    expect(screen.getByRole("link", { name: /How to Use/ })).toHaveAttribute("href", "/guide");
    expect(screen.getByRole("link", { name: /AI Learning Studio/ })).toHaveAttribute("href", "/learning");
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links.indexOf("/guide")).toBe(links.indexOf("/settings") + 1);
    expect(document.querySelector("[aria-disabled]")).toBeNull();
    expect(screen.getByRole("link", { name: /Mistake Notebook/ })).toHaveAttribute("href", "/mistakes");
    expect(screen.getByRole("link", { name: /Vocabulary/ })).toHaveAttribute("href", "/vocabulary");
    expect(screen.getByRole("link", { name: /Progress Analytics/ })).toHaveAttribute("href", "/analytics");
  });
});
