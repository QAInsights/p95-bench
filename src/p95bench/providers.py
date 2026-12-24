"""Direct provider APIs and explicit per-million-token pricing."""

import copy
import hashlib
import json
import os
import time
import urllib.parse
import urllib.request
from dataclasses import InitVar, dataclass, field, replace
from datetime import UTC, datetime
from http.client import HTTPException
from typing import Protocol
from urllib.error import HTTPError, URLError

DEFAULT_OUTPUT_TOKENS = 128_000
OUTPUT_LIMIT_FIELDS = ("max_tokens", "max_completion_tokens", "maxOutputTokens")


@dataclass
class Response:
    text: str
    input_tokens: int
    output_tokens: int
    cached_tokens: int = 0
    latency_seconds: float = 0
    cache_write_tokens: int = field(default=0, kw_only=True)
    replay_content: InitVar[object] = field(default=None, kw_only=True)
    replay_message: InitVar[object] = field(default=None, kw_only=True)

    def __post_init__(self, replay_content, replay_message):
        if replay_content is not None:
            self._conversation_content = replay_content
        if replay_message is not None:
            self._conversation_message = replay_message

    @property
    def conversation_content(self):
        return getattr(self, "_conversation_content", self.text)

    @property
    def conversation_message(self):
        return getattr(self, "_conversation_message",
                       {"role": "assistant", "content": self.conversation_content})


class Provider(Protocol):
    def send(self, model: str, messages: list[dict[str, str]]) -> Response: ...


class ProviderUnavailable(RuntimeError):
    pass


class ProviderInputError(ValueError):
    pass


class StreamInterrupted(ConnectionError):
    pass


class SpendLimitExceeded(RuntimeError):
    pass


@dataclass
class GeminiResponse(Response):
    thinking_tokens: int = 0
    finish_reason: str = ""

    @property
    def thinking_exhausted(self):
        return not self.text.strip() and self.thinking_tokens > 0 and self.finish_reason == "MAX_TOKENS"


@dataclass
class MuseResponse(Response):
    reasoning_tokens: int = 0
    finish_reason: str = ""

    @property
    def thinking_exhausted(self):
        return not self.text.strip() and self.reasoning_tokens > 0 and self.finish_reason == "length"


@dataclass
class DeepSeekResponse(Response):
    reasoning_tokens: int = 0
    finish_reason: str = ""

    @property
    def thinking_exhausted(self):
        return not self.text.strip() and self.reasoning_tokens > 0 and self.finish_reason == "length"


@dataclass
class AnthropicResponse(Response):
    finish_reason: str = ""

    @property
    def thinking_exhausted(self):
        return not self.text.strip() and self.finish_reason == "max_tokens"


@dataclass(frozen=True)
class Price:
    input: float
    cached: float
    output: float

    @property
    def input_upper_bound(self):
        return self.input

    @property
    def output_upper_bound(self):
        return self.output

    def cost(self, response: Response) -> float:
        cached = max(0, min(response.cached_tokens, response.input_tokens))
        return ((response.input_tokens - cached) * self.input
                + cached * self.cached
                + response.output_tokens * self.output) / 1_000_000


@dataclass(frozen=True)
class CacheWritePrice(Price):
    cache_write: float

    @property
    def input_upper_bound(self):
        return max(self.input, self.cache_write)

    def cost(self, response: Response) -> float:
        # Total input already charges cache writes at the base rate; replace that portion
        # with the provider's total cache-write rate rather than adding a second charge.
        cached = max(0, min(response.cached_tokens, response.input_tokens))
        cache_write = max(0, min(response.cache_write_tokens, response.input_tokens - cached))
        return (super().cost(response)
                + cache_write * (self.cache_write - self.input) / 1_000_000)


AnthropicPrice = CacheWritePrice


@dataclass(frozen=True)
class TieredCacheWritePrice(CacheWritePrice):
    long_input: float
    long_cached: float
    long_output: float
    long_cache_write: float
    long_context_threshold: int

    @property
    def input_upper_bound(self):
        return max(self.input, self.cache_write, self.long_input, self.long_cache_write)

    @property
    def output_upper_bound(self):
        return max(self.output, self.long_output)

    def cost(self, response: Response) -> float:
        if response.input_tokens <= self.long_context_threshold:
            return super().cost(response)
        cached = max(0, min(response.cached_tokens, response.input_tokens))
        cache_write = max(0, min(response.cache_write_tokens, response.input_tokens - cached))
        ordinary = response.input_tokens - cached - cache_write
        return (ordinary * self.long_input + cached * self.long_cached
                + cache_write * self.long_cache_write
                + response.output_tokens * self.long_output) / 1_000_000


@dataclass(frozen=True)
class ProviderConfig:
    base_url: str
    key_env: str
    prices: dict[str, Price]
    temperature: float | None = 0
    extra: dict = field(default_factory=dict)
    timeout_seconds: float = 600
    max_retries: int = 0
    cost_note: str | None = None
    pricing_source: str | None = None
    transport_retries: int = 2
    reasoning_mode: str = "provider-default"
    model_output_limits: dict[str, int] = field(default_factory=dict)
    output_limit_field: str = "max_tokens"
    model_reasoning_modes: dict[str, str] = field(default_factory=dict)
    model_extra: dict[str, dict] = field(default_factory=dict)

    def __post_init__(self):
        for model, overrides in self.model_extra.items():
            reserved = set(OUTPUT_LIMIT_FIELDS).intersection(overrides)
            if reserved:
                names = ", ".join(sorted(reserved))
                raise ValueError(f"model_extra for {model} must not set output cap field(s): {names}")

    def reasoning_mode_for(self, model=None):
        return self.model_reasoning_modes.get(model, self.reasoning_mode)

    def output_cap(self, model=None):
        cap = next((self.extra[key] for key in OUTPUT_LIMIT_FIELDS
                    if self.extra.get(key) is not None), DEFAULT_OUTPUT_TOKENS)
        return min(cap, self.model_output_limits.get(model, cap))

    def request_extra(self, model):
        fields = [key for key in OUTPUT_LIMIT_FIELDS if key in self.extra]
        return {**self.extra, **self.model_extra.get(model, {}),
                **{key: self.output_cap(model)
                   for key in fields or [self.output_limit_field]}}


PROVIDERS = {
    "meta": ProviderConfig(
        "https://api.meta.ai/v1", "META_API_KEY",
        {"muse-wonder-1.0": Price(4, .2, 20),
         "muse-spark-1.3": Price(1.25, .15, 4.25),
         "muse-spark-1.2": Price(1.25, .15, 4.25),
         "muse-ember-1.1": Price(.07, .002, .35),
         "muse-ember-1.0": Price(.1, .004, .5)},
        temperature=None,
        extra={"max_completion_tokens": DEFAULT_OUTPUT_TOKENS, "stream": True,
               "stream_options": {"include_usage": True}},
        output_limit_field="max_completion_tokens",
        timeout_seconds=600,
        max_retries=5,
        cost_note="USD · list-price estimate (includes reasoning tokens).",
        pricing_source="https://dev.meta.ai/products/meta-model-api",
        reasoning_mode="provider-default",
        model_reasoning_modes={"muse-ember-1.1": "thinking-high"},
        model_extra={"muse-ember-1.1": {"reasoning_effort": "high"}},
    ),
    "gemini": ProviderConfig(
        "https://generativelanguage.googleapis.com/v1beta", "GEMINI_API_KEY",
        {"gemini-4-carbon": Price(2, .1, 10),
         "gemini-4-argon": Price(2, .1, 10),
         "gemini-4-hydrogen": Price(1.5, .075, 7.5),
         "gemini-4-neon": Price(3, .15, 15),
         "gemini-3.8-flash": Price(.75, .075, 3.75)},
        temperature=None,
        extra={"maxOutputTokens": DEFAULT_OUTPUT_TOKENS},
        output_limit_field="maxOutputTokens",
        model_reasoning_modes={"gemini-4-neon": "thinking-high"},
        model_extra={"gemini-4-neon": {"thinkingConfig": {"thinkingLevel": "HIGH"}}},
        model_output_limits={"gemini-4-carbon": 65_536, "gemini-4-argon": 65_536,
                             "gemini-4-hydrogen": 65_536, "gemini-4-neon": 65_536,
                             "gemini-3.8-flash": 65_536},
        timeout_seconds=600,
        max_retries=5,
        cost_note="USD · list-price estimate (includes thinking tokens).",
        pricing_source="https://ai.google.dev/gemini-api/docs/pricing",
        reasoning_mode="provider-default",
    ),
    "qwen": ProviderConfig(
        "https://api-inference.modelscope.ai/v1", "MODELSCOPE_API_KEY",
        {"Qwen-Ambassador/Qwen4-Max": Price(1.5, .075, 4.5),
         "Qwen-Ambassador/Qwen3.8-Max": Price(2, .2, 6),
         "Qwen-Ambassador/Qwen3.8-Flash-Next": Price(.15, .015, .47),
         "Qwen-Ambassador/Qwen3.7-Max": Price(2.5, .25, 7.5)},
        temperature=None,
        extra={"enable_thinking": True, "reasoning_effort": "high",
               "max_completion_tokens": DEFAULT_OUTPUT_TOKENS, "stream": True,
               "stream_options": {"include_usage": True}},
        output_limit_field="max_completion_tokens",
        timeout_seconds=600,
        max_retries=5,
        cost_note="List-price estimate, run via ModelScope free tier.",
        pricing_source="https://www.alibabacloud.com/help/en/model-studio/model-pricing",
        reasoning_mode="thinking-high",
    ),
    "deepseek": ProviderConfig(
        "https://api.deepseek.com", "DEEPSEEK_API_KEY",
        {"deepseek-flash": Price(0.30, 0.006, 1.20),
         "deepseek-v4-pro": Price(1.32, 0.044, 3.96)},
        temperature=None,
        extra={"thinking": {"type": "enabled"}, "reasoning_effort": "high",
               "max_tokens": DEFAULT_OUTPUT_TOKENS, "stream": True,
               "stream_options": {"include_usage": True}},
        max_retries=3,
        cost_note="USD · peak list-price estimate (includes reasoning tokens).",
        pricing_source="https://api-docs.deepseek.com/quick_start/pricing/",
        reasoning_mode="thinking-high",
    ),
    "kimi": ProviderConfig(
        "https://api.moonshot.ai/v1", "MOONSHOT_API_KEY",
        {"kimi-k3.2-flash": CacheWritePrice(.30, .006, 1.20, cache_write=.30)},
        temperature=None,
        extra={"reasoning_effort": "high",
               "max_completion_tokens": DEFAULT_OUTPUT_TOKENS, "stream": True,
               "stream_options": {"include_usage": True}},
        output_limit_field="max_completion_tokens",
        timeout_seconds=600,
        max_retries=5,
        cost_note=("USD · list-price estimate (includes reasoning tokens and default "
                   "5-minute cache writes)."),
        pricing_source="https://platform.kimi.ai/docs/pricing/chat",
        reasoning_mode="thinking-high",
    ),
    "mistral": ProviderConfig(
        "https://api.mistral.ai/v1", "MISTRAL_API_KEY",
        {"mistral-5-flash": Price(0.21, 0.025, 0.60),
         "mistral-5-nano": Price(0.105, 0.0125, 0.30)},
        temperature=None,
        extra={"max_tokens": DEFAULT_OUTPUT_TOKENS, "reasoning_effort": "high",
               "stream": True},
        max_retries=3,
        cost_note="USD · list-price estimate (includes reasoning tokens).",
        pricing_source="https://docs.mistral.ai/inference/pricing",
        reasoning_mode="thinking-high",
    ),
    "anthropic": ProviderConfig(
        "https://api.anthropic.com/v1", "ANTHROPIC_API_KEY",
        {"claude-sonnet-5-5": AnthropicPrice(2, 2 * .05, 10, cache_write=2 * 1.25),
         "claude-opus-5-5": AnthropicPrice(4, 4 * .05, 20, cache_write=4 * 1.25),
         "claude-haiku-5-5": TieredCacheWritePrice(
             .1, .01, .5, cache_write=.125,
             long_input=.5, long_cached=.05, long_output=2.5,
             long_cache_write=.625, long_context_threshold=100_000)},
        temperature=None,
        extra={"max_tokens": DEFAULT_OUTPUT_TOKENS, "stream": True,
               "thinking": {"type": "adaptive"}, "output_config": {"effort": "high"}},
        max_retries=3,
        cost_note="USD · list-price estimate (includes 5-minute prompt cache pricing).",
        pricing_source="https://platform.claude.com/docs/en/about-claude/pricing",
        reasoning_mode="thinking-high",
    ),
    "thinkingmachines": ProviderConfig(
        "https://tinker.thinkingmachines.dev/services/tinker-prod/oai/api/v1", "TINKER_API_KEY",
        {"thinkingmachines/Inkling": Price(1.87, 0.374, 4.68),
         "thinkingmachines/Inkling-Small": Price(0.58, 0.116, 1.44),
         "thinkingmachines/Inkling-2-Small": Price(0.30, 0.03, 1.00),
         "thinkingmachines/Inkling-2-Mini": Price(0.15, 0.015, 0.50)},
        extra={"max_tokens": DEFAULT_OUTPUT_TOKENS, "reasoning_effort": "high",
               "stream": True, "stream_options": {"include_usage": True}},
        timeout_seconds=600,
        max_retries=3,
        reasoning_mode="thinking-high",
    ),
    "subq": ProviderConfig(
        "https://api.subq.ai/v1", "SUBQ_API_KEY",
        {"subq-savant-1.4": Price(.10, .01, .50),
         "subq-savant-1.5": Price(.10, .01, .50)},
        temperature=None,
        extra={"max_tokens": DEFAULT_OUTPUT_TOKENS, "reasoning_effort": "high",
               "stream": True, "stream_options": {"include_usage": True}},
        timeout_seconds=600,
        max_retries=5,
        transport_retries=5,
        cost_note="USD · list-price estimate (includes reasoning tokens).",
        pricing_source="https://subq.ai/pricing",
        reasoning_mode="thinking-high",
    ),
    "openai": ProviderConfig(
        "https://api.openai.com/v1", "OPENAI_API_KEY",
        {"gpt-6.2-sol": CacheWritePrice(2, .1, 10, 2.5),
         "gpt-6.2-astra": CacheWritePrice(8, .4, 40, 10),
         "gpt-6.1-terra": CacheWritePrice(1, .05, 5, 1.25),
         "gpt-6-luna": CacheWritePrice(.1, .01, .5, .125)},
        temperature=None,
        extra={"max_completion_tokens": 128_000, "reasoning_effort": "high"},
        output_limit_field="max_completion_tokens",
        max_retries=3,
        reasoning_mode="thinking-high",
    ),
}


def gemini_prices(run_date: datetime) -> dict[str, Price]:
    if run_date.tzinfo is None or run_date.utcoffset() is None:
        raise ValueError("run_date must be timezone-aware")
    day = run_date.astimezone(UTC).date().isoformat()
    prices = dict(PROVIDERS["gemini"].prices)
    if day >= "2026-12-01":
        prices.update({"gemini-4-carbon": Price(4, .2, 20),
                       "gemini-4-argon": Price(4, .2, 20)})
    if day >= "2027-01-01":
        prices["gemini-3.8-flash"] = Price(1.5, .15, 7.5)
    return prices


class OpenAICompatible:
    preserve_stream_content = False

    def __init__(self, config: ProviderConfig):
        self.config = config

    def _headers(self, key: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {key}", "Content-Type": "application/json",
                "User-Agent": "p95bench/0.1.0"}

    def _stream_text(self, content):
        return content if isinstance(content, str) else ""

    def _message_text(self, content):
        return content or ""

    def _request_once(self, request):
        body = json.loads(request.data) if request.data is not None else {}
        with urllib.request.urlopen(request, timeout=self.config.timeout_seconds) as response:
            if body.get("stream") is not True:
                return json.load(response)
            return self._stream_response(response)

    def _stream_response(self, response):
        text, reasoning, stream_content = [], [], []
        finish_reason = usage = None
        done = False
        for raw_line in response:
            try:
                line = raw_line.decode("utf-8") if isinstance(raw_line, bytes) else raw_line
            except UnicodeDecodeError as error:
                raise StreamInterrupted(f"Malformed stream UTF-8: {error}") from error
            line = line.strip()
            if not line or not line.startswith("data:"):
                continue
            payload = line[5:].strip()
            if payload == "[DONE]":
                done = True
                break
            try:
                chunk = json.loads(payload)
            except json.JSONDecodeError as error:
                raise StreamInterrupted(f"Malformed stream event: {error}") from error
            if "error" in chunk:
                error = chunk["error"]
                message = error.get("message", error) if isinstance(error, dict) else error
                if isinstance(error, dict) and (
                    error.get("type") in {"server_error", "overloaded_error", "rate_limit_error"}
                    or error.get("code") in {"service_overloaded", "server_shutting_down",
                                             "backend_unavailable", "gateway_timeout",
                                             "rate_limit_exceeded"}
                ):
                    raise StreamInterrupted(f"Transient stream error: {message}")
                raise ProviderUnavailable(f"Stream error: {message}")
            if chunk.get("usage") is not None:
                usage = chunk["usage"]
            for choice in chunk.get("choices") or []:
                delta = choice.get("delta") or {}
                if delta.get("content") is not None:
                    if self.preserve_stream_content:
                        stream_content.append(delta["content"])
                    text.append(self._stream_text(delta["content"]))
                reasoning_delta = delta.get("reasoning_content")
                if reasoning_delta is None:
                    reasoning_delta = delta.get("reasoning")
                if reasoning_delta is not None:
                    reasoning.append(reasoning_delta)
                if choice.get("finish_reason") is not None:
                    finish_reason = choice["finish_reason"]
        if usage is None:
            raise StreamInterrupted("Streamed response ended without usage")
        if not done:
            raise StreamInterrupted("Streamed response ended before [DONE]")
        result = {"choices": [{"message": {
            "content": "".join(text), "reasoning_content": "".join(reasoning)},
            "finish_reason": finish_reason}], "usage": usage}
        if self.preserve_stream_content:
            result["_stream_content"] = stream_content
        return result

    def _request(self, path: str, body: dict | None = None) -> dict:
        key = os.environ.get(self.config.key_env)
        if not key:
            raise ValueError(f"Set {self.config.key_env}")
        request = urllib.request.Request(
            self.config.base_url.rstrip("/") + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers=self._headers(key),
        )
        measured = getattr(self, "measure_transport", False)
        if measured:
            self.transport_attempts, self.uncertain_attempts, self.backoff_seconds = 0, 0, 0
            self.response_latency_seconds = None
        http_retries = 0
        transport_retries = 0
        request_count = 0
        while True:
            request_count += 1
            try:
                if measured:
                    self.transport_attempts += 1
                    started = time.perf_counter()
                result = self._request_once(request)
                if measured:
                    self.response_latency_seconds = time.perf_counter() - started
                return result
            except HTTPError as error:
                if error.code not in {429, 500, 502, 503, 504, 529}:
                    error.close()
                    raise
                if http_retries >= self.config.max_retries:
                    status = error.code
                    error.close()
                    raise ProviderUnavailable(
                        f"No response after {request_count} requests (HTTP {status})"
                    ) from None
                retry_after = error.headers.get("Retry-After")
                error.close()
                try:
                    delay = float(retry_after) if retry_after is not None else 2 ** http_retries
                except ValueError:
                    delay = 2 ** http_retries
                delay = max(0, min(delay, 60))
                http_retries += 1
                if measured:
                    self.backoff_seconds += delay
                time.sleep(delay)
            except (URLError, TimeoutError, HTTPException, ConnectionError) as error:
                if measured:
                    self.uncertain_attempts += 1
                if transport_retries >= self.config.transport_retries:
                    raise ProviderUnavailable(
                        f"No response after {request_count} requests ({type(error).__name__})"
                    ) from None
                delay = 2 ** transport_retries
                transport_retries += 1
                if measured:
                    self.backoff_seconds += delay
                time.sleep(delay)

    def models(self) -> list[str]:
        return [item["id"] for item in self._request("/models")["data"]]

    def _request_body(self, model: str, messages: list[dict[str, str]]):
        body = {"model": model, "messages": messages, **self.config.request_extra(model)}
        if self.config.temperature is not None:
            body["temperature"] = self.config.temperature
        return body

    def _conversation_content(self, choice, data, content):
        return content

    def _replay_message(self, choice, data, content, conversation_content):
        return None

    def send(self, model: str, messages: list[dict[str, str]]) -> Response:
        body = self._request_body(model, messages)
        start = time.perf_counter()
        data = self._request("/chat/completions", body)
        elapsed = time.perf_counter() - start
        usage = data["usage"]
        prompt_details = usage.get("prompt_tokens_details") or {}
        cached = usage.get("prompt_cache_hit_tokens", prompt_details.get("cached_tokens", 0))
        cache_write = prompt_details.get("cache_write_tokens", 0) or 0
        choice = data["choices"][0]
        content = self._message_text(choice["message"].get("content"))
        conversation_content = self._conversation_content(choice, data, content)
        if conversation_content == content:
            conversation_content = None
        replay_message = self._replay_message(choice, data, content, conversation_content)
        if self.config.reasoning_mode.startswith("thinking"):
            reasoning = ((usage.get("completion_tokens_details") or {}).get("reasoning_tokens", 0)
                         or 0)
            response = DeepSeekResponse(
                content, usage["prompt_tokens"], usage["completion_tokens"], cached, elapsed,
                reasoning, choice.get("finish_reason", ""), cache_write_tokens=cache_write,
                replay_content=conversation_content, replay_message=replay_message)
        else:
            response = Response(content, usage["prompt_tokens"], usage["completion_tokens"], cached,
                                elapsed, cache_write_tokens=cache_write,
                                replay_content=conversation_content, replay_message=replay_message)
        return response


class Mistral(OpenAICompatible):
    preserve_stream_content = True

    def _request_body(self, model, messages):
        body = super()._request_body(model, messages)
        prefix = json.dumps(messages[:2], ensure_ascii=False, sort_keys=True,
                            separators=(",", ":"))
        digest = hashlib.sha256(prefix.encode()).hexdigest()[:24]
        body["prompt_cache_key"] = f"p95bench-{digest}"
        return body

    @staticmethod
    def _content_text(content):
        if content is None:
            return ""
        if isinstance(content, str):
            return content
        if not isinstance(content, list):
            return ""
        return "".join(
            chunk.get("text", "") for chunk in content
            if isinstance(chunk, dict) and chunk.get("type", "text") == "text"
            and isinstance(chunk.get("text"), str)
        )

    @staticmethod
    def _stream_conversation_content(events):
        if not events:
            return ""
        if all(isinstance(event, str) for event in events):
            return "".join(events)

        chunks, text_parts, thinking_parts = [], [], []
        signature = closed = None

        def flush_text():
            if text_parts:
                chunks.append({"type": "text", "text": "".join(text_parts)})
                text_parts.clear()

        def flush_thinking():
            nonlocal signature, closed
            if thinking_parts or signature is not None or closed is not None:
                block = {"type": "thinking", "thinking": thinking_parts.copy()}
                if signature is not None:
                    block["signature"] = signature
                if closed is not None:
                    block["closed"] = closed
                chunks.append(block)
            thinking_parts.clear()
            signature = closed = None

        def add_text(value):
            flush_thinking()
            text_parts.append(value)

        def add_thinking(chunk):
            nonlocal signature, closed
            flush_text()
            for inner in chunk.get("thinking") or []:
                if not isinstance(inner, dict):
                    continue
                replay = copy.deepcopy(inner)
                if (replay.get("type", "text") == "text" and isinstance(replay.get("text"), str)
                        and thinking_parts and thinking_parts[-1].get("type", "text") == "text"):
                    thinking_parts[-1]["text"] += replay["text"]
                else:
                    thinking_parts.append(replay)
            if chunk.get("signature") is not None:
                signature = chunk["signature"]
            if chunk.get("closed") is not None:
                closed = chunk["closed"]
            if signature is not None:
                flush_thinking()

        for event in events:
            if isinstance(event, str):
                add_text(event)
                continue
            if not isinstance(event, list):
                continue
            for chunk in event:
                if not isinstance(chunk, dict):
                    continue
                if chunk.get("type") == "thinking":
                    add_thinking(chunk)
                elif chunk.get("type", "text") == "text" and isinstance(chunk.get("text"), str):
                    add_text(chunk["text"])
                elif isinstance(chunk.get("type"), str):
                    flush_thinking()
                    flush_text()
                    chunks.append(copy.deepcopy(chunk))

        flush_thinking()
        flush_text()
        return chunks

    def _conversation_content(self, choice, data, content):
        events = data.get("_stream_content")
        if events is not None:
            return self._stream_conversation_content(events)
        raw = choice["message"].get("content")
        return copy.deepcopy(raw) if isinstance(raw, list) else raw or ""

    def _stream_text(self, content):
        return self._content_text(content)

    def _message_text(self, content):
        return self._content_text(content)


class Kimi(OpenAICompatible):
    def _replay_message(self, choice, data, content, conversation_content):
        message = copy.deepcopy(choice["message"])
        if not isinstance(message, dict):
            return None
        message = {key: value for key, value in message.items() if value is not None}
        message["role"] = "assistant"
        return message


class Muse(OpenAICompatible):
    def __init__(self, config, spend_limit=None):
        super().__init__(config)
        if spend_limit is not None and spend_limit <= 0:
            raise ValueError("spend_limit must be positive")
        self.spend_limit = spend_limit
        self.spent_upper_bound = 0

    def _request_once(self, request):
        if self.spend_limit is None or not request.full_url.endswith("/chat/completions"):
            return super()._request_once(request)
        body = json.loads(request.data)
        price = self.config.prices[body["model"]]
        maximum = price.cost(Response("", len(request.data) + 1024,
                                      body["max_completion_tokens"]))
        if self.spent_upper_bound + maximum > self.spend_limit:
            raise SpendLimitExceeded("Insufficient budget for another maximum-sized response")
        self.spent_upper_bound += maximum
        data = super()._request_once(request)
        usage = data["usage"]
        cached = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0) or 0
        actual = price.cost(Response("", usage["prompt_tokens"], usage["completion_tokens"], cached))
        self.spent_upper_bound += actual - maximum
        return data

    def send(self, model, messages):
        body = {"model": model, "messages": messages, **self.config.request_extra(model)}
        if self.config.temperature is not None:
            body["temperature"] = self.config.temperature
        if model == "muse-ember-1.0" and (
            len(json.dumps(body).encode()) + 1024 + body["max_completion_tokens"] >= 200_000
        ):
            raise ProviderInputError(
                "Muse Ember pricing is verified only for contexts below 200k tokens")
        start = time.perf_counter()
        data = self._request("/chat/completions", body)
        elapsed = time.perf_counter() - start
        usage = data["usage"]
        choice = data["choices"][0]
        reasoning = (usage.get("completion_tokens_details") or {}).get("reasoning_tokens", 0) or 0
        cached = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0) or 0
        return MuseResponse(choice["message"]["content"] or "", usage["prompt_tokens"],
                            usage["completion_tokens"], cached, elapsed, reasoning,
                            choice.get("finish_reason", ""))


class Gemini(OpenAICompatible):
    def __init__(self, config, spend_limit=None):
        super().__init__(config)
        self.configure_run(datetime.now(UTC))
        if spend_limit is not None and spend_limit <= 0:
            raise ValueError("spend_limit must be positive")
        self.spend_limit = spend_limit
        self.spent_upper_bound = 0

    def configure_run(self, run_date, model=None, price=None):
        prices = {**self.config.prices, **gemini_prices(run_date)}
        if model is not None and price is not None:
            prices[model] = price
        self.config = replace(self.config, prices=prices)

    def _headers(self, key):
        return {"x-goog-api-key": key, "Content-Type": "application/json",
                "User-Agent": "p95bench/0.1.0"}

    @staticmethod
    def _usage(data):
        usage = data.get("usageMetadata") or {}
        thinking = usage.get("thoughtsTokenCount", 0) or 0
        candidates = usage.get("candidatesTokenCount", 0) or 0
        prompt = usage.get("promptTokenCount")
        if prompt is None and usage.get("totalTokenCount") is not None:
            prompt = usage["totalTokenCount"] - candidates - thinking
        if prompt is None or prompt <= 0:
            raise ProviderUnavailable("Gemini response omitted valid prompt token usage")
        return (prompt, candidates + thinking,
                usage.get("cachedContentTokenCount", 0) or 0, thinking)

    @staticmethod
    def _blocked(data):
        if not (data.get("promptFeedback") or {}).get("blockReason"):
            return False
        for candidate in data.get("candidates") or []:
            parts = (candidate.get("content") or {}).get("parts") or []
            if any(isinstance(part.get("text"), str) and part["text"].strip()
                   and not part.get("thought") for part in parts):
                return False
        return True

    def _usage_or_zero_for_block(self, data):
        try:
            return self._usage(data)
        except ProviderUnavailable:
            if self._blocked(data):
                return 0, 0, 0, 0
            raise

    def _request_once(self, request):
        if self.spend_limit is None or not request.full_url.endswith(":generateContent"):
            return super()._request_once(request)
        model = urllib.parse.unquote(request.full_url.rsplit("/", 1)[1].split(":")[0])
        price = self.config.prices[model]
        body = json.loads(request.data)
        maximum = price.cost(Response("", len(request.data) + 1024,
                                      body["generationConfig"]["maxOutputTokens"]))
        if self.spent_upper_bound + maximum > self.spend_limit:
            raise SpendLimitExceeded("Insufficient budget for another maximum-sized response")
        self.spent_upper_bound += maximum
        data = super()._request_once(request)
        input_tokens, output_tokens, cached_tokens, _ = self._usage_or_zero_for_block(data)
        actual = price.cost(Response("", input_tokens, output_tokens, cached_tokens))
        self.spent_upper_bound += actual - maximum
        return data

    def models(self):
        models, path = [], "/models"
        while True:
            data = self._request(path)
            models.extend(item["name"].removeprefix("models/") for item in data["models"])
            if not data.get("nextPageToken"):
                return models
            path = "/models?" + urllib.parse.urlencode({"pageToken": data["nextPageToken"]})

    def send(self, model, messages):
        config = self.config.request_extra(model)
        if self.config.temperature is not None:
            config["temperature"] = self.config.temperature
        body = {"contents": [{"role": "model" if m["role"] == "assistant" else "user",
                              "parts": [{"text": m["content"]}]}
                             for m in messages if m["role"] != "system"],
                "generationConfig": config}
        system = [m["content"] for m in messages if m["role"] == "system"]
        if system:
            body["systemInstruction"] = {"parts": [{"text": "\n\n".join(system)}]}
        start = time.perf_counter()
        data = self._request("/models/" + urllib.parse.quote(model, safe="") + ":generateContent",
                             body)
        elapsed = time.perf_counter() - start
        candidate = (data.get("candidates") or [{}])[0]
        parts = (candidate.get("content") or {}).get("parts") or []
        text = "".join(part["text"] for part in parts
                       if isinstance(part.get("text"), str) and not part.get("thought"))
        block_reason = (data.get("promptFeedback") or {}).get("blockReason")
        if block_reason and not text.strip():
            input_tokens, output_tokens, cached_tokens, thinking = self._usage_or_zero_for_block(data)
            return GeminiResponse("", input_tokens, output_tokens, cached_tokens, elapsed,
                                  thinking, "BLOCKED_" + block_reason)
        input_tokens, output_tokens, cached_tokens, thinking = self._usage(data)
        return GeminiResponse(text, input_tokens, output_tokens, cached_tokens, elapsed,
                              thinking, candidate.get("finishReason", ""))


class Anthropic(OpenAICompatible):
    def _stream_response(self, response):
        blocks, usage = {}, {}
        stopped = final_usage = False
        finish_reason = None
        for raw_line in response:
            try:
                line = raw_line.decode("utf-8").strip()
                if not line.startswith("data:"):
                    continue
                event = json.loads(line[5:].strip())
                kind = event.get("type")
                if kind == "error":
                    raise StreamInterrupted(f"Anthropic stream error: {event.get('error')}")
                if kind == "message_start":
                    usage.update(event["message"].get("usage", {}))
                elif kind == "content_block_start":
                    block = event["content_block"]
                    if block["type"] == "text":
                        blocks[event["index"]] = block.get("text", "")
                elif kind == "content_block_delta" and event["delta"]["type"] == "text_delta":
                    index = event["index"]
                    blocks[index] = blocks.get(index, "") + event["delta"]["text"]
                elif kind == "message_delta":
                    usage.update(event.get("usage", {}))
                    final_usage = "output_tokens" in event.get("usage", {})
                    finish_reason = event.get("delta", {}).get("stop_reason")
                elif kind == "message_stop":
                    stopped = True
                    break
            except (ValueError, UnicodeError, TypeError, KeyError, AttributeError) as error:
                raise StreamInterrupted(f"Malformed Anthropic stream event: {error}") from error
        if (not stopped or not final_usage
                or any(type(usage.get(key)) is not int or usage[key] < 0
                       for key in ("input_tokens", "output_tokens"))):
            raise StreamInterrupted("Anthropic stream ended without final usage or message_stop")
        return {"content": [{"type": "text", "text": blocks[key]} for key in sorted(blocks)],
                "usage": usage, "stop_reason": finish_reason}

    def _headers(self, key: str) -> dict[str, str]:
        return {"x-api-key": key, "anthropic-version": "2023-06-01",
                "Content-Type": "application/json"}

    def models(self) -> list[str]:
        models = []
        path = "/models"
        while True:
            data = self._request(path)
            models.extend(item["id"] for item in data["data"])
            if not data.get("has_more", False):
                return models
            path = "/models?" + urllib.parse.urlencode({"after_id": data["last_id"]})

    def send(self, model: str, messages: list[dict[str, str]]) -> Response:
        body = {"model": model,
                "messages": [message for message in messages if message["role"] != "system"],
                **self.config.request_extra(model)}
        system = [message["content"] for message in messages if message["role"] == "system"]
        if system:
            body["system"] = "\n\n".join(system)
        if self.config.temperature is not None:
            body["temperature"] = self.config.temperature
        start = time.perf_counter()
        data = self._request("/messages", body)
        elapsed = time.perf_counter() - start
        text = "".join(block["text"] for block in data["content"] if block["type"] == "text")
        usage = data["usage"]
        cache_read = usage.get("cache_read_input_tokens") or 0
        cache_write = usage.get("cache_creation_input_tokens") or 0
        total_input = usage["input_tokens"] + cache_read + cache_write
        return AnthropicResponse(text, total_input, usage["output_tokens"], cached_tokens=cache_read,
                                 cache_write_tokens=cache_write,
                                 latency_seconds=elapsed, finish_reason=data.get("stop_reason", ""))


def get_provider(name: str) -> Provider:
    adapter = {"anthropic": Anthropic, "gemini": Gemini, "kimi": Kimi, "meta": Muse,
               "mistral": Mistral}.get(name, OpenAICompatible)
    config = PROVIDERS[name]
    if name == "qwen":
        config = replace(config, base_url=os.environ.get("QWEN_BASE_URL", config.base_url))
    return adapter(config)
