import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PracticePage } from "./PracticePage";
import { catalogFixture, mockBackend, providerStatus, renderWithProviders, settingsFixture } from "@/test/render";
import { FakeTransport, fakeApi, fakeAudio, fakeStream, memoryStorage } from "@/test/fakes";

function deps() {
  const transport = new FakeTransport();
  const api = fakeApi();
  return {
    transport,
    api,
    voiceDeps: {
      api,
      createTransport: () => transport,
      getUserMedia: vi.fn(async () => fakeStream().stream),
      storage: memoryStorage(),
      createAudioElement: fakeAudio,
    },
  };
}

describe("PracticePage", () => {
  it("asks for an API key before practice can start", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("not_configured"),
    });
    renderWithProviders(<PracticePage voiceDeps={deps().voiceDeps} />);
    expect(await screen.findByText("Add your OpenAI API key to start")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start practice/i })).toBeDisabled();
  });

  it("starts a session with the chosen topic and level, shows the live screen and transcript", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("valid"),
    });
    const { api, transport, voiceDeps } = deps();
    renderWithProviders(<PracticePage voiceDeps={voiceDeps} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: /Daily English Conversation/ }));
    await user.click(screen.getByRole("radio", { name: "Beginner" }));
    await user.click(screen.getByRole("button", { name: /start practice/i }));

    await waitFor(() => expect(api.startSession).toHaveBeenCalledWith({ topic_key: "daily", level: "beginner", duration_min: 10 }));
    expect(await screen.findByText("Live transcript")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();

    transport.emit({ type: "transcript_final", itemId: "a1", role: "assistant", text: "Hi! How was your day?", complete: true });
    expect(await screen.findByText("Hi! How was your day?")).toBeInTheDocument();
    transport.emit({ type: "assistant_speech_started" });
    expect(await screen.findByText("Coach is speaking")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /mute microphone/i }));
    expect(transport.setMicEnabled).toHaveBeenCalledWith(false);

    await user.click(screen.getByRole("button", { name: /end session/i }));
    expect(await screen.findByText(/Great work! Session saved./)).toBeInTheDocument();
    expect(screen.getByText(/preparing a feedback report/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /see feedback report/i })).toHaveAttribute("href", "/history/7");
  });

  it("links to Settings when the session fails because of the key", async () => {
    mockBackend({
      "GET /api/catalog": catalogFixture,
      "GET /api/settings": settingsFixture,
      "GET /api/providers": providerStatus("valid"),
    });
    const { api, voiceDeps } = deps();
    const { ApiError } = await import("@/services/api/client");
    api.startSession.mockRejectedValueOnce(new ApiError(402, "quota_exceeded", "Your OpenAI account has no remaining credit."));
    renderWithProviders(<PracticePage voiceDeps={voiceDeps} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /start practice/i }));
    expect(await screen.findByText(/no remaining credit/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toBeInTheDocument();
  });
});
