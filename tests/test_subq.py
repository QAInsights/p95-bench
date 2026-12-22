import io
import json

import pytest

from p95bench.cli import main
from p95bench.providers import PROVIDERS, DeepSeekResponse, OpenAICompatible, get_provider
from p95bench.runner import SYSTEM_PROMPT


def sse_response(*chunks):
    lines = [f"data: {json.dumps(chunk)}\n\n" for chunk in chunks]
    lines.append("data: [DONE]\n\n")
    return io.BytesIO("".join(lines).encode())


def test_savant_transport_and_cost(monkeypatch):
    monkeypatch.setenv('SUBQ_API_KEY', 'test-key')
    provider = get_provider('subq')
    assert type(provider) is OpenAICompatible
    assert provider.config.transport_retries == 5
    model = 'subq-savant-1.4'
    messages = [{'role': 'system', 'content': SYSTEM_PROMPT},
                {'role': 'user', 'content': 'Return only 10'}]

    def request(req, timeout):
        assert req.full_url == 'https://api.subq.ai/v1/chat/completions'
        assert req.get_method() == 'POST'
        assert req.get_header('Authorization') == 'Bearer test-key'
        assert timeout == 600
        assert json.loads(req.data) == {
            'model': model, 'messages': messages,
            'max_tokens': 128000, 'reasoning_effort': 'high',
            'stream': True, 'stream_options': {'include_usage': True},
        }
        return sse_response(
            {'choices': [{'delta': {'reasoning': 'private reasoning'}}]},
            {'choices': [{'delta': {'content': '1'}}]},
            {'choices': [{'delta': {'content': '0'}, 'finish_reason': 'stop'}]},
            {'choices': [], 'usage': {
                'prompt_tokens': 100, 'completion_tokens': 20,
                'prompt_tokens_details': {'cached_tokens': 40},
                'completion_tokens_details': {'reasoning_tokens': 12},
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
    assert response.reasoning_tokens == 12
    assert response.latency_seconds == .5
    assert response.finish_reason == 'stop'
    price = PROVIDERS['subq'].prices[model]
    assert (price.input, price.cached, price.output) == (.10, .01, .50)
    assert price.cost(response) == pytest.approx((60 * .10 + 40 * .01 + 20 * .50) / 1_000_000)


def test_savant_1_5_price_uses_same_output_cap_and_reasoning_payload():
    price = PROVIDERS['subq'].prices['subq-savant-1.5']
    assert (price.input, price.cached, price.output) == (.10, .01, .50)
    assert PROVIDERS['subq'].output_cap('subq-savant-1.5') == 128000
    assert PROVIDERS['subq'].request_extra('subq-savant-1.5') == {
        'max_tokens': 128000, 'reasoning_effort': 'high', 'stream': True,
        'stream_options': {'include_usage': True},
    }


def test_savant_length_with_reasoning_only_is_thinking_exhausted(monkeypatch):
    monkeypatch.setenv('SUBQ_API_KEY', 'test-key')

    def request(*args, **kwargs):
        return sse_response(
            {'choices': [{'delta': {'reasoning': 'unfinished'}, 'finish_reason': 'length'}]},
            {'choices': [], 'usage': {
                'prompt_tokens': 100, 'completion_tokens': 128000,
                'completion_tokens_details': {'reasoning_tokens': 128000},
            }},
        )

    monkeypatch.setattr('urllib.request.urlopen', request)
    response = get_provider('subq').send('subq-savant-1.4', [])

    assert response.text == ''
    assert response.reasoning_tokens == 128000
    assert response.thinking_exhausted


def test_savant_stream_without_done_retries_as_transport_error(monkeypatch):
    monkeypatch.setenv('SUBQ_API_KEY', 'test-key')
    monkeypatch.setattr('p95bench.providers.time.sleep', lambda _: None)
    calls = []
    usage = {'prompt_tokens': 10, 'completion_tokens': 2,
             'completion_tokens_details': {'reasoning_tokens': 1}}

    def request(req, timeout):
        calls.append(req)
        if len(calls) == 1:
            body = f"data: {json.dumps({'choices': [], 'usage': usage})}\n\n"
            return io.BytesIO(body.encode())
        return sse_response(
            {'choices': [{'delta': {'content': '10'}, 'finish_reason': 'stop'}]},
            {'choices': [], 'usage': usage},
        )

    monkeypatch.setattr('urllib.request.urlopen', request)
    response = get_provider('subq').send('subq-savant-1.4', [])

    assert len(calls) == 2
    assert response.text == '10'
    assert (response.input_tokens, response.output_tokens) == (10, 2)


def test_missing_key_and_unknown_price(monkeypatch, tmp_path, capsys):
    monkeypatch.delenv('SUBQ_API_KEY', raising=False)
    with pytest.raises(ValueError, match='Set SUBQ_API_KEY'):
        get_provider('subq').send('subq-savant-1.4', [])

    def request(*args, **kwargs):
        pytest.fail('Unknown price must fail before network access')

    monkeypatch.setattr('urllib.request.urlopen', request)
    assert main(['run', '--provider', 'subq', '--model', 'unknown',
                 '--out', str(tmp_path / 'results')]) == 1
    assert 'Unknown model price' in capsys.readouterr().err
    assert not (tmp_path / 'results').exists()
