import json
from dataclasses import replace

import pytest

from p95bench.providers import PROVIDERS, Price
from scripts import plan_benchmark


def test_plan_benchmark_builds_model_and_tool_shards(monkeypatch, capsys):
    monkeypatch.setenv(
        "MODELS",
        "# requested providers, comma-separated lines are also supported\n"
        "deepseek deepseek-flash, qwen Qwen-Ambassador/Qwen3.8-Max\n",
    )
    monkeypatch.setenv("CAP_USD_PER_MODEL", "40.1234567")
    monkeypatch.setenv("SCENARIOS", "a01, w07")

    assert plan_benchmark.main([]) == 0

    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 2
    models = json.loads(lines[0].removeprefix("models="))
    shards = json.loads(lines[1].removeprefix("shards="))
    assert models == [
        {"provider": "deepseek", "model": "deepseek-flash", "slug": "deepseek-flash",
         "key_env": "DEEPSEEK_API_KEY"},
        {"provider": "qwen", "model": "Qwen-Ambassador/Qwen3.8-Max",
         "slug": "Qwen-Ambassador-Qwen3.8-Max", "key_env": "MODELSCOPE_API_KEY"},
    ]
    assert len(shards) == 8
    assert [shard["tool"] for shard in shards[:4]] == [
        "jmeter", "k6", "locust", "gatling",
    ]
    assert all(shard["cap_usd"] == "10.030864" for shard in shards)
    assert shards[0] == {**models[0], "tool": "jmeter", "cap_usd": "10.030864"}


def test_plan_benchmark_uses_meta_api_key_for_muse_models():
    models, shards = plan_benchmark.build_plan({
        "MODELS": "meta muse-ember-1.1, meta muse-wonder-1.0",
    })

    assert [model["key_env"] for model in models] == ["META_API_KEY"] * 2
    assert [shard["key_env"] for shard in shards] == ["META_API_KEY"] * 8


def test_plan_benchmark_uses_mistral_api_key_for_mistral_models():
    models, shards = plan_benchmark.build_plan({
        "MODELS": "mistral mistral-5-flash, mistral mistral-5-nano",
    })

    assert models == [
        {"provider": "mistral", "model": "mistral-5-flash",
         "slug": "mistral-5-flash", "key_env": "MISTRAL_API_KEY"},
        {"provider": "mistral", "model": "mistral-5-nano",
         "slug": "mistral-5-nano", "key_env": "MISTRAL_API_KEY"},
    ]
    assert [shard["key_env"] for shard in shards] == ["MISTRAL_API_KEY"] * 8


def test_plan_benchmark_accepts_kimi_k3_2_flash():
    models, shards = plan_benchmark.build_plan({"MODELS": "kimi kimi-k3.2-flash"})

    assert models == [{"provider": "kimi", "model": "kimi-k3.2-flash",
                       "slug": "kimi-k3.2-flash", "key_env": "MOONSHOT_API_KEY"}]
    assert [shard["tool"] for shard in shards] == ["jmeter", "k6", "locust", "gatling"]
    assert [shard["key_env"] for shard in shards] == ["MOONSHOT_API_KEY"] * 4


def test_plan_benchmark_accepts_subq_savant_1_5():
    models, shards = plan_benchmark.build_plan({"MODELS": "subq subq-savant-1.5"})

    assert models == [{"provider": "subq", "model": "subq-savant-1.5",
                       "slug": "subq-savant-1.5", "key_env": "SUBQ_API_KEY"}]
    assert [shard["tool"] for shard in shards] == ["jmeter", "k6", "locust", "gatling"]
    assert [shard["key_env"] for shard in shards] == ["SUBQ_API_KEY"] * 4


@pytest.mark.parametrize(
    "models,cap,error",
    [
        ("not-a-provider model", "40", "Unknown provider"),
        ("deepseek unknown-model", "40", "Unknown model"),
        ("deepseek deepseek-flash\ndeepseek deepseek-flash", "40", "Duplicate model"),
        ("", "40", "at least one"),
        ("deepseek deepseek-flash", "not-a-number", "CAP_USD_PER_MODEL"),
        ("deepseek deepseek-flash", "NaN", "CAP_USD_PER_MODEL"),
        ("deepseek deepseek-flash", "0", "CAP_USD_PER_MODEL"),
        ("deepseek deepseek-flash", "401", "at most $100"),
    ],
)
def test_plan_benchmark_rejects_invalid_inputs(monkeypatch, capsys, models, cap, error):
    monkeypatch.setenv("MODELS", models)
    monkeypatch.setenv("CAP_USD_PER_MODEL", cap)
    monkeypatch.delenv("SCENARIOS", raising=False)

    assert plan_benchmark.main([]) == 1
    assert error in capsys.readouterr().err


def test_plan_benchmark_rejects_slug_collisions(monkeypatch, capsys):
    config = replace(
        PROVIDERS["deepseek"],
        prices={"x/y": Price(1, 1, 1), "x-y": Price(1, 1, 1)},
    )
    monkeypatch.setitem(plan_benchmark.PROVIDERS, "deepseek", config)
    monkeypatch.setenv("MODELS", "deepseek x/y\ndeepseek x-y")
    monkeypatch.setenv("CAP_USD_PER_MODEL", "40")

    assert plan_benchmark.main([]) == 1
    assert "Model slug collision: x-y" in capsys.readouterr().err


def test_plan_benchmark_targeted_tasks_limit_tools():
    _, shards = plan_benchmark.build_plan({
        "MODELS": "gemini gemini-4-neon",
        "TASKS": "mx-c01-html-csrf-jmeter,mx-m01-basic-flow-k6",
    })
    assert [shard["tool"] for shard in shards] == ["jmeter", "k6"]
    assert [shard["tasks"] for shard in shards] == [
        "mx-c01-html-csrf-jmeter", "mx-m01-basic-flow-k6",
    ]


def test_plan_benchmark_rejects_unknown_task_id(monkeypatch, capsys):
    monkeypatch.setenv("MODELS", "gemini gemini-4-neon")
    monkeypatch.setenv("TASKS", "not-a-task")

    assert plan_benchmark.main([]) == 1
    assert "Unknown Core task id" in capsys.readouterr().err


def test_plan_benchmark_rejects_unknown_scenario(monkeypatch, capsys):
    monkeypatch.setenv("MODELS", "deepseek deepseek-flash")
    monkeypatch.setenv("CAP_USD_PER_MODEL", "40")
    monkeypatch.setenv("SCENARIOS", "not-a-scenario")

    assert plan_benchmark.main([]) == 1
    assert "Unknown Core scenario code" in capsys.readouterr().err


def test_plan_benchmark_rejects_comma_only_tasks(monkeypatch, capsys):
    monkeypatch.setenv("MODELS", "gemini gemini-4-neon")
    monkeypatch.setenv("TASKS", ",,,")

    assert plan_benchmark.main([]) == 1
    assert "at least one Core task id" in capsys.readouterr().err


def test_plan_benchmark_rejects_conflicting_task_and_scenario_filters():
    with pytest.raises(ValueError, match="do not match the scenario filter"):
        plan_benchmark.build_plan({
            "MODELS": "gemini gemini-4-neon",
            "SCENARIOS": "a01",
            "TASKS": "mx-c01-html-csrf-jmeter",
        })


def test_workflow_template_matches_benchmark_workflow():
    workflow = (plan_benchmark.ROOT / ".github/workflows/benchmark.yml").read_text()
    template = (plan_benchmark.ROOT / "ci/benchmark.yml").read_text()
    assert template == workflow
    assert "TASKS: ${{ inputs.tasks }}" in workflow


@pytest.mark.parametrize("cap", [None, "", "   "])
def test_plan_benchmark_defaults_to_uncapped_shards(cap):
    environment = {"MODELS": "anthropic claude-sonnet-5-5"}
    if cap is not None:
        environment["CAP_USD_PER_MODEL"] = cap
    _, shards = plan_benchmark.build_plan(environment)
    assert len(shards) == 4
    assert all(shard["cap_usd"] == "" for shard in shards)


def test_plan_benchmark_summary_matches_published_tool_scores(capsys):
    run_dir = plan_benchmark.ROOT / "results/p95-core/claude-sonnet-5-5"
    board = json.loads(
        (plan_benchmark.ROOT / "site/src/data/leaderboard-p95-core.json").read_text()
    )
    model = next(item for item in board["models"] if item["model"] == "claude-sonnet-5-5")
    expected = {}
    for tool in plan_benchmark.TOOLS:
        attempts = [item for item in model["per_task_results"] if item["tool"] == tool]
        first = 100 * sum(item["score"] for item in attempts) / len(attempts)
        after = 100 * sum(
            item.get("after_repair_score", item["score"]) for item in attempts
        ) / len(attempts)
        expected[tool] = (f"{first:.1f}", f"{after:.1f}")

    assert plan_benchmark.main(["--summary", str(run_dir)]) == 0
    table = capsys.readouterr().out
    for tool, (first, after) in expected.items():
        assert f"{tool} {first} → {after}" in table


def test_plan_benchmark_summary_rejects_unknown_core_task(tmp_path):
    (tmp_path / "attempts.jsonl").write_text(
        json.dumps({"task_id": "not-a-core-task"}) + "\n"
    )

    with pytest.raises(ValueError, match="not-a-core-task"):
        plan_benchmark._tool_scores(tmp_path)


def test_plan_benchmark_summary_shows_cache_usage(tmp_path):
    (tmp_path / "summary.json").write_text(json.dumps(
        {"input_tokens": 1000, "cached_tokens": 400, "cache_write_tokens": 200, "output_tokens": 50}
    ))
    (tmp_path / "metadata.json").write_text('{"model":"claude-sonnet-5-5"}')
    (tmp_path / "attempts.jsonl").write_text("")

    table = plan_benchmark._summary_markdown(tmp_path)

    assert "| Input tokens | Cache reads | Cache writes | Output tokens |" in table
    assert "| 1,000 | 400 | 200 | 50 |" in table
