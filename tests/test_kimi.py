import io
import json

import pytest

from p95bench.providers import PROVIDERS, CacheWritePrice, DeepSeekResponse, Kimi, get_provider
from p95bench.runner import SYSTEM_PROMPT


def sse_response(*chunks):
    lines = [f"data: {json.dumps(chunk)}\n\n" for chunk in chunks]
    lines.append("data: [DONE]\n\n")
    return io.BytesIO("".join(lines).encode())


def test_kimi_flash_streaming_payload_usage_cost_and_replay_message(monkeypatch):
    monkeypatch.setenv('MOONSHOT_API_KEY', 'test-key')
    provider = get_provider('kimi')
    assert type(provider) is Kimi
    assert provider.config.temperature is None
    assert provider.config.reasoning_mode == 'thinking-high'
    assert provider.config.output_cap('kimi-k3.2-flash') == 128000
    model = 'kimi-k3.2-flash'
    messages = [{'role': 'system', 'content': SYSTEM_PROMPT},
                {'role': 'user', 'content': 'Return only 10'}]

    def request(req, timeout):
        assert req.full_url == 'https://api.moonshot.ai/v1/chat/completions'
        assert req.get_method() == 'POST'
        assert req.get_header('Authorization') == 'Bearer test-key'
        assert timeout == 600
        assert json.loads(req.data) == {
            'model': model, 'messages': messages,
            'reasoning_effort': 'high',
            'max_completion_tokens': 128000,
            'stream': True,
            'stream_options': {'include_usage': True},
        }
        return sse_response(
            {'choices': [{'delta': {'reasoning_content': 'first '}}]},
            {'choices': [{'delta': {'content': '1', 'reasoning_content': 'second'}}]},
            {'choices': [{'delta': {'content': '0'}, 'finish_reason': 'stop'}]},
            {'choices': [], 'usage': {
                'prompt_tokens': 100, 'completion_tokens': 20,
                'prompt_tokens_details': {'cached_tokens': 40, 'cache_write_tokens': 20},
                'completion_tokens_details': {'reasoning_tokens': 8},
            }},
        )

    monkeypatch.setattr('urllib.request.urlopen', request)
    clock = iter([2., 2.5])
    monkeypatch.setattr('p95bench.providers.time.perf_counter', lambda: next(clock))
    response = provider.send(model, messages)

    assert isinstance(response, DeepSeekResponse)
    assert response.text == '10'
    assert response.input_tokens == 100
    assert response.output_tokens == 20
    assert response.cached_tokens == 40
    assert response.cache_write_tokens == 20
    assert response.reasoning_tokens == 8
    assert response.latency_seconds == .5
    assert response.finish_reason == 'stop'
    assert response.conversation_message == {
        'role': 'assistant', 'content': '10', 'reasoning_content': 'first second',
    }

    price = PROVIDERS['kimi'].prices[model]
    assert price == CacheWritePrice(.30, .006, 1.20, cache_write=.30)
    assert price.cost(response) == pytest.approx(
        (60 * .30 + 40 * .006 + 20 * 1.20) / 1_000_000)


def test_kimi_missing_key_and_price_metadata(monkeypatch):
    monkeypatch.delenv('MOONSHOT_API_KEY', raising=False)
    with pytest.raises(ValueError, match='Set MOONSHOT_API_KEY'):
        get_provider('kimi').send('kimi-k3.2-flash', [])

    config = PROVIDERS['kimi']
    assert config.key_env == 'MOONSHOT_API_KEY'
    assert config.pricing_source == 'https://platform.kimi.ai/docs/pricing/chat'
    assert config.cost_note == (
        'USD · list-price estimate (includes reasoning tokens and default 5-minute cache writes).')
