"""Gemini text generation (structured JSON), short-recording transcription and TTS."""

import base64
import json
import logging

import httpx

from app.ai_providers.base import Effort, EmbeddingResult, ProviderBadRequest, ProviderError, ProviderUnavailable, SpokenText, StructuredResult, TextAIProvider, Transcription
from app.ai_providers.wav import pcm16_to_wav
from app.ai_providers.gemini.provider import BUILTIN_TRANSCRIPTION, GEMINI_INFO, PROVIDER_ID, gemini_client, raise_for_status, send

log = logging.getLogger("app.providers.gemini.text")

FILE_TRANSCRIPTION_MODEL = "gemini-3.5-flash-lite"
SPEECH_MODEL = GEMINI_INFO.speech_model


class GeminiTextProvider(TextAIProvider):
    speech_media_type = "audio/wav"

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
        self._no_thinking_level: set[str] = set()  # models that refused the setting while the app runs

    def _client(self, api_key: str, timeout: httpx.Timeout | None = None) -> httpx.AsyncClient:
        return gemini_client(self._api_base, api_key, timeout or self._timeout, self._transport)

    async def generate_json(
        self, api_key: str, *, model: str, system: str, user: str, schema_name: str, schema: dict, max_output_tokens: int = 8000,
        context: str = "", effort: Effort = "low",
    ) -> StructuredResult:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseJsonSchema": schema,
                "maxOutputTokens": max_output_tokens,
                "temperature": 0.2,
            },
        }
        # Thinking is billed as output. (Gemini caches repeated prompts by itself, without a fee.)
        if model.startswith("gemini-3") and model not in self._no_thinking_level:
            body["generationConfig"]["thinkingConfig"] = {"thinkingLevel": "minimal" if effort == "none" else "low"}
        async with self._client(api_key, self._analysis_timeout) as client:
            path = f"/models/{model}:generateContent"
            response = await send(client, "POST", path, max_retries=self._max_retries, json=body, resend_after_timeout=False)
            if response.status_code == 400 and "thinking" in response.text.lower() and body["generationConfig"].pop("thinkingConfig", None):
                self._no_thinking_level.add(model)
                response = await send(client, "POST", path, max_retries=self._max_retries, json=body, resend_after_timeout=False)
            raise_for_status(response, context=context or f"running {schema_name.replace('_', ' ')}")
        data = response.json()
        usage = data.get("usageMetadata") or {}

        def result(parsed: dict) -> StructuredResult:
            return StructuredResult(
                data=parsed,
                model=data.get("modelVersion", model),
                input_tokens=int(usage.get("promptTokenCount") or 0),
                cached_input_tokens=int(usage.get("cachedContentTokenCount") or 0),
                # Thinking tokens are billed as output.
                output_tokens=int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0),
            )

        def failed(exc: ProviderError) -> ProviderError:
            exc.usage = result({})  # the call ran, so it was probably billed
            return exc

        text, finish = _candidate_text(data)
        if finish in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION") or (data.get("promptFeedback") or {}).get("blockReason"):
            raise failed(ProviderBadRequest("Gemini declined to process this text.", provider=PROVIDER_ID))
        if finish == "MAX_TOKENS":
            raise failed(ProviderUnavailable("The response was cut short (max_output_tokens). Please try again.", provider=PROVIDER_ID))
        try:
            parsed = json.loads(text)
        except (TypeError, ValueError) as exc:
            raise failed(ProviderUnavailable("Gemini's response was not valid JSON. Please try again.", provider=PROVIDER_ID)) from exc
        return result(parsed)

    async def embed(self, api_key: str, *, model: str, texts: list[str], dimensions: int, purpose: str = "document") -> EmbeddingResult:
        """Search vectors for the AI Learning Studio."""
        task = "RETRIEVAL_QUERY" if purpose == "query" else "RETRIEVAL_DOCUMENT"
        requests = [
            {"model": f"models/{model}", "content": {"parts": [{"text": t}]}, "taskType": task, "outputDimensionality": dimensions} for t in texts
        ]
        async with self._client(api_key, self._analysis_timeout) as client:
            response = await send(
                client, "POST", f"/models/{model}:batchEmbedContents", max_retries=self._max_retries, json={"requests": requests},
                resend_after_timeout=False,
            )
            raise_for_status(response, context="indexing your material")
        data = response.json()
        rows = data.get("embeddings") or []
        if len(rows) != len(texts):
            raise ProviderUnavailable("Gemini returned an incomplete index. Please try again.", provider=PROVIDER_ID)
        tokens = (data.get("usageMetadata") or {}).get("promptTokenCount")
        return EmbeddingResult([r.get("values") or [] for r in rows], model, int(tokens) if tokens is not None else None)

    async def transcribe(
        self, api_key: str, *, audio: bytes, filename: str, content_type: str, model: str, language: str = "en", prompt: str | None = None,
        keywords: tuple[str, ...] = (), max_output_tokens: int = 400,
    ) -> Transcription:
        use_model = FILE_TRANSCRIPTION_MODEL if model in ("", BUILTIN_TRANSCRIPTION) else model
        instruction = (
            "Transcribe this English speech exactly as spoken, word for word. Keep grammar mistakes, repeated words and "
            "fillers. Do not correct, translate or add anything. Reply with the transcript only. "
            "If nothing intelligible is said, reply with an empty string."
        )
        if prompt:
            instruction += f" Context: {prompt}"
        if keywords:
            instruction += " Terms that may be spoken (write them only where you hear them): " + ", ".join(" ".join(k.split()) for k in keywords) + "."
        body = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": instruction},
                        {"inlineData": {"mimeType": content_type, "data": base64.b64encode(audio).decode()}},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0, "maxOutputTokens": max_output_tokens},
        }
        async with self._client(api_key) as client:
            response = await send(client, "POST", f"/models/{use_model}:generateContent", max_retries=self._max_retries, json=body, resend_after_timeout=False)
            raise_for_status(response, context="transcribing your recording")
        data = response.json()
        text, finish = _candidate_text(data)
        if finish == "MAX_TOKENS":
            raise ProviderUnavailable("The transcript was cut short. Record a shorter part and try again.", provider=PROVIDER_ID)
        usage = data.get("usageMetadata") or {}
        by_kind = {d.get("modality"): int(d.get("tokenCount") or 0) for d in usage.get("promptTokensDetails") or []}
        audio_tokens = by_kind.get("AUDIO")
        total = usage.get("promptTokenCount")
        # Without the split, the total can't be shown as text tokens.
        return Transcription(
            text.strip().strip('"').strip(), use_model, audio_tokens=audio_tokens,
            input_tokens=int(total) - audio_tokens if total is not None and audio_tokens is not None else None,
            output_tokens=int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0) if usage else None,
        )

    async def read_aloud(self, api_key: str, *, text: str, voice: str, instructions: str) -> SpokenText:
        return SpokenText(await self.synthesize_speech(api_key, text=text, voice=voice, instructions=instructions), self.speech_media_type, SPEECH_MODEL)

    async def synthesize_speech(self, api_key: str, *, text: str, voice: str, instructions: str | None = None) -> bytes:
        part: dict = {"text": text}
        if instructions:
            part["speech_metadata"] = {"style": instructions[:200]}
        body = {
            "contents": [{"role": "user", "parts": [part]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"voice": voice}}},
        }
        async with self._client(api_key) as client:
            response = await send(client, "POST", f"/models/{SPEECH_MODEL}:generateContent", max_retries=self._max_retries, json=body, resend_after_timeout=False)
            if response.status_code == 400:
                # Older request shape (prebuiltVoiceConfig, style in the prompt).
                legacy = {
                    "contents": [{"role": "user", "parts": [{"text": f"{instructions}: {text}" if instructions else text}]}],
                    "generationConfig": {
                        "responseModalities": ["AUDIO"],
                        "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
                    },
                }
                response = await send(client, "POST", f"/models/{SPEECH_MODEL}:generateContent", max_retries=self._max_retries, json=legacy, resend_after_timeout=False)
            raise_for_status(response, context="creating the audio")
        data = response.json()
        for cand in data.get("candidates") or []:
            for p in (cand.get("content") or {}).get("parts") or []:
                inline = p.get("inlineData") or p.get("inline_data")
                if inline and inline.get("data"):
                    raw = base64.b64decode(inline["data"])
                    return raw if raw[:4] == b"RIFF" else pcm16_to_wav(raw, 24000)
        raise ProviderUnavailable("Gemini returned no audio.", provider=PROVIDER_ID)


def _candidate_text(data: dict) -> tuple[str, str | None]:
    candidates = data.get("candidates") or []
    if not candidates:
        return "", None
    cand = candidates[0]
    parts = (cand.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    return text, cand.get("finishReason")
