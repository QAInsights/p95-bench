import io
import json

import pytest

from p95bench.cli import main
from p95bench.providers import PROVIDERS, DeepSeekResponse, OpenAICompatible, get_provider
from p95bench.runner import SYSTEM_PROMPT


def test_savant_transport_and_cost(monkeypatch):
    monkeypatch.setenv('SUBQ_API_KEY', 'test-key')
    provider = get_provider('subq')
    assert type(provider) is OpenAICompatible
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
        }
        return io.BytesIO(json.dumps({
            'choices': [{'message': {'content': '10', 'reasoning': 'private reasoning'},
                         'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 100, 'completion_tokens': 20,
                      'prompt_tokens_details': {'cached_tokens': 40},
                      'completion_tokens_details': {'reasoning_tokens': 12}},
        }).encode())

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


def test_savant_length_with_reasoning_only_is_thinking_exhausted(monkeypatch):
    monkeypatch.setenv('SUBQ_API_KEY', 'test-key')
    payload = {
        'choices': [{'message': {'content': None, 'reasoning': 'unfinished'},
                     'finish_reason': 'length'}],
        'usage': {'prompt_tokens': 100, 'completion_tokens': 128000,
                  'completion_tokens_details': {'reasoning_tokens': 128000}},
    }
    monkeypatch.setattr('urllib.request.urlopen',
                        lambda *args, **kwargs: io.BytesIO(json.dumps(payload).encode()))

    response = get_provider('subq').send('subq-savant-1.4', [])

    assert response.text == ''
    assert response.reasoning_tokens == 128000
    assert response.thinking_exhausted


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
