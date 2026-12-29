"""GitHub repositories, against a stand-in for GitHub's API."""

import time

import pytest
from httpx import Response

from app.core.errors import AppError
from app.learning.github import classify, parse_repo_url
from tests.learning_helpers import SHA_1, SHA_2, FakeRepo, ask, idle, mock_ai, new_collection, open_session, outline, sent

FILES = {
    "README.md": "# Demo\n\nThis project schedules backups.",
    "docs/guide.md": "# Guide\n\n## Install\n\nRun the installer.",
    "src/backup.py": 'API_KEY = "sk-' + "z" * 40 + '"\n\n\ndef rotate_backups(days):\n    """Delete old backups."""\n    return days\n',
    "node_modules/x/index.js": "module.exports = 1",
    "package-lock.json": "{}",
    "logo.png": b"\x89PNG",
    ".env": "TOKEN=abc",
    "src/huge.py": "x = 1\n",
}


@pytest.fixture
def studio(configured_client, openai_mock):
    configured_client.emb, configured_client.responses = mock_ai(openai_mock)
    configured_client.repo = FakeRepo(FILES)
    configured_client.repo.sizes["src/huge.py"] = 900_000
    configured_client.repo.install(openai_mock)
    return configured_client


def add(client, cid, paths, sha=SHA_1, url="https://github.com/acme/demo"):
    r = client.post(f"/api/learning/collections/{cid}/github", json={"url": url, "branch": "main", "commit_sha": sha, "paths": paths})
    if r.status_code != 201:
        return r
    idle(client)
    return client.get(f"/api/learning/sources/{r.json()['id']}")


@pytest.mark.parametrize("url,expected", [
    ("https://github.com/acme/demo", ("acme", "demo", None)), ("github.com/acme/demo.git", ("acme", "demo", None)), ("acme/demo", ("acme", "demo", None)),
    ("https://www.github.com/acme/demo/tree/main/docs/", ("acme", "demo", "main/docs")), ("https://github.com/acme/demo?tab=readme#x", ("acme", "demo", None)),
])
def test_valid_links(url, expected):
    r = parse_repo_url(url)
    assert (r.owner, r.name, r.ref_path) == expected


@pytest.mark.parametrize("url", [
    "hello", "https://gitlab.com/a/b", "https://github.com/acme", "http://169.254.169.254/latest/meta-data", "https://github.com@evil.com/a/b", "https://evil.com/github.com/a/b",
    "https://github.com.evil.com/a/b", "https://github.com:8443/a/b", "file:///etc/passwd", "https://github.com/a/..", "https://github.com/a%2Fb/c", "https://github.com/a/b/tree/../../x",
    "https://user:pw@github.com/a/b", "https://localhost/a/b", "https://github.com/a b/c",
])
def test_other_addresses_are_refused(url):
    with pytest.raises(AppError) as e:
        parse_repo_url(url)
    assert e.value.code == "invalid_repo_url"


def test_file_rules():
    for path in ("a/node_modules/b.js", ".git/config", "dist/app.js", "poetry.lock", "a.min.js", ".env.local", "prod.env", "certs/x.pem", "id_rsa", "terraform.tfstate", "a.png", "venv/x.py"):
        assert classify(path, 10, 1000)[0] is None, path
    for path, kind in (("Dockerfile", "code"), ("a/README", "text"), (".env.example", "code"), ("a/b.MD", "markdown"), ("k8s/deploy.yaml", "code")):
        assert classify(path, 10, 1000)[0] == kind, path
    assert classify("a.py", 1001, 1000)[1] == "files over the size limit"


def test_preview_lists_useful_files_only(studio):
    r = studio.post("/api/learning/github/preview", json={"url": "acme/demo"}).json()
    assert [f["path"] for f in r["files"]] == ["docs/guide.md", "README.md", "src/backup.py"]
    assert r["suggested"][0] == "README.md" and r["branch"] == "main" and r["commit_sha"] == SHA_1
    assert r["excluded"]["files that may hold secrets"] == 1 and r["excluded"]["files over the size limit"] == 1
    assert studio.repo.downloads == [] and studio.repo.api_calls == 3


def test_selected_files_are_indexed_at_the_chosen_commit(studio):
    cid = new_collection(studio)
    studio.post("/api/learning/github/preview", json={"url": "acme/demo"})
    s = add(studio, cid, ["README.md", "src/backup.py"]).json()
    assert s["status"] == "ready" and s["commit_sha"] == SHA_1 and s["branch"] == "main" and s["file_count"] == 2
    assert studio.repo.api_calls == 3  # the file list from the preview is reused
    assert sorted(studio.repo.downloads) == ["README.md", "src/backup.py"]
    assert any("password" in n for n in s["notes"])
    docs = {d["path"]: d for d in outline(studio, cid)}
    fn = next(x for x in docs["src/backup.py"]["sections"] if x["title"] == "rotate_backups")
    sec = studio.get(f"/api/learning/sections/{fn['id']}").json()
    assert sec["source_url"] == f"https://github.com/acme/demo/blob/{SHA_1}/src/backup.py#L4-L6"
    assert ask(studio, open_session(studio, cid)["id"], "What does rotate_backups return?").status_code == 200
    prompt = sent(studio.responses)["input"][1]["content"]
    assert "Delete old backups" in prompt and "sk-zzz" not in prompt
    assert all("sk-zzz" not in c.request.content.decode() for c in studio.emb.calls)


def test_refresh_reads_only_changed_files_and_keeps_progress(studio):
    cid = new_collection(studio)
    s = add(studio, cid, ["README.md", "docs/guide.md", "src/backup.py"]).json()
    sid = open_session(studio, cid)["id"]
    guide = next(d for d in outline(studio, cid) if d["path"] == "docs/guide.md")
    install = next(x for x in guide["sections"] if x["title"] == "Install")
    studio.put(f"/api/learning/sessions/{sid}/position", json={"section_id": install["id"]})

    r = studio.post(f"/api/learning/sources/{s['id']}/refresh").json()
    assert r["status"] == "ready" and "up to date" in r["notes"][0]

    studio.repo.change(SHA_2, **{"docs/guide.md": "# Guide\n\n## Install\n\nRun the new installer twice."})
    studio.repo.downloads.clear()
    embedded = studio.emb.call_count
    studio.post(f"/api/learning/sources/{s['id']}/refresh")
    idle(studio)
    r = studio.get(f"/api/learning/sources/{s['id']}").json()
    assert studio.repo.downloads == ["docs/guide.md"] and r["commit_sha"] == SHA_2 and r["version"] == 2
    assert studio.emb.call_count == embedded + 1 and len(sent(studio.emb)["input"]) == 1
    assert open_session(studio, cid)["current_section_id"] == install["id"]
    assert "new installer" in studio.get(f"/api/learning/sections/{install['id']}").json()["content"]


def test_failed_refresh_keeps_the_indexed_version(studio, openai_mock):
    cid = new_collection(studio)
    s = add(studio, cid, ["README.md"]).json()
    studio.repo.change(SHA_2, **{"README.md": "# Demo\n\nChanged."})
    openai_mock.route(host="raw.githubusercontent.com").mock(return_value=Response(500))
    studio.post(f"/api/learning/sources/{s['id']}/refresh")
    idle(studio)
    r = studio.get(f"/api/learning/sources/{s['id']}").json()
    assert r["status"] == "ready" and r["commit_sha"] == SHA_1 and "earlier version" in r["error_message"]
    assert "schedules backups" in studio.get(f"/api/learning/sections/{outline(studio, cid)[0]['sections'][0]['id']}").json()["content"]


def test_adding_the_same_repository_changes_the_selection(studio):
    cid = new_collection(studio)
    a = add(studio, cid, ["README.md", "src/backup.py"]).json()
    b = add(studio, cid, ["README.md", "docs/guide.md"]).json()
    assert a["id"] == b["id"] and {d["path"] for d in outline(studio, cid)} == {"README.md", "docs/guide.md"}
    assert studio.repo.downloads.count("README.md") == 1


def test_browser_cannot_select_excluded_files(studio):
    cid = new_collection(studio)
    for paths in ([".env"], ["../x.md"], ["node_modules/x/index.js"]):
        assert add(studio, cid, paths).json()["error"]["code"] == "invalid_selection"
    assert add(studio, cid, [f"f{i}.md" for i in range(301)]).json()["error"]["code"] == "too_many_files"
    assert add(studio, cid, ["src/huge.py"]).json()["status"] == "failed"
    assert studio.repo.downloads == []


def test_github_problems_have_clear_messages(studio, openai_mock):
    def preview():
        r = studio.post("/api/learning/github/preview", json={"url": "acme/demo"})
        return r.status_code, r.json()["error"]["code"], r.json()["error"]["message"]

    route = openai_mock.route(host="api.github.com")
    route.mock(return_value=Response(404))
    assert preview()[:2] == (404, "repo_not_found")
    route.mock(return_value=Response(403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(int(time.time()) + 1200)}))
    status, code, message = preview()
    assert (status, code) == (429, "github_rate_limited") and "20 minutes" in message
    route.mock(return_value=Response(302, headers={"location": "http://127.0.0.1:8000/api/health"}))
    assert preview()[0] == 503
    route.mock(return_value=Response(409))
    assert preview()[1] == "repo_empty"
    assert studio.post("/api/learning/github/preview", json={"url": "http://localhost/a/b"}).status_code == 422
    for _ in range(12):
        last = preview()
    assert last[:2] == (429, "rate_limited")
