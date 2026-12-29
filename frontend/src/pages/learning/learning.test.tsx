import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogFixture, mockBackend, providerStatus, renderWithProviders, settingsFixture } from "@/test/render";
import type { LearningCollection, LearningMessage, LearningSource } from "@/types/learning";
import { LearningCollectionPage } from "./LearningCollectionPage";
import { LearningStudioPage } from "./LearningStudioPage";
import { NewCollectionPage } from "./NewCollectionPage";

const NOW = "2026-12-27T10:00:00Z";
const source = (over: Partial<LearningSource> = {}): LearningSource => ({
  id: 1, collection_id: 7, kind: "file", title: "book.pdf", status: "ready", progress: 100, error_message: null, notes: [], version: 1, processed_at: NOW,
  embedding_status: "ready", embedding_error: null, extension: "pdf", size_bytes: 1_200_000, repo_url: null, branch: null, commit_sha: null, file_count: 1,
  page_count: 240, created_at: NOW, ...over,
});
const collection = (over: Partial<LearningCollection> = {}): LearningCollection => ({
  id: 7, title: "Kubernetes", description: null, search_mode: "hybrid", consent: { provider: "openai", provider_name: "OpenAI", given: true, given_at: NOW },
  sources: [source()], section_count: 3, question_count: 2, current_section_id: 12, current_section_title: "Pods", last_active_at: NOW, created_at: NOW,
  topic_count: 0, completed_topic_count: 0, current_topic_id: null, current_topic_title: null, ...over,
});
const outlineRow = (id: number, title: string, level = 1) => ({ id, level, title, page_start: id, page_end: id, line_start: null, line_end: null, has_text: true });
const section = (id: number, title: string, content: string, kind = "pdf") => ({
  ...outlineRow(id, title), collection_id: 7, source_id: 1, document_title: "book.pdf", document_path: "book.pdf", kind, content, source_url: null,
});
const message = (over: Partial<LearningMessage>): LearningMessage => ({
  id: 1, role: "assistant", content: "", section_id: null, deep: false, citations: [], general_knowledge: null, coverage: "full", passages_sent: 3, usage: null,
  created_at: NOW, ...over,
});
const answer = message({
  id: 2, content: "A pod groups containers [S1].", general_knowledge: "Like a flat share.", coverage: "partial",
  citations: [{ number: 1, label: "book.pdf › Networking, page 13", section_id: 13, excerpt: "…" }],
  usage: { model: "gpt-6-luna", input_tokens: 1450, output_tokens: 210, estimated_cost_usd: 0.00025 },
});
const usage = { calls: 1, input_tokens: 1450, output_tokens: 210, total_tokens: 1660, unreported_calls: 0, estimated_cost_usd: 0.00025, note: "Costs are estimates.",
  rows: [{ operation: "answer", label: "Answers", model: "gpt-6-luna", calls: 1, failed_calls: 0, input_tokens: 1450, output_tokens: 210, unreported_calls: 0, estimated_cost_usd: 0.00025 }] };

const base = {
  "GET /api/settings": settingsFixture,
  "GET /api/catalog": catalogFixture,
  "GET /api/providers": providerStatus("valid"),
  "GET /api/learning/usage": usage,
};
const learnRoutes = {
  ...base,
  "GET /api/learning/collections/7": collection(),
  "GET /api/learning/collections/7/outline": { documents: [{ id: 1, source_id: 1, path: "book.pdf", title: "book.pdf", kind: "pdf", sections: [outlineRow(11, "Intro"), outlineRow(12, "Pods"), outlineRow(13, "Networking", 2)] }] },
  "GET /api/learning/collections/7/plan": { collection_id: 7, origin: "none", level: "beginner", goal: null, topics: [], completed: 0, current_topic_id: null, uncovered: [] },
  "POST /api/learning/collections/7/session": { id: 5, collection_id: 7, current_section_id: 12, last_active_at: NOW, messages: [] },
  "GET /api/learning/sections/11": section(11, "Intro", "Welcome"),
  "GET /api/learning/sections/12": section(12, "Pods", "A pod is *not* markdown here"),
  "GET /api/learning/sections/13": section(13, "Networking", "Every pod gets an address"),
  "PUT /api/learning/sessions/5/position": () => ({ status: 204 }),
  "POST /api/learning/sessions/5/ask": { question: message({ id: 1, role: "user", content: "What is a pod?", coverage: null, passages_sent: null }), answer },
};
const renderCollection = (route = "/learning/7") =>
  renderWithProviders(
    <Routes>
      <Route path="learning" element={<div>dashboard</div>} />
      <Route path="learning/:id" element={<LearningCollectionPage />} />
    </Routes>,
    { route },
  );

describe("AI Learning Studio dashboard", () => {
  it("offers to continue, shows processing status and usage", async () => {
    mockBackend({
      ...base,
      "GET /api/learning/collections": { items: [collection({ sources: [source(), source({ id: 2, title: "scan.pdf", status: "no_text" }), source({ id: 3, title: "x.md", status: "processing", progress: 40 })] })] },
    });
    renderWithProviders(<LearningStudioPage />);
    expect(await screen.findByText(/You were reading: Pods/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Continue/ })).toHaveAttribute("href", "/learning/7");
    expect(screen.getByText("No readable text")).toBeInTheDocument();
    expect(screen.getByText(/Reading 40%/)).toBeInTheDocument();
    expect(await screen.findByText("Answers")).toBeInTheDocument();
    expect(screen.getByText(/1,660 tokens in 1 calls, estimated \$0\.0003/)).toBeInTheDocument();
  });

  it("explains what to do first and warns when the key is missing", async () => {
    mockBackend({ ...base, "GET /api/providers": providerStatus("not_configured"), "GET /api/learning/collections": { items: [] } });
    renderWithProviders(<LearningStudioPage />);
    expect(await screen.findByRole("link", { name: /Add your first material/ })).toHaveAttribute("href", "/learning/new");
    expect(await screen.findByText(/No working OpenAI API key/)).toBeInTheDocument();
  });
});

describe("New collection", () => {
  const uploads: { url: string; name: string }[] = [];
  let failFor = "";
  beforeEach(() => {
    uploads.length = 0;
    failFor = "";
    class FakeXhr {
      status = 0;
      responseText = "";
      upload: { onprogress?: (e: object) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      private url = "";
      open(_: string, url: string) {
        this.url = url;
      }
      setRequestHeader() {}
      send(file: File) {
        uploads.push({ url: this.url, name: file.name });
        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
        const bad = failFor && file.name === failFor;
        this.status = bad ? 409 : 201;
        this.responseText = JSON.stringify(bad ? { error: { code: "duplicate_file", message: "Already in the collection." } } : source());
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
  });
  const renderNew = () =>
    renderWithProviders(
      <Routes>
        <Route path="learning/new" element={<NewCollectionPage />} />
        <Route path="learning/:id" element={<div>opened</div>} />
      </Routes>,
      { route: "/learning/new" },
    );

  it("creates the collection with the chosen consent and uploads each file once", async () => {
    const { calls } = mockBackend({ ...base, "POST /api/learning/collections": () => ({ status: 201, body: collection() }) });
    failFor = "b.md";
    renderNew();
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(screen.getByTestId("file-input"), [new File(["x"], "Kube Book.pdf"), new File(["y"], "b.md"), new File(["z"], "run.exe")]);
    expect(screen.getByText("This file type isn't supported.")).toBeInTheDocument();
    await user.click(await screen.findByLabelText(/I agree to send this material to OpenAI/));
    await user.click(screen.getByRole("button", { name: "Create collection" }));
    expect(await screen.findByText("Already in the collection.")).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/learning/collections")!.body).toEqual({ title: "Kube Book", search_mode: "hybrid", consent: true });
    expect(uploads.map((u) => u.name)).toEqual(["Kube Book.pdf", "b.md"]);
    expect(uploads[0].url).toBe("/api/learning/collections/7/files?filename=Kube%20Book.pdf");
    // Trying again sends only the failed file and doesn't make a second collection.
    failFor = "";
    await user.click(screen.getByRole("button", { name: "Add material" }));
    expect(await screen.findByText("opened")).toBeInTheDocument();
    expect(uploads.map((u) => u.name)).toEqual(["Kube Book.pdf", "b.md", "b.md"]);
    expect(calls.filter((c) => c.key === "POST /api/learning/collections")).toHaveLength(1);
  });

  it("lists repository files with the suggested ones ticked", async () => {
    const preview = { url: "https://github.com/acme/demo", owner: "acme", name: "demo", description: "Demo", branch: "main", commit_sha: "1".repeat(40),
      files: [{ path: "README.md", size: 900, kind: "markdown" }, { path: "src/a.py", size: 2000, kind: "code" }], suggested: ["README.md"], excluded: { "dependency and build folders": 12 }, truncated: false, max_files: 300 };
    const { calls } = mockBackend({
      ...base,
      "POST /api/learning/github/preview": preview,
      "POST /api/learning/collections": () => ({ status: 201, body: collection() }),
      "POST /api/learning/collections/7/github": () => ({ status: 201, body: source({ kind: "github" }) }),
    });
    renderNew();
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "GitHub repository" }));
    await user.type(screen.getByLabelText(/Link to a public GitHub/), "acme/demo{Enter}");
    expect(await screen.findByLabelText(/README\.md/)).toBeChecked();
    expect(screen.getByLabelText(/src\/a\.py/)).not.toBeChecked();
    expect(screen.getByText(/12 dependency and build folders/)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/src\/a\.py/));
    await user.click(screen.getByRole("button", { name: "Create collection" }));
    expect(await screen.findByText("opened")).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith("/7/github"))!.body).toEqual({ url: preview.url, branch: "main", commit_sha: preview.commit_sha, paths: ["README.md", "src/a.py"] });
    expect(calls.find((c) => c.key === "POST /api/learning/collections")!.body).toMatchObject({ title: "demo", consent: false });
  });
});

describe("Learning page", () => {
  it("resumes at the saved section and remembers where you go", async () => {
    const { calls } = mockBackend(learnRoutes);
    renderCollection();
    expect(await screen.findByRole("heading", { name: "Pods" })).toBeInTheDocument();
    expect(screen.getByText("A pod is *not* markdown here")).toBeInTheDocument();
    expect(calls.some((c) => c.key.endsWith("/position"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: /^Next/ }));
    expect(await screen.findByRole("heading", { name: "Networking" })).toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.key.endsWith("/position"))?.body).toEqual({ section_id: 13 }));
    expect(screen.getByRole("button", { name: /^Next/ })).toBeDisabled();
  });

  it("answers with sources, tokens and cost, and opens the cited section", async () => {
    const { calls } = mockBackend(learnRoutes);
    renderCollection();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Your question"), "What is a pod?{Enter}");
    const reply = await screen.findByTestId("answer");
    expect(calls.find((c) => c.key.endsWith("/ask"))!.body).toEqual({ question: "What is a pod?", section_id: 12, scope: "auto", deep: false, request_id: expect.any(String) });
    expect(within(reply).getByText(/3 passages sent · 1,450 in, 210 out · est\. \$0\.0003 · gpt-6-luna/)).toBeInTheDocument();
    expect(within(reply).getByText(/Not from your material/)).toBeInTheDocument();
    expect(screen.getByText("What is a pod?")).toBeInTheDocument();
    await user.click(within(reply).getByRole("button", { name: "Open source 1" }));
    expect(await screen.findByRole("heading", { name: "Networking" })).toBeInTheDocument();
  });

  it("keeps the question when the answer fails", async () => {
    mockBackend({ ...learnRoutes, "POST /api/learning/sessions/5/ask": () => ({ status: 503, body: { error: { code: "provider_error", message: "OpenAI is busy." } } }) });
    renderCollection();
    const box = await screen.findByLabelText("Your question");
    await userEvent.type(box, "Why?{Enter}");
    expect(await screen.findByText("OpenAI is busy.")).toBeInTheDocument();
    expect(box).toHaveValue("Why?");
  });

  it("asks for consent before the first question", async () => {
    const none = { provider: "gemini", provider_name: "Google Gemini", given: false, given_at: null };
    const { calls } = mockBackend({
      ...learnRoutes,
      "GET /api/learning/collections/7": collection({ consent: none }),
      "PUT /api/learning/collections/7": collection(),
    });
    renderCollection();
    expect(await screen.findByText(/Google may use what you send/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Your question")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Agree and continue" }));
    await waitFor(() => expect(calls.find((c) => c.key.startsWith("PUT") && c.key.endsWith("/7"))?.body).toEqual({ consent: true }));
    expect(await screen.findByLabelText("Your question")).toBeInTheDocument();
  });

  it("manages material and asks before deleting", async () => {
    const repo = source({ kind: "github", title: "acme/demo", repo_url: "https://github.com/acme/demo", branch: "main", commit_sha: "a".repeat(40), status: "failed", error_message: "GitHub is busy." });
    const { calls } = mockBackend({
      ...learnRoutes,
      "GET /api/learning/collections/7": collection({ sources: [repo] }),
      "POST /api/learning/sources/1/reprocess": repo,
      "DELETE /api/learning/collections/7": () => ({ status: 204 }),
    });
    renderCollection("/learning/7?view=material");
    const user = userEvent.setup();
    expect(await screen.findByText("GitHub is busy.")).toBeInTheDocument();
    expect(screen.getByText(/main at aaaaaaa/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(calls.some((c) => c.key.endsWith("/reprocess"))).toBe(true));
    await user.click(screen.getByRole("button", { name: "Delete this collection" }));
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("dashboard")).toBeInTheDocument();
    await act(async () => {});
  });
});
