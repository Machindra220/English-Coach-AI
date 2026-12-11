import { screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider } from "./AuthProvider";
import { RequireAuth } from "./RequireAuth";
import { loginPathFor, safeNextPath } from "./redirect";
import { LoginPage } from "@/pages/LoginPage";
import { RegisterPage } from "@/pages/RegisterPage";
import { passwordHints } from "./passwordHints";
import { AppLayout } from "@/layouts/AppLayout";
import { AUTH_EXPIRED_EVENT, request } from "@/services/api/client";
import { mockBackend, renderWithProviders } from "@/test/render";

const user = { id: 1, name: "Priya Shah", email: "priya@example.com" };
const config = (mode = "invite", needs_setup = false) => ({ registration_mode: mode, needs_setup });
const unauth = () => ({ status: 401, body: { error: { code: "not_authenticated", message: "Please sign in to continue." } } });

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function app(route: string) {
  return renderWithProviders(
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<><LoginPage /><Where /></>} />
        <Route path="/register" element={<><RegisterPage /><Where /></>} />
        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route path="/" element={<div>dashboard<Where /></div>} />
          <Route path="/history" element={<div>history page<Where /></div>} />
        </Route>
      </Routes>
    </AuthProvider>,
    { route },
  );
}

describe("redirect helpers", () => {
  it("only accepts paths on this site", () => {
    expect(safeNextPath("/history?x=1")).toBe("/history?x=1");
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/login", "/x\u0000"]) {
      expect(safeNextPath(bad)).toBe("/");
    }
    expect(loginPathFor("/history", "?a=1")).toBe("/login?next=%2Fhistory%3Fa%3D1");
    expect(loginPathFor("/", "", "expired")).toBe("/login?reason=expired");
  });
});

describe("protected pages", () => {
  it("redirect a signed-out visitor to sign in, then back to the page they wanted", async () => {
    const { calls } = mockBackend({
      "GET /api/auth/me": unauth,
      "GET /api/auth/config": config(),
      "POST /api/auth/login": user,
    });
    app("/history");
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(screen.queryByText("history page")).not.toBeInTheDocument();
    expect(screen.getByTestId("where").textContent).toBe("/login?next=%2Fhistory");

    await userEvent.type(screen.getByLabelText("Email"), "priya@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "a long and unusual phrase");
    await userEvent.click(screen.getByLabelText(/Remember me/));
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("history page")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/auth/login")?.body).toEqual({
      email: "priya@example.com",
      password: "a long and unusual phrase",
      remember: true,
    });
    expect(screen.getByText("Priya Shah")).toBeInTheDocument();
  });

  it("never shows protected content before the sign-in check finishes", async () => {
    let release: (v: Response) => void = () => {};
    const pending = new Promise<Response>((r) => (release = r));
    const fetchMock = async (input: RequestInfo | URL) => {
      if (String(input).includes("/auth/me")) return pending;
      return new Response(JSON.stringify(config()), { status: 200 });
    };
    globalThis.fetch = fetchMock as typeof fetch;
    app("/");
    expect(screen.getByRole("status", { name: "Checking your sign-in" })).toBeInTheDocument();
    expect(screen.queryByText("dashboard")).not.toBeInTheDocument();
    await act(async () => release(new Response(JSON.stringify(user), { status: 200 })));
    expect(await screen.findByText("dashboard")).toBeInTheDocument();
  });

  it("shows a generic error for wrong credentials and validates fields first", async () => {
    const { calls } = mockBackend({
      "GET /api/auth/me": unauth,
      "GET /api/auth/config": config(),
      "POST /api/auth/login": () => ({ status: 401, body: { error: { code: "invalid_credentials", message: "Email or password is incorrect." } } }),
    });
    app("/login");
    await screen.findByRole("heading", { name: "Sign in", level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(calls.some((c) => c.key === "POST /api/auth/login")).toBe(false);

    await userEvent.type(screen.getByLabelText("Email"), "priya@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
  });

  it("show/hide password toggles the field type", async () => {
    mockBackend({ "GET /api/auth/me": unauth, "GET /api/auth/config": config() });
    app("/login");
    const field = await screen.findByLabelText("Password");
    expect(field).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(field).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field).toHaveAttribute("type", "password");
  });

  it("explains first-time setup when no account exists", async () => {
    mockBackend({ "GET /api/auth/me": unauth, "GET /api/auth/config": config("invite", true) });
    app("/login");
    expect(await screen.findByText("No account yet")).toBeInTheDocument();
    expect(screen.getByText(/--claim-existing/)).toBeInTheDocument();
  });

  it("logs out: calls the API, forgets the user and goes to sign in", async () => {
    const { calls } = mockBackend({
      "GET /api/auth/me": user,
      "GET /api/auth/config": config(),
      "POST /api/auth/logout": () => ({ status: 204 }),
    });
    app("/");
    await screen.findByText("dashboard");
    await userEvent.click(screen.getByRole("button", { name: "Account menu for Priya Shah" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Sign in", level: 1 })).toBeInTheDocument();
    expect(calls.some((c) => c.key === "POST /api/auth/logout")).toBe(true);
    expect(screen.queryByText("Priya Shah")).not.toBeInTheDocument();
  });

  it("an API 401 during use (session expired) sends the user to sign in with a note", async () => {
    mockBackend({
      "GET /api/auth/me": user,
      "GET /api/auth/config": config(),
      "GET /api/settings": unauth,
    });
    app("/history");
    await screen.findByText("history page");
    await act(async () => {
      await request("/settings").catch(() => {});
    });
    expect(await screen.findByText("Your session ended. Please sign in again.")).toBeInTheDocument();
    expect(screen.getByTestId("where").textContent).toBe("/login?next=%2Fhistory&reason=expired");
  });

  it("a wrong password does not count as an ended session", async () => {
    let fired = 0;
    window.addEventListener(AUTH_EXPIRED_EVENT, () => fired++);
    mockBackend({ "POST /api/auth/login": () => ({ status: 401, body: { error: { code: "invalid_credentials", message: "x" } } }) });
    await request("/auth/login", { method: "POST", body: "{}" }).catch(() => {});
    expect(fired).toBe(0);
  });
});

describe("registration", () => {
  it("validates, needs an invite code in invite mode, and signs in on success", async () => {
    const { calls } = mockBackend({
      "GET /api/auth/me": unauth,
      "GET /api/auth/config": config("invite"),
      "POST /api/auth/register": () => ({ status: 201, body: user }),
    });
    app("/register");
    await screen.findByRole("heading", { name: "Create your account" });
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByText("Enter your name.")).toBeInTheDocument();
    expect(screen.getByText("Use at least 10 characters.")).toBeInTheDocument();
    expect(screen.getByText("Enter the invite code you received.")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Full name"), "Priya Shah");
    await userEvent.type(screen.getByLabelText("Email"), "priya@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "a long and unusual phrase");
    await userEvent.type(screen.getByLabelText("Confirm password"), "a long and unusual phrasx");
    await userEvent.type(screen.getByLabelText("Invite code"), "ABCDE-FGHJK-MNPQR-STUVW");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByText("The passwords don't match.")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Confirm password"));
    await userEvent.type(screen.getByLabelText("Confirm password"), "a long and unusual phrase");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("dashboard")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/auth/register")?.body).toEqual({
      name: "Priya Shah",
      email: "priya@example.com",
      password: "a long and unusual phrase",
      invite_code: "ABCDE-FGHJK-MNPQR-STUVW",
      remember: false,
    });
  });

  it("shows server errors such as an invalid invite", async () => {
    mockBackend({
      "GET /api/auth/me": unauth,
      "GET /api/auth/config": config("open"),
      "POST /api/auth/register": () => ({ status: 409, body: { error: { code: "email_taken", message: "An account with this email already exists. Sign in instead." } } }),
    });
    app("/register");
    await screen.findByRole("heading", { name: "Create your account" });
    expect(screen.queryByLabelText("Invite code")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Full name"), "Priya");
    await userEvent.type(screen.getByLabelText("Email"), "priya@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "a long and unusual phrase");
    await userEvent.type(screen.getByLabelText("Confirm password"), "a long and unusual phrase");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
  });

  it("closed mode shows no form", async () => {
    mockBackend({ "GET /api/auth/me": unauth, "GET /api/auth/config": config("closed") });
    app("/register");
    expect(await screen.findByText(/created by the person who runs this app/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("password hints", () => {
    const hints = passwordHints("priyaxxxxxxxx", "priya@example.com");
    expect(hints.map((h) => h.ok)).toEqual([true, true, false]);
  });
});

describe("signed-in user is redirected away from sign-in pages", () => {
  it("goes to the dashboard", async () => {
    mockBackend({ "GET /api/auth/me": user, "GET /api/auth/config": config() });
    app("/login");
    await waitFor(() => expect(screen.getByText("dashboard")).toBeInTheDocument());
  });
});
