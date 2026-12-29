"""OpenAI text and file transcription (Phase 2 coaching features).

There is no text-to-speech here: OpenAI ends its speech models on 6 January 2027, so the browser reads sentences aloud.

Uses the Responses API with strict structured outputs so analysis results are
always valid JSON matching our schema.
"""

import json
import logging
import re

import httpx

from app.ai_providers.base import (
    Effort,
    EmbeddingResult,
    ProviderBadRequest,
    ProviderError,
    ProviderUnavailable,
    SpokenText,
    StructuredResult,
    TextAIProvider,
    Transcription,
)
from app.ai_providers.openai.provider import OPENAI_INFO, PROVIDER_ID, TRANSCRIPTION_MODEL, OpenAIRealtimeProvider
from app.ai_providers.openai.reader import read_with_realtime
from app.core.http import request_with_retry

log = logging.getLogger("app.providers.openai.text")

# By default OpenAI stores every long prompt in its cache and charges 25% extra for that. Almost all prompts here
# (one transcript, one set of passages) are sent once, and the instructions alone are shorter than the 1,024 tokens
# a cache entry needs. "explicit" without a breakpoint stores nothing. Repeated work is avoided by saving results.
NO_AUTOMATIC_CACHE = {"prompt_cache_options": {"mode": "explicit"}}


class OpenAITextProvider(TextAIProvider):
    def __init__(
        self,
        *,
        api_base: str,
        timeout_seconds: float,
        max_retries: int,
        analysis_timeout_seconds: float = 120.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self._api_base = api_base.rstrip("/")
        self._timeout = httpx.Timeout(timeout_seconds, connect=min(10.0, timeout_seconds))
        self._analysis_timeout = httpx.Timeout(analysis_timeout_seconds, connect=10.0)
        self._max_retries = max_retries
        self._transport = transport
        # Request options a model turned out not to accept, found while the app runs.
        self._unsupported: dict[str, list[str]] = {}

    def _client(self, api_key: str, timeout: httpx.Timeout | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._api_base,
            timeout=timeout or self._timeout,
            headers={"Authorization": f"Bearer {api_key}"},
            transport=self._transport,
        )

    async def _send(self, client: httpx.AsyncClient, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            return await request_with_retry(client, method, url, max_retries=self._max_retries, **kwargs)
        except httpx.TimeoutException as exc:
            raise ProviderUnavailable("OpenAI did not respond in time. Please try again.", provider=PROVIDER_ID) from exc
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("Could not reach OpenAI. Check your internet connection.", provider=PROVIDER_ID) from exc

    # ---- structured analysis -------------------------------------------
    async def generate_json(
        self,
        api_key: str,
        *,
        model: str,
        system: str,
        user: str,
        schema_name: str,
        schema: dict,
        max_output_tokens: int = 8000,
        context: str = "analysing the session",
        effort: Effort = "low",
    ) -> StructuredResult:
        body = {
            "model": model,
            "input": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            **NO_AUTOMATIC_CACHE,
            "text": {"format": {"type": "json_schema", "name": schema_name, "schema": schema, "strict": True}},
            "max_output_tokens": max_output_tokens,
            "reasoning": {"effort": effort},
            "store": False,
        }
        return await self._structured(api_key, body, context=context)

    async def search_web(
        self, api_key: str, *, model: str, system: str, user: str, schema_name: str, schema: dict, max_output_tokens: int = 4000, context: str = "searching the web"
    ) -> StructuredResult:
        body = {
            "model": model,
            "input": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "tools": [{"type": "web_search", "search_context_size": "low"}],
            "tool_choice": "required",
            "max_tool_calls": 3,
            # The addresses the search really returned, to check the answer against.
            "include": ["web_search_call.action.sources"],
            "text": {"format": {"type": "json_schema", "name": schema_name, "schema": schema, "strict": True}},
            "max_output_tokens": max_output_tokens,
            "reasoning": {"effort": "low"},
            "store": False,
            **NO_AUTOMATIC_CACHE,
        }
        return await self._structured(api_key, body, context=context)

    async def _structured(self, api_key: str, body: dict, *, context: str) -> StructuredResult:
        model = body["model"]
        for option in self._unsupported.get(model, ()):
            _simplify(body, option)
        async with self._client(api_key, self._analysis_timeout) as client:
            response = await self._send(client, "POST", "/responses", json=body, resend_after_timeout=False)
            while response.status_code == 400 and (option := _rejected_option(body, response.text)):
                # Models differ in the options they accept. Drop the one this model refused (a refused call
                # isn't billed) and remember it, so later calls are right the first time.
                _simplify(body, option)
                self._unsupported.setdefault(model, []).append(option)
                log.info("model option not supported", extra={"model": model, "option": option})
                response = await self._send(client, "POST", "/responses", json=body, resend_after_timeout=False)
            OpenAIRealtimeProvider._raise_for_status(response, context=context)
        data = response.json()
        usage = data.get("usage") or {}
        details = usage.get("input_tokens_details") or {}
        searches, urls = _web_activity(data)

        def result(parsed: dict) -> StructuredResult:
            return StructuredResult(
                data=parsed,
                model=data.get("model", body["model"]),
                input_tokens=int(usage.get("input_tokens") or 0),
                cached_input_tokens=int(details.get("cached_tokens") or 0),
                cache_write_tokens=int(details.get("cache_write_tokens") or 0),
                output_tokens=int(usage.get("output_tokens") or 0),
                web_searches=searches,
                web_urls=urls,
            )

        def failed(exc: ProviderError) -> ProviderError:
            exc.usage = result({})  # the call ran, so it was probably billed
            return exc

        text, refusal = _extract_output_text(data)
        if refusal:
            raise failed(ProviderBadRequest(f"The model declined while {context}: {refusal[:200]}", provider=PROVIDER_ID))
        if data.get("status") == "incomplete":
            reason = (data.get("incomplete_details") or {}).get("reason", "unknown")
            raise failed(ProviderUnavailable(f"The analysis was cut short ({reason}). Please try again.", provider=PROVIDER_ID))
        try:
            parsed = json.loads(text)
        except (TypeError, ValueError) as exc:
            raise failed(ProviderUnavailable("The analysis response was not valid JSON. Please try again.", provider=PROVIDER_ID)) from exc
        return result(parsed)

    # ---- search vectors (AI Learning Studio) ----------------------------
    async def embed(self, api_key: str, *, model: str, texts: list[str], dimensions: int, purpose: str = "document") -> EmbeddingResult:
        body = {"model": model, "input": texts, "dimensions": dimensions, "encoding_format": "float"}
        async with self._client(api_key, self._analysis_timeout) as client:
            response = await self._send(client, "POST", "/embeddings", json=body, resend_after_timeout=False)
            OpenAIRealtimeProvider._raise_for_status(response, context="indexing your material")
        data = response.json()
        rows = sorted(data.get("data") or [], key=lambda r: r.get("index", 0))
        if len(rows) != len(texts):
            raise ProviderUnavailable("OpenAI returned an incomplete index. Please try again.", provider=PROVIDER_ID)
        tokens = (data.get("usage") or {}).get("prompt_tokens")
        return EmbeddingResult([r["embedding"] for r in rows], data.get("model", model), int(tokens) if tokens is not None else None)

    # ---- short recordings -> text --------------------------------------
    async def transcribe(
        self, api_key: str, *, audio: bytes, filename: str, content_type: str, model: str, language: str = "en", prompt: str | None = None,
        keywords: tuple[str, ...] = (), max_output_tokens: int = 400,
    ) -> Transcription:
        full: dict = {"model": model, "languages[]": [language], "response_format": "json"}
        if prompt:
            full["prompt"] = prompt
        if words := [w for w in (re.sub(r"[<>\r\n]", " ", k).strip() for k in keywords) if w]:
            full["keywords[]"] = words
        # If OpenAI doesn't accept the model or an option for files, the simplest request still works.
        simple = {"model": TRANSCRIPTION_MODEL, "response_format": "json"}
        async with self._client(api_key) as client:
            for data in (full, simple):
                response = await self._send(
                    client, "POST", "/audio/transcriptions", data=data, files={"file": (filename, audio, content_type)},
                    resend_after_timeout=False,
                )
                if response.status_code == 400 and data is full:
                    log.warning("transcription options rejected, sending the simplest request", extra={"model": model})
                    continue
                OpenAIRealtimeProvider._raise_for_status(response, context="transcribing your recording")
                break
        body = response.json()
        usage = body.get("usage") or {}
        text = str(body.get("text", "")).strip()
        if usage.get("type") == "tokens":
            audio_tokens = (usage.get("input_token_details") or {}).get("audio_tokens")
            total = int(usage.get("input_tokens") or 0)
            return Transcription(text, data["model"], audio_tokens=audio_tokens, input_tokens=total - int(audio_tokens or 0), output_tokens=usage.get("output_tokens"))
        return Transcription(text, data["model"], seconds=usage.get("seconds"))

    async def read_aloud(self, api_key: str, *, text: str, voice: str, instructions: str) -> SpokenText:
        return await read_with_realtime(
            self._api_base, api_key, model=OPENAI_INFO.default_realtime_model, text=text, voice=voice, instructions=instructions, provider=PROVIDER_ID
        )


def _rejected_option(body: dict, error: str) -> str | None:
    """Which optional setting of the request the error message is about."""
    error = error.lower()
    if "prompt_cache" in error and "prompt_cache_options" in body:
        return "prompt_cache"
    if "reasoning" in error and "reasoning" in body:
        return "no_reasoning" if body["reasoning"]["effort"] == "none" else "reasoning"
    return None


def _simplify(body: dict, option: str) -> None:
    if option == "prompt_cache":
        body.pop("prompt_cache_options", None)
    elif option == "no_reasoning" and body.get("reasoning") == {"effort": "none"}:
        body["reasoning"] = {"effort": "low"}
    elif option == "reasoning":
        body.pop("reasoning", None)


def _web_activity(data: dict) -> tuple[int, tuple[str, ...]]:
    """(number of billed searches, addresses the web search returned, opened or cited)."""
    searches = 0
    urls: dict[str, None] = {}
    for item in data.get("output") or []:
        if item.get("type") == "web_search_call":
            action = item.get("action") or {}
            searches += action.get("type", "search") == "search"
            found = [action.get("url"), *(s.get("url") for s in action.get("sources") or [])]
        elif item.get("type") == "message":
            found = [a.get("url") for c in item.get("content") or [] for a in c.get("annotations") or [] if a.get("type") == "url_citation"]
        else:
            continue
        urls.update(dict.fromkeys(u for u in found if isinstance(u, str)))
    return searches, tuple(urls)


def _extract_output_text(data: dict) -> tuple[str, str | None]:
    if isinstance(data.get("output_text"), str):
        return data["output_text"], None
    parts: list[str] = []
    refusal = None
    for item in data.get("output") or []:
        if item.get("type") != "message":
            continue
        for content in item.get("content") or []:
            if content.get("type") == "output_text":
                parts.append(content.get("text", ""))
            elif content.get("type") == "refusal":
                refusal = content.get("refusal", "refused")
    return "".join(parts), refusal
