import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Route, Routes } from "react-router-dom";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/RequireAuth";
import { AppLayout } from "@/layouts/AppLayout";
import { AccountPage } from "./AccountPage";
import { LoginPage } from "./LoginPage";
import { mockBackend, renderWithProviders } from "@/test/render";

const user = { id: 1, name: "Priya Shah", email: "priya@example.com", csrf_token: "csrf-1" };
const config = { registration_mode: "invite", needs_setup: false };

function app(route: string) {
  return renderWithProviders(
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route path="/" element={<div>dashboard</div>} />
          <Route path="/account" element={<AccountPage />} />
        </Route>
      </Routes>
    </AuthProvider>,
    { route },
  );
}

describe("account menu", () => {
  it("opens with name and email, goes to Account settings, closes on Escape", async () => {
    mockBackend({ "GET /api/auth/me": user, "GET /api/auth/config": config });
    app("/");
    await screen.findByText("dashboard");
    const trigger = screen.getByRole("button", { name: "Account menu for Priya Shah" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(trigger);
    const menu = screen.getByRole("menu", { name: "Account" });
    expect(within(menu).getByText("priya@example.com")).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Account settings" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(within(menu).getByRole("menuitem", { name: "Log out" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("menuitem", { name: "Account settings" }));
    expect(await screen.findByRole("heading", { name: "Account", level: 1 })).toBeInTheDocument();
  });
});

describe("account page", () => {
  it("shows the email read-only and saves a new name", async () => {
    const { calls } = mockBackend({
      "GET /api/auth/me": user,
      "GET /api/auth/config": config,
      "PATCH /api/auth/me": { ...user, name: "Priya S." },
    });
    app("/account");
    const email = await screen.findByLabelText("Email");
    expect(email).toHaveValue("priya@example.com");
    expect(email).toHaveAttribute("readonly");
    const save = screen.getByRole("button", { name: "Save name" });
    expect(save).toBeDisabled();
    const name = screen.getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Priya S.");
    await userEvent.click(save);
    expect(await screen.findByText("Your name was saved.")).toBeInTheDocument();
    const patch = calls.find((c) => c.key === "PATCH /api/auth/me");
    expect(patch?.body).toEqual({ name: "Priya S." });
    expect(patch?.headers["x-csrf-token"]).toBe("csrf-1");
    // The sidebar shows the new name too.
    await waitFor(() => expect(screen.getByRole("button", { name: "Account menu for Priya S." })).toBeInTheDocument());
  });

  it("checks the new password locally before calling the server", async () => {
    const { calls } = mockBackend({ "GET /api/auth/me": user, "GET /api/auth/config": config });
    app("/account");
    await screen.findByLabelText("Current password");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByText("Enter your current password.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Current password"), "old password here");
    await userEvent.type(screen.getByLabelText("New password"), "a fresh new sentence");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "a different sentence");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByText("The passwords don't match.")).toBeInTheDocument();
    expect(calls.some((c) => c.key === "POST /api/auth/password")).toBe(false);
  });

  it("changes the password and uses the new CSRF token afterwards", async () => {
    const { calls } = mockBackend({
      "GET /api/auth/me": user,
      "GET /api/auth/config": config,
      "POST /api/auth/password": { ...user, csrf_token: "csrf-2" },
      "PATCH /api/auth/me": user,
    });
    app("/account");
    await userEvent.type(await screen.findByLabelText("Current password"), "old password here");
    await userEvent.type(screen.getByLabelText("New password"), "a fresh new sentence");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "a fresh new sentence");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText(/Password changed/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/auth/password")?.body).toEqual({
      current_password: "old password here",
      new_password: "a fresh new sentence",
    });
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    // Next change sends the new token.
    const name = screen.getByLabelText("Name");
    await userEvent.type(name, "!");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(calls.some((c) => c.key === "PATCH /api/auth/me")).toBe(true));
    const patch = calls.find((c) => c.key === "PATCH /api/auth/me");
    expect(patch?.headers["x-csrf-token"]).toBe("csrf-2");
  });

  it("shows a wrong current password next to the field", async () => {
    mockBackend({
      "GET /api/auth/me": user,
      "GET /api/auth/config": config,
      "POST /api/auth/password": () => ({
        status: 400,
        body: { error: { code: "wrong_password", message: "Your current password is incorrect." } },
      }),
    });
    app("/account");
    await userEvent.type(await screen.findByLabelText("Current password"), "not my password");
    await userEvent.type(screen.getByLabelText("New password"), "a fresh new sentence");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "a fresh new sentence");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Your current password is incorrect.")).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("sign-in page design", () => {
  it("shows the motivational headline, message and form", async () => {
    mockBackend({
      "GET /api/auth/me": () => ({ status: 401, body: { error: { code: "not_authenticated", message: "x" } } }),
      "GET /api/auth/config": config,
    });
    app("/login");
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText("Speak Better. Think Clearly. Grow Confidently.").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Your next conversation could change your future\./).length).toBeGreaterThan(0);
    expect(screen.getByText("Build your communication skills, one conversation at a time.")).toBeInTheDocument();
    // The photo is decorative and served from this site.
    const imgs = document.querySelectorAll("section img[srcset]");
    expect(imgs.length).toBeGreaterThan(0);
    imgs.forEach((img) => {
      expect(img).toHaveAttribute("alt", "");
      expect(img.getAttribute("src")).not.toMatch(/^https?:/);
    });
  });
});
