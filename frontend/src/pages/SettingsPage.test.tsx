import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { within } from "@testing-library/react";
import { SettingsPage } from "./SettingsPage";
import { catalogFixture, comparisonFixture, mockBackend, providerStatus, renderWithProviders, settingsFixture } from "@/test/render";

describe("SettingsPage", () => {
  it("shows where the tokens went, and doesn't invent a price", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("valid"),
      "GET /api/usage": {
        days: 30,
        areas: [
          { key: "voice", label: "Voice conversations", calls: 40, input_tokens: 52000, cached_input_tokens: 30000, output_tokens: 9000, estimated_cost_usd: 0.31 },
          { key: "learning", label: "AI Learning Studio", calls: 3, input_tokens: 9000, cached_input_tokens: 0, output_tokens: 1200, estimated_cost_usd: null },
        ],
        total_tokens: 71200,
        estimated_cost_usd: 0.31,
        note: "Token counts are reported by the AI provider.",
      },
    });
    renderWithProviders(<SettingsPage />);
    const row = (await screen.findByText("Voice conversations")).closest("tr")!;
    expect(row).toHaveTextContent("30,000 at the lower cached price");
    expect(row).toHaveTextContent("$0.31");
    expect(screen.getByText("AI Learning Studio").closest("tr")).toHaveTextContent("No price known");
    expect(screen.getByText("71,200 tokens in total")).toBeInTheDocument();
  });

  it("validates and saves a new key without keeping it in the page", async () => {
    let configured = false;
    const { calls } = mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": () => ({ body: providerStatus(configured ? "valid" : "not_configured") }),
      "PUT /api/providers/openai/key": () => {
        configured = true;
        return { body: providerStatus("valid")[0] };
      },
    });
    renderWithProviders(<SettingsPage />);
    const input = await screen.findByLabelText("OpenAI API key");
    expect(screen.getAllByText("Not connected")).toHaveLength(2);
    const user = userEvent.setup();
    await user.type(input, "sk-proj-1234567890abcdefghij");
    await user.click(screen.getByRole("button", { name: /verify & save openai/i }));
    await screen.findByText(/Key verified and saved/);
    expect(calls.find((c) => c.key === "PUT /api/providers/openai/key")?.body).toEqual({ api_key: "sk-proj-1234567890abcdefghij" });
    await waitFor(() => expect(screen.getByText("Connected")).toBeInTheDocument());
    expect(screen.queryByDisplayValue(/sk-proj/)).not.toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
  });

  it("shows the provider's error when the key is rejected", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("not_configured"),
      "PUT /api/providers/openai/key": () => ({
        status: 400,
        body: { error: { code: "invalid_api_key", message: "OpenAI rejected the API key." } },
      }),
    });
    renderWithProviders(<SettingsPage />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("OpenAI API key"), "sk-proj-1234567890abcdefghij");
    await user.click(screen.getByRole("button", { name: /verify & save openai/i }));
    expect(await screen.findByText("OpenAI rejected the API key.")).toBeInTheDocument();
  });

  it("can test and remove a saved key", async () => {
    let status = "valid";
    const { calls } = mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": () => ({ body: providerStatus(status) }),
      "POST /api/providers/openai/test": () => ({ body: providerStatus("valid")[0] }),
      "DELETE /api/providers/openai/key": () => {
        status = "not_configured";
        return { body: providerStatus("not_configured")[0] };
      },
    });
    renderWithProviders(<SettingsPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /test/i }));
    await screen.findByText("Connection works.");
    await user.click(screen.getByRole("button", { name: /remove/i }));
    await screen.findByText(/Key removed/);
    expect(calls.some((c) => c.key === "DELETE /api/providers/openai/key")).toBe(true);
    expect(await screen.findByLabelText("OpenAI API key")).toBeInTheDocument();
  });

  it("shows why a stored key stopped working", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("invalid", { last_error: "Key was revoked." }),
    });
    renderWithProviders(<SettingsPage />);
    expect(await screen.findByText("Key was revoked.")).toBeInTheDocument();
    expect(screen.getByText("Key rejected")).toBeInTheDocument();
  });

  it("switches the AI provider and shows that provider's options", async () => {
    let settings = { ...settingsFixture };
    const { calls } = mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": () => ({ body: settings }),
      "GET /api/providers": providerStatus("valid"),
      "GET /api/providers/compare": comparisonFixture,
      "PUT /api/settings": () => {
        settings = { ...settings, preferred_provider: "gemini", realtime_model: "gemini-4-live", voice: "Kore", transcription_model: "gemini-live-builtin", analysis_model: "gemini-3.5-flash-lite" };
        return { body: settings };
      },
    });
    renderWithProviders(<SettingsPage />);
    const group = await screen.findByRole("radiogroup", { name: "AI provider" });
    expect(within(group).getByRole("radio", { name: /OpenAI/ })).toHaveAttribute("aria-checked", "true");
    const user = userEvent.setup();
    await user.click(within(group).getByRole("radio", { name: /Google Gemini/ }));
    expect(calls.find((c) => c.key === "PUT /api/settings")?.body).toEqual({ preferred_provider: "gemini" });
    await waitFor(() => expect(within(group).getByRole("radio", { name: /Google Gemini/ })).toHaveAttribute("aria-checked", "true"));
    expect(await screen.findByText(/Options for Google Gemini/)).toBeInTheDocument();
    // The chosen provider has no key yet.
    expect(screen.getByText(/Add a working Google Gemini key/)).toBeInTheDocument();
  });

  it("compares providers with the learner's own usage", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("valid"),
      "GET /api/providers/compare": comparisonFixture,
    });
    renderWithProviders(<SettingsPage />);
    const row = (await screen.findByRole("rowheader", { name: "Your sessions" })).closest("tr")!;
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["4", "0"]);
    const price = screen.getByRole("rowheader", { name: /Audio price/ }).closest("tr")!;
    expect(within(price).getAllByRole("cell").map((c) => c.textContent)).toEqual(["$10.00 / $20.00", "$3.00 / $12.00"]);
    const score = screen.getByRole("rowheader", { name: "Your average score" }).closest("tr")!;
    expect(within(score).getAllByRole("cell").map((c) => c.textContent)).toEqual(["71.5 / 100", "No reports yet"]);
    expect(screen.getByLabelText("Google Gemini API key")).toHaveAttribute("placeholder", "AIza...");
  });
});
