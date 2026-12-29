"""Public GitHub repositories: link parsing, file filtering and downloads. Nothing is ever executed.

Only the owner, name and branch are taken from the user's link; every address is built here from the
configured GitHub hosts, and redirects are not followed, so a link can't point the server elsewhere.
"""

import re
import time
from dataclasses import dataclass
from pathlib import PurePosixPath
from urllib.parse import quote, unquote, urlsplit

import httpx

from app.core.errors import AppError, NotFoundError, RateLimitExceeded

_OWNER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9\-]{0,38})$")
_REPO = re.compile(r"^[A-Za-z0-9._\-]{1,100}$")
_REF = re.compile(r"^[A-Za-z0-9._\-/+@#]{1,250}$")

EXCLUDED_DIRS = {
    ".git", ".github", ".idea", ".vscode", ".vs", "node_modules", "bower_components", "vendor", "third_party", "dist", "build", "out", "target",
    "bin", "obj", "coverage", "htmlcov", "__pycache__", "venv", ".venv", "env", ".tox", ".nox", ".mypy_cache", ".pytest_cache", ".ruff_cache",
    ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", ".gradle", ".terraform", "site-packages", ".eggs", "Pods", "DerivedData", "__snapshots__",
}
LOCK_FILES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "pipfile.lock", "cargo.lock", "gemfile.lock", "composer.lock", "go.sum",
    "uv.lock", "bun.lock", "bun.lockb", "npm-shrinkwrap.json", "flake.lock", "packages.lock.json", ".terraform.lock.hcl", "pubspec.lock",
}
MARKDOWN_EXT = {".md", ".markdown", ".mdx"}
TEXT_EXT = {".txt", ".rst", ".adoc", ".asciidoc", ".org"}
CODE_EXT = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".vue", ".svelte", ".java", ".kt", ".kts", ".scala", ".groovy", ".go", ".rs", ".c", ".h",
    ".cc", ".cpp", ".hpp", ".cs", ".fs", ".rb", ".php", ".swift", ".m", ".dart", ".lua", ".r", ".jl", ".ex", ".exs", ".erl", ".hs", ".clj", ".pl",
    ".sh", ".bash", ".zsh", ".ps1", ".bat", ".sql", ".graphql", ".proto", ".tf", ".hcl", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".json",
    ".xml", ".html", ".css", ".scss", ".less", ".gradle", ".cmake", ".nix", ".bicep", ".rego",
}
CODE_NAMES = {"dockerfile", "containerfile", "makefile", "jenkinsfile", "vagrantfile", "procfile", "rakefile", "gemfile", "justfile", "caddyfile", "codeowners"}
TEXT_NAMES = {"readme", "license", "contributing", "changelog", "authors", "notice"}
_SECRET_FILE = re.compile(
    r"(?i)(?:^|/)(?:\.env(?:\..+)?|.+\.env|.+\.(?:pem|key|p12|pfx|jks|keystore|kdbx|tfstate|tfvars)|id_(?:rsa|dsa|ecdsa|ed25519)|\.npmrc|\.pypirc|\.netrc|\.htpasswd|credentials(?:\.\w+)?|secrets?\.(?:json|ya?ml|toml|ini))$"
)
_ENV_TEMPLATE = re.compile(r"(?i)\.env\.(?:example|sample|template|dist)$")
_GENERATED = re.compile(r"(?i)(?:\.min\.(?:js|css)|\.bundle\.js|\.map|\.pb\.go|_pb2(?:_grpc)?\.py|\.g\.dart|\.designer\.cs|\.generated\.\w+)$")
MAX_LISTED = 5000


@dataclass(frozen=True)
class RepoRef:
    owner: str
    name: str
    ref_path: str | None = None  # whatever follows /tree/ or /blob/: branch, perhaps with a folder


@dataclass(frozen=True)
class RepoFile:
    path: str
    size: int
    sha: str
    kind: str


@dataclass(frozen=True)
class RepoTree:
    owner: str
    name: str
    branch: str
    commit_sha: str
    description: str | None
    files: list[RepoFile]
    excluded: dict[str, int]
    truncated: bool
    folder: str | None = None

    @property
    def url(self) -> str:
        return f"https://github.com/{self.owner}/{self.name}"


def parse_repo_url(value: str) -> RepoRef:
    text = value.strip()
    invalid = AppError(
        "Enter a public GitHub repository link, like https://github.com/owner/repository.", code="invalid_repo_url", status_code=422
    )
    if re.fullmatch(r"[A-Za-z0-9\-]+/[A-Za-z0-9._\-]+", text):
        text = f"https://github.com/{text}"
    elif re.match(r"(?:www\.)?github\.com/", text, re.I):
        text = f"https://{text}"
    try:
        url = urlsplit(text)
        port = url.port
    except ValueError:
        raise invalid from None
    if url.scheme not in ("https", "http") or (url.hostname or "").lower() not in ("github.com", "www.github.com") or port or url.username or url.password:
        raise invalid
    parts = [unquote(p) for p in url.path.split("/") if p]
    if len(parts) < 2:
        raise invalid
    owner, name = parts[0], parts[1].removesuffix(".git")
    if not _OWNER.match(owner) or not _REPO.match(name) or name in (".", ".."):
        raise invalid
    ref_path = None
    if len(parts) > 3 and parts[2] in ("tree", "blob"):
        ref_path = "/".join(parts[3:])
        if not _REF.match(ref_path) or ".." in ref_path:
            raise invalid
    return RepoRef(owner, name, ref_path)


def classify(path: str, size: int, max_bytes: int) -> tuple[str | None, str | None]:
    """(kind, None) for a file worth studying, or (None, reason) for one that is left out."""
    p = PurePosixPath(path)
    name = p.name.lower()
    if any(part in EXCLUDED_DIRS or part.endswith(".egg-info") for part in p.parts[:-1]):
        return None, "files in dependency, build output and tool folders"
    if _SECRET_FILE.search(path) and not _ENV_TEMPLATE.search(path):
        return None, "files that may hold secrets"
    if name in LOCK_FILES:
        return None, "lock files"
    if _GENERATED.search(path):
        return None, "generated files"
    ext = p.suffix.lower()
    if ext in MARKDOWN_EXT:
        kind = "markdown"
    elif ext in TEXT_EXT or name in TEXT_NAMES:
        kind = "text"
    elif ext in CODE_EXT or name in CODE_NAMES or name.startswith("dockerfile.") or _ENV_TEMPLATE.search(path):
        kind = "code"
    else:
        return None, "pictures, data and other file types"
    if size > max_bytes:
        return None, "files over the size limit"
    if size == 0:
        return None, "empty files"
    return kind, None


def suggested_paths(files: list[RepoFile], limit: int, folder: str | None = None) -> list[str]:
    """A sensible starting selection: documentation first, then source code; tests and data left unticked."""
    if folder:
        files = [f for f in files if f.path == folder or f.path.startswith(folder.rstrip("/") + "/")]

    def rank(f: RepoFile):
        lower = f.path.lower()
        readme = PurePosixPath(lower).name.startswith("readme")
        return (0 if readme and "/" not in f.path else 1 if readme else 2 if f.kind == "markdown" else 3, f.path.count("/"), lower)

    def wanted(f: RepoFile) -> bool:
        parts = f.path.lower().split("/")
        if any(p in ("test", "tests", "__tests__", "spec", "fixtures", "testdata", "migrations", "locales", "i18n") for p in parts[:-1]):
            return False
        return f.kind == "markdown" or not parts[-1].endswith((".json", ".xml", ".css", ".scss", ".less"))

    # Leave room for the user to add files, and keep the first indexing small.
    return [f.path for f in sorted((f for f in files if wanted(f)), key=rank)[: min(limit, 150)]]


class GitHubClient:
    def __init__(self, *, api_base: str, raw_base: str, max_file_bytes: int, transport: httpx.AsyncBaseTransport | None = None):
        self._api = api_base.rstrip("/")
        self._raw = raw_base.rstrip("/")
        self._max = max_file_bytes
        self._transport = transport
        self._trees: dict[tuple[str, str, str], tuple[float, RepoTree]] = {}

    def http(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            timeout=httpx.Timeout(30, connect=10),
            headers={"User-Agent": "learning-studio", "X-GitHub-Api-Version": "2022-11-28"},
            follow_redirects=False,
            transport=self._transport,
        )

    async def _get(self, client: httpx.AsyncClient, path: str, **params) -> dict:
        url = f"{self._api}{path}"
        for _ in range(2):
            try:
                r = await client.get(url, params=params or None, headers={"Accept": "application/vnd.github+json"})
            except httpx.HTTPError as exc:
                raise AppError("Could not reach GitHub. Check your internet connection.", code="github_unavailable", status_code=503) from exc
            # A renamed repository answers with a redirect; follow it once, and only within GitHub's API.
            location = r.headers.get("location", "")
            if r.status_code in (301, 302, 307, 308) and location.startswith(self._api + "/"):
                url = location
                continue
            break
        if r.status_code in (403, 429):
            if r.headers.get("x-ratelimit-remaining") == "0" or r.status_code == 429:
                reset = r.headers.get("x-ratelimit-reset", "")
                wait = max(1, round((int(reset) - time.time()) / 60)) if reset.isdigit() else 60
                raise RateLimitExceeded(
                    f"GitHub's hourly limit for this network is used up. Try again in about {wait} minutes.", code="github_rate_limited"
                )
            raise AppError("GitHub refused access to this repository.", code="github_forbidden", status_code=400)
        if r.status_code in (404, 422, 451):
            raise NotFoundError(
                "This repository or branch wasn't found. Check the link. Private repositories aren't supported yet.", code="repo_not_found"
            )
        if r.status_code == 409:
            raise AppError("This repository is empty.", code="repo_empty", status_code=422)
        if not r.is_success:
            raise AppError("GitHub is not answering properly right now. Please try again shortly.", code="github_unavailable", status_code=503)
        return r.json()

    async def tree(self, ref: RepoRef, *, branch: str | None = None, commit_sha: str | None = None) -> RepoTree:
        """The repository's files at a branch (its latest commit) or at an exact commit."""
        if commit_sha:
            cached = self._trees.get((ref.owner.lower(), ref.name.lower(), commit_sha))
            if cached and time.monotonic() - cached[0] < 900:
                return cached[1]
        async with self.http() as client:
            base = f"/repos/{ref.owner}/{ref.name}"
            repo = await self._get(client, base)
            owner = (repo.get("owner") or {}).get("login") or ref.owner
            name = repo.get("name") or ref.name
            folder = None
            if commit_sha:
                branch = branch or repo["default_branch"]
                commit = await self._get(client, f"{base}/commits/{quote(commit_sha, safe='')}")
            elif branch or not ref.ref_path:
                branch = branch or repo["default_branch"]
                commit = await self._get(client, f"{base}/commits/{quote(branch, safe='')}")
            else:
                # /tree/<branch>/<folder>: branch names may contain slashes, so try the first part, then everything.
                first, _, rest = ref.ref_path.partition("/")
                try:
                    commit, branch, folder = await self._get(client, f"{base}/commits/{quote(first, safe='')}"), first, rest or None
                except NotFoundError:
                    if not rest:
                        raise
                    commit, branch = await self._get(client, f"{base}/commits/{quote(ref.ref_path, safe='')}"), ref.ref_path
            data = await self._get(client, f"{base}/git/trees/{commit['commit']['tree']['sha']}", recursive="1")
        files: list[RepoFile] = []
        excluded: dict[str, int] = {}
        for item in data.get("tree") or []:
            if item.get("type") != "blob" or item.get("mode") == "120000":  # folders, submodules, symbolic links
                continue
            path, size = str(item.get("path", "")), int(item.get("size") or 0)
            kind, reason = classify(path, size, self._max)
            if kind is None:
                excluded[reason or "other"] = excluded.get(reason or "other", 0) + 1
            elif len(path) <= 600:
                files.append(RepoFile(path, size, str(item["sha"]), kind))
        tree = RepoTree(
            owner=owner, name=name, branch=branch, commit_sha=commit["sha"], description=(repo.get("description") or None),
            files=files[:MAX_LISTED], excluded=excluded, truncated=bool(data.get("truncated")) or len(files) > MAX_LISTED, folder=folder,
        )
        if len(self._trees) > 20:
            self._trees.clear()
        self._trees[(ref.owner.lower(), ref.name.lower(), tree.commit_sha)] = (time.monotonic(), tree)
        return tree

    async def file(self, client: httpx.AsyncClient, tree: RepoTree, path: str) -> bytes:
        """One file at the tree's commit. These downloads don't count towards GitHub's hourly API limit."""
        url = f"{self._raw}/{tree.owner}/{tree.name}/{tree.commit_sha}/{quote(path)}"
        try:
            async with client.stream("GET", url) as r:
                if r.status_code != 200:
                    raise AppError(f"GitHub answered with status {r.status_code}", code="github_file_failed")
                data = bytearray()
                async for part in r.aiter_bytes():
                    data += part
                    if len(data) > self._max:
                        raise AppError("the file is larger than the limit", code="github_file_failed")
                return bytes(data)
        except httpx.HTTPError as exc:
            raise AppError("GitHub could not be reached", code="github_file_failed") from exc
