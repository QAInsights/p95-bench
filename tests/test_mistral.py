import io
import json

import pytest

from p95bench.cli import main
from p95bench.providers import PROVIDERS, DeepSeekResponse, Mistral, get_provider
from p95bench.runner import SYSTEM_PROMPT


def sse_response(*chunks):
    lines = [f"data: {json.dumps(chunk)}\n\n" for chunk in chunks]
    lines.append("data: [DONE]\n\n")
    return io.BytesIO("".join(lines).encode())


def test_flash_streaming_payload_text_chunks_and_cost(monkeypatch):
    monkeypatch.setenv('MISTRAL_API_KEY', 'test-key')
    provider = get_provider('mistral')
    assert type(provider) is Mistral
    assert provider.config.temperature is None
    model = 'mistral-5-flash'
    messages = [{'role': 'system', 'content': SYSTEM_PROMPT},
                {'role': 'user', 'content': 'Return only 10'}]

    def request(req, timeout):
        assert req.full_url == 'https://api.mistral.ai/v1/chat/completions'
        assert req.get_method() == 'POST'
        assert req.get_header('Authorization') == 'Bearer test-key'
        assert timeout == 600
        body = json.loads(req.data)
        cache_key = body.pop('prompt_cache_key')
        assert cache_key.startswith('p95bench-')
        assert len(cache_key) == len('p95bench-') + 24
        assert body == {
            'model': model, 'messages': messages,
            'max_tokens': 128000, 'reasoning_effort': 'high', 'stream': True,
        }
        return sse_response(
            {'choices': [{'delta': {'content': [
                {'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'private'}]},
            ]}}], 'usage': None},
            {'choices': [{'delta': {'content': [
                {'type': 'thinking', 'thinking': [{'type': 'text', 'text': ' reasoning'}]},
            ]}}], 'usage': None},
            {'choices': [{'delta': {'content': [
                {'type': 'thinking', 'thinking': [], 'signature': 'sig-1'},
                {'type': 'text', 'text': '1'},
            ]}}], 'usage': None},
            {'choices': [{'delta': {'content': '0'}, 'finish_reason': 'stop'}], 'usage': None},
            {'choices': [], 'usage': {
                'prompt_tokens': 100, 'completion_tokens': 20,
                'prompt_tokens_details': {'cached_tokens': 64},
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
    assert response.cached_tokens == 64
    assert response.latency_seconds == .5
    assert response.finish_reason == 'stop'
    assert response.conversation_content == [
        {'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'private reasoning'}],
         'signature': 'sig-1'},
        {'type': 'text', 'text': '10'},
    ]
    price = PROVIDERS['mistral'].prices[model]
    assert (price.input, price.cached, price.output) == (.21, .025, .60)
    assert price.cost(response) == pytest.approx((36 * .21 + 64 * .025 + 20 * .60) / 1_000_000)


def test_nano_price_uses_same_output_cap_and_reasoning_payload():
    price = PROVIDERS['mistral'].prices['mistral-5-nano']
    assert (price.input, price.cached, price.output) == (.105, .0125, .30)
    assert PROVIDERS['mistral'].output_cap('mistral-5-nano') == 128000
    assert PROVIDERS['mistral'].request_extra('mistral-5-nano') == {
        'max_tokens': 128000, 'reasoning_effort': 'high', 'stream': True,
    }


def test_stream_replay_preserves_multiple_signed_thinking_blocks():
    events = [
        [{'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'first '}]}],
        [{'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'block'}],
          'signature': 'sig-1'}],
        [{'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'second block'}]}],
        [{'type': 'thinking', 'thinking': [], 'signature': 'sig-2'},
         {'type': 'text', 'text': 'answer'}],
    ]

    assert Mistral._stream_conversation_content(events) == [
        {'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'first block'}],
         'signature': 'sig-1'},
        {'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'second block'}],
         'signature': 'sig-2'},
        {'type': 'text', 'text': 'answer'},
    ]

def test_prompt_cache_key_is_stable_for_repair_and_unique_per_task():
    provider = Mistral(PROVIDERS['mistral'])
    initial = [{'role': 'system', 'content': 'system'}, {'role': 'user', 'content': 'task one'}]
    repair = initial + [{'role': 'assistant', 'content': 'bad'},
                        {'role': 'user', 'content': 'fix it'}]
    other_task = [{'role': 'system', 'content': 'system'},
                  {'role': 'user', 'content': 'task two'}]

    first_key = provider._request_body('mistral-5-flash', initial)['prompt_cache_key']

    assert provider._request_body('mistral-5-flash', repair)['prompt_cache_key'] == first_key
    assert provider._request_body('mistral-5-flash', other_task)['prompt_cache_key'] != first_key


def test_nonstream_chunked_message_extracts_answer_and_preserves_conversation(monkeypatch):
    monkeypatch.setenv('MISTRAL_API_KEY', 'test-key')
    provider = Mistral(PROVIDERS['mistral'])
    content = [
        {'type': 'thinking', 'thinking': [{'type': 'text', 'text': 'private reasoning'}],
         'signature': 'sig-1'},
        {'type': 'text', 'text': '```xml\n'},
        {'type': 'text', 'text': '<jmeterTestPlan/>'},
    ]
    monkeypatch.setattr(provider, '_request', lambda *args: {
        'choices': [{'message': {'content': content}, 'finish_reason': 'stop'}],
        'usage': {'prompt_tokens': 10, 'completion_tokens': 5},
    })

    response = provider.send('mistral-5-flash', [])

    assert response.text == '```xml\n<jmeterTestPlan/>'
    assert response.conversation_content == content
    assert response.conversation_content is not content


def test_stream_without_usage_retries_as_transport_error(monkeypatch):
    monkeypatch.setenv('MISTRAL_API_KEY', 'test-key')
    monkeypatch.setattr('p95bench.providers.time.sleep', lambda _: None)
    calls = []

    def request(req, timeout):
        calls.append(req)
        if len(calls) == 1:
            return sse_response({'choices': [{'delta': {'content': '10'}}]})
        return sse_response(
            {'choices': [{'delta': {'content': '10'}, 'finish_reason': 'stop'}]},
            {'choices': [], 'usage': {'prompt_tokens': 10, 'completion_tokens': 2}},
        )

    monkeypatch.setattr('urllib.request.urlopen', request)
    response = get_provider('mistral').send('mistral-5-flash', [])

    assert len(calls) == 2
    assert response.text == '10'
    assert response.conversation_content == '10'
    assert (response.input_tokens, response.output_tokens) == (10, 2)


def test_missing_key_and_unknown_price(monkeypatch, tmp_path, capsys):
    monkeypatch.delenv('MISTRAL_API_KEY', raising=False)
    with pytest.raises(ValueError, match='Set MISTRAL_API_KEY'):
        get_provider('mistral').send('mistral-5-flash', [])

    def request(*args, **kwargs):
        pytest.fail('Unknown price must fail before network access')

    monkeypatch.setattr('urllib.request.urlopen', request)
    assert main(['run', '--provider', 'mistral', '--model', 'unknown',
                 '--out', str(tmp_path / 'results')]) == 1
    assert 'Unknown model price' in capsys.readouterr().err
    assert not (tmp_path / 'results').exists()
