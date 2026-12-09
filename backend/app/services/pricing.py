"""Configurable price table for ESTIMATED usage cost.

These are estimates calculated from token counts reported by the provider.
They are not your bill: check your provider's usage dashboard for actual charges.
Prices are USD per 1M tokens (or per minute for transcription).
"""

from dataclasses import dataclass

PRICE_TABLE_VERSION = "2026-12-08"


@dataclass(frozen=True)
class RealtimePrice:
    audio_in: float
    audio_cached_in: float
    audio_out: float
    text_in: float
    text_cached_in: float
    text_out: float
    source: str


# Verified against https://developers.openai.com/api/docs/pricing on 2026-12-08.
REALTIME_PRICES: dict[str, RealtimePrice] = {
    "gpt-realtime-2.1": RealtimePrice(32.00, 0.40, 64.00, 4.00, 0.40, 24.00, "OpenAI pricing page, 2026-12-08"),
    "gpt-realtime-2.1-mini": RealtimePrice(10.00, 0.30, 20.00, 0.60, 0.06, 2.40, "OpenAI pricing page, 2026-12-08"),
    # Gemini Live: no cached-input discount. Paid tier; the free tier is free of charge.
    "gemini-4-live": RealtimePrice(3.00, 3.00, 12.00, 0.75, 0.75, 4.50, "Google AI Studio model page, 2026-12-08"),
    "gemini-3.8-live": RealtimePrice(3.00, 3.00, 12.00, 0.75, 0.75, 4.50, "Google AI Studio (same as 4 Live), 2026-12-08"),
}

# Per-minute transcription prices. Only listed when known.
TRANSCRIPTION_PRICES_PER_MIN: dict[str, tuple[float, str]] = {
    "gpt-live-transcribe": (0.017, "OpenAI pricing page, 2026-12-08"),
    "gpt-transcribe": (0.0045, "Reported from OpenAI pricing, Aug 2026 (not re-verified)"),
}


@dataclass(frozen=True)
class TextPrice:
    text_in: float
    text_cached_in: float
    text_out: float
    source: str


# Verified against https://developers.openai.com/api/docs/pricing on 2026-12-08.
TEXT_PRICES: dict[str, TextPrice] = {
    "gpt-6.1-terra": TextPrice(0.50, 0.025, 2.50, "OpenAI pricing page, 2026-12-08"),
    "gpt-6-luna": TextPrice(0.05, 0.005, 0.25, "OpenAI pricing page, 2026-12-08"),
    "gpt-6.2-sol": TextPrice(2.00, 0.10, 10.00, "OpenAI pricing page, 2026-12-08"),
    "gemini-3.5-flash-lite": TextPrice(0.30, 0.03, 2.50, "Gemini pricing (third-party summary), 2026-12-08"),
    "gemini-2.5-flash-lite": TextPrice(0.10, 0.01, 0.40, "Gemini pricing (third-party summary), 2026-12-08"),
    # Introductory price until 31 Dec 2026; $1.50 / $7.50 from 1 Jan 2027.
    "gemini-3.8-flash": TextPrice(0.75, 0.075, 3.75, "Gemini pricing (third-party summary), 2026-12-08"),
}


def estimate_text_cost(model: str, *, input_tokens: int, cached_input_tokens: int, output_tokens: int) -> float | None:
    price = TEXT_PRICES.get(model)
    if price is None:
        return None
    cached = min(cached_input_tokens, input_tokens)
    cost = ((input_tokens - cached) * price.text_in + cached * price.text_cached_in + output_tokens * price.text_out) / 1_000_000
    return round(cost, 6)


def estimate_realtime_cost(
    model: str,
    *,
    input_text: int,
    input_audio: int,
    input_cached: int,
    output_text: int,
    output_audio: int,
) -> float | None:
    price = REALTIME_PRICES.get(model)
    if price is None:
        return None
    # Cached tokens are reported as part of input; attribute them to audio first
    # (most cached tokens in a voice session are audio), never more than the total.
    cached_audio = min(input_cached, input_audio)
    cached_text = min(input_cached - cached_audio, input_text)
    cost = (
        (input_audio - cached_audio) * price.audio_in
        + cached_audio * price.audio_cached_in
        + (input_text - cached_text) * price.text_in
        + cached_text * price.text_cached_in
        + output_audio * price.audio_out
        + output_text * price.text_out
    ) / 1_000_000
    return round(cost, 6)


def estimate_transcription_cost(model: str, seconds: float) -> float | None:
    entry = TRANSCRIPTION_PRICES_PER_MIN.get(model)
    if entry is None:
        return None
    return round(entry[0] * seconds / 60, 6)


def price_table_for_display() -> dict:
    return {
        "version": PRICE_TABLE_VERSION,
        "note": "Estimates only, based on token counts reported during the session. Check your provider dashboard for actual charges.",
        "realtime": {m: p.__dict__ for m, p in REALTIME_PRICES.items()},
        "transcription_per_minute": {m: {"usd": v[0], "source": v[1]} for m, v in TRANSCRIPTION_PRICES_PER_MIN.items()},
        "text": {m: p.__dict__ for m, p in TEXT_PRICES.items()},
    }
