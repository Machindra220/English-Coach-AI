"""Builders and stand-ins for the Learning Studio tests: small real files, a fake GitHub, fake AI answers."""

import hashlib
import io
import json
import re

from httpx import Response

SHA_1, SHA_2 = "1" * 40, "2" * 40


def make_pdf(pages: list[str], outline: list[tuple[str, int, int]] | None = None, title: str | None = None, password: str | None = None) -> bytes:
    """A real PDF with one text line per newline. outline: (title, page index, level)."""
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    w = PdfWriter()
    font = w._add_object(DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"), NameObject("/BaseFont"): NameObject("/Helvetica"), NameObject("/Encoding"): NameObject("/WinAnsiEncoding")}))
    for body in pages:
        page = w.add_blank_page(612, 792)
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
        lines = [ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") for ln in body.split("\n")]
        stream = DecodedStreamObject()
        stream.set_data(("BT /F1 11 Tf 50 750 Td 14 TL " + " ".join(f"({ln}) Tj T*" for ln in lines) + " ET").encode("latin-1"))
        page[NameObject("/Contents")] = w._add_object(stream)
    parents: dict[int, object] = {}
    for name, page_index, level in outline or []:
        parents[level] = w.add_outline_item(name, page_index, parent=parents.get(level - 1))
    if title:
        w.add_metadata({"/Title": title})
    if password:
        w.encrypt(password)
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def make_docx() -> bytes:
    import docx

    d = docx.Document()
    d.core_properties.title = "Kubernetes Handbook"
    d.add_heading("Pods", 1)
    d.add_paragraph("A pod is the smallest unit that Kubernetes can deploy.")
    d.add_heading("Sidecars", 2)
    d.add_paragraph("A sidecar container runs next to the main container.")
    t = d.add_table(rows=2, cols=2)
    for (r, c), v in {(0, 0): "Term", (0, 1): "Meaning", (1, 0): "Kubelet", (1, 1): "Agent on each node"}.items():
        t.cell(r, c).text = v
    out = io.BytesIO()
    d.save(out)
    return out.getvalue()


def make_pptx() -> bytes:
    import pptx

    p = pptx.Presentation()
    s = p.slides.add_slide(p.slide_layouts[1])
    s.shapes.title.text = "Incident response"
    s.placeholders[1].text = "Detect\nMitigate\nLearn"
    s.notes_slide.notes_text_frame.text = "Mention the blameless review."
    out = io.BytesIO()
    p.save(out)
    return out.getvalue()


# ---- AI provider stand-in ---------------------------------------------------

def fake_vector(text: str, dims: int) -> list[float]:
    """Texts that share words get similar vectors, which is enough to test retrieval."""
    v = [0.0] * dims
    for w in re.findall(r"[a-z0-9]+", text.lower()):
        v[int(hashlib.md5(w.encode()).hexdigest(), 16) % dims] += 1.0
    v[0] += 0.01
    return v


def embeddings_response(request) -> Response:
    body = json.loads(request.content)
    data = [{"index": i, "embedding": fake_vector(t, body["dimensions"])} for i, t in enumerate(body["input"])]
    tokens = sum(len(t) // 4 for t in body["input"])
    return Response(200, json={"data": data[::-1], "model": body["model"], "usage": {"prompt_tokens": tokens, "total_tokens": tokens}})


def answer_body(answer="Pods are small. [S1]", general="", coverage="full", tokens=(900, 120), **over) -> dict:
    data = {"answer": answer, "general_knowledge": general, "coverage": coverage} if "notes" not in over else {"notes": over["notes"]}
    return {
        "id": "resp", "model": "gpt-6-luna-2026", "status": over.get("status", "completed"),
        "output": [{"type": "message", "content": [{"type": "output_text", "text": over.get("raw", json.dumps(data))}]}],
        "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1], "input_tokens_details": {"cached_tokens": 0}} if tokens else None,
    }


DIAGRAM = {"title": "Flow", "nodes": [{"id": "a", "label": "Kubelet"}, {"id": "b", "label": "Pod"}], "edges": [{"from": "a", "to": "b", "label": "starts"}]}
LESSON = {
    "introduction": "Pods run containers. [S1]", "simple": "A pod is like a lunch box.", "how_it_works": "The kubelet starts it. [S1][S99]", "example": "A web server.",
    "diagram": DIAGRAM, "hands_on": "Draw a pod.", "mistakes": ["Pods are not machines."], "takeaways": ["Pods run containers."],
    "questions": [
        {"question": "What runs in a pod?", "options": ["Containers", "Laws", "Trees"], "answer": 0, "why": "See the text. [S1]"},
        {"question": "Broken", "options": ["Only one"], "answer": 0, "why": ""},
        {"question": "Out of range", "options": ["x", "y"], "answer": 7, "why": ""},
    ],
}
OPEN = {"options": [], "answer": -1, "points": ["Pods share an address", "The kubelet starts them"], "model_answer": "They share one address; the kubelet starts them.", "why": "", "passage": 1}
CLOSED = {"points": [], "model_answer": "", "why": "It says so.", "passage": 1}
PRACTICE = {
    "questions": [
        {"kind": "choice", "question": "What runs in a pod?", "options": ["Containers", "Laws", "Trees", "Fish"], "answer": 0, **CLOSED},
        {"kind": "choice", "question": "Who starts pods?", "options": ["The kubelet", "Nobody", "DNS", "You"], "answer": 0, **CLOSED},
        {"kind": "truefalse", "question": "Pods are machines.", "options": ["true", "false"], "answer": 1, **CLOSED},
        {"kind": "truefalse", "question": "Broken", "options": ["yes", "no"], "answer": 1, **CLOSED},
        {"kind": "choice", "question": "Out of range", "options": ["a", "b"], "answer": 9, **CLOSED},
        {"kind": "short", "question": "What do containers share?", **OPEN},
        {"kind": "explain", "question": "Explain pods.", **OPEN},
        {"kind": "scenario", "question": "No points", **(OPEN | {"points": []})},
        {"kind": "scenario", "question": "A pod restarts. What now?", **OPEN},
    ],
    "cards": [
        {"kind": "term", "front": "Pod", "back": "The smallest unit.", "passage": 1}, {"kind": "command", "front": "kubectl get pods", "back": "Lists pods.", "passage": 77},
        {"kind": "term", "front": " pod ", "back": "Again", "passage": 0},
    ],
}
TASK = {"title": "Run a pod", "description": "Start a web server.", "outcome": "It answers.", "steps": ["Write YAML", "Apply it"],
        "criteria": ["The YAML names an image", "A port is open"], "hints": ["Look at spec", "Use containers", "image: nginx"]}
WORK_REVIEW = {"criteria": [{"result": "yes", "note": "nginx"}], "good": ["Clear names"], "improve": [{"issue": "No port", "why": "Unreachable", "hint": "See ports"}], "next": "Add the port."}
GOAL_TOPIC = {"title": "Containers first", "module": "Basics", "points": ["images", "run a container"], "objective": "Run one.", "completion": "One runs.", "difficulty": "beginner",
              "minutes": 45, "prerequisites": []}
EXPLANATION = (
    "A pod is the smallest thing that Kubernetes run. Um inside a pod we have containers and they share one address. The kubelet it start the pod on the node. "
    "For example I can put a web server in a pod and then other people can open it with a browser and see my page."
)
TEACHBACK = {
    "enough": True, "points": [{"n": 1, "point": "Pods run containers.", "passage": 1, "result": "explained", "note": "x"}], "concepts": 4, "accuracy": 3, "clarity": 4, "practical": 5,
    "misconceptions": [{"said": "The kubelet is a pod.", "why": "It is an agent.", "correct": "The kubelet runs on each node."}], "beyond": ["Browsers are general knowledge."],
    "followups": ["What happens when a pod stops?"], "next_step": "Read about nodes.", "structure": "Use First and Then.",
    "corrections": [{"said": "The kubelet it start the pod", "better": "The kubelet starts the pod", "why": "one subject"}, {"said": "I never said this", "better": "x", "why": "y"}],
}
COURSE_ANSWERS = {
    "teachback": TEACHBACK,
    "practice": PRACTICE, "grade": {"met": [True, False], "feedback": "The kubelet is missing."}, "task": TASK, "solution": {"solution": "```yaml\nimage: nginx\n```"},
    "work_review": WORK_REVIEW, "goal_plan": {"topics": [GOAL_TOPIC, GOAL_TOPIC | {"title": "Pods", "prerequisites": [1, 9]}, GOAL_TOPIC | {"title": "Empty", "points": []}]},
    "lesson": LESSON, "explanation": {"text": "Think of a flat share. [S1]", "diagram": {"title": "", "nodes": [], "edges": []}}}


def mock_ai(openai_mock):
    """Returns (embeddings route, responses route)."""
    emb = openai_mock.post("/embeddings").mock(side_effect=embeddings_response)

    def respond(request):
        name = json.loads(request.content)["text"]["format"]["name"]
        if name == "conversation_notes":
            return Response(200, json=answer_body(notes="The learner studies pods."))
        if name in COURSE_ANSWERS:
            return Response(200, json=answer_body(raw=json.dumps(COURSE_ANSWERS[name])))
        return Response(200, json=answer_body())

    return emb, openai_mock.post("/responses").mock(side_effect=respond)


def sent(route, index=-1) -> dict:
    return json.loads(route.calls[index].request.content)


# ---- app helpers ------------------------------------------------------------

def idle(client):
    client.portal.call(client.app.state.learning_runner.idle)


def new_collection(client, title="Course", **data) -> int:
    r = client.post("/api/learning/collections", json={"title": title, "consent": True, **data})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def upload(client, cid: int, name: str, data: bytes, wait=True):
    r = client.post(f"/api/learning/collections/{cid}/files", params={"filename": name}, content=data, headers={"Content-Type": "application/octet-stream"})
    if wait and r.status_code == 201:
        idle(client)
        return client.get(f"/api/learning/sources/{r.json()['id']}")
    return r


def outline(client, cid: int) -> list[dict]:
    return client.get(f"/api/learning/collections/{cid}/outline").json()["documents"]


def titles(client, cid: int) -> list[str]:
    return [s["title"] for d in outline(client, cid) for s in d["sections"]]


def open_session(client, cid: int, fresh=False) -> dict:
    r = client.post(f"/api/learning/collections/{cid}/session", json={"fresh": fresh})
    assert r.status_code == 200, r.text
    return r.json()


def ask(client, sid: int, question: str, **data):
    return client.post(f"/api/learning/sessions/{sid}/ask", json={"question": question, **data})


# ---- GitHub stand-in --------------------------------------------------------

class FakeRepo:
    def __init__(self, files: dict[str, bytes | str], owner="acme", name="demo", branch="main"):
        self.owner, self.name, self.branch, self.sha = owner, name, branch, SHA_1
        self.files = {k: v.encode() if isinstance(v, str) else v for k, v in files.items()}
        self.sizes: dict[str, int] = {}
        self.truncated = False
        self.downloads: list[str] = []
        self.api_calls = 0

    def change(self, sha: str, **files):
        self.sha = sha
        self.files.update({k: v.encode() for k, v in files.items()})

    def install(self, mock):
        mock.route(host="api.github.com").mock(side_effect=self._api)
        mock.route(host="raw.githubusercontent.com").mock(side_effect=self._raw)
        return self

    def _api(self, request) -> Response:
        self.api_calls += 1
        path = request.url.path
        base = f"/repos/{self.owner}/{self.name}"
        if path == base:
            return Response(200, json={"name": self.name, "owner": {"login": self.owner}, "default_branch": self.branch, "description": "Demo"})
        if path in (f"{base}/commits/{self.branch}", f"{base}/commits/{self.sha}"):
            return Response(200, json={"sha": self.sha, "commit": {"tree": {"sha": "t" + self.sha}}})
        if path == f"{base}/git/trees/t{self.sha}":
            tree = [{"path": "src", "type": "tree", "sha": "x"}, {"path": "link", "type": "blob", "mode": "120000", "size": 4, "sha": "y"}]
            tree += [{"path": p, "type": "blob", "mode": "100644", "size": self.sizes.get(p, len(b)), "sha": hashlib.sha1(b).hexdigest()} for p, b in self.files.items()]
            return Response(200, json={"tree": tree, "truncated": self.truncated})
        return Response(404, json={"message": "Not Found"})

    def _raw(self, request) -> Response:
        prefix = f"/{self.owner}/{self.name}/{self.sha}/"
        path = request.url.path.removeprefix(prefix)
        self.downloads.append(path)
        return Response(200, content=self.files[path]) if path in self.files else Response(404)
