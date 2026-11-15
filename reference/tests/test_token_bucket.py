import pytest

from ratelimit_ref.algorithms.token_bucket import (
    CostExceedsCapacity,
    TokenBucketConfig,
    TokenBucketConfigError,
    take,
)
from tests.conftest import load_vector_cases

CASES = load_vector_cases("token-bucket")


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_token_bucket_vector(case: dict) -> None:
    if "expect_config_error" in case:
        with pytest.raises(TokenBucketConfigError) as raised:
            TokenBucketConfig(**case["config"])
        assert raised.value.code == case["expect_config_error"]
        return

    config = TokenBucketConfig(**case["config"])
    state = None
    for index, op in enumerate(case["ops"]):
        expect = op["expect"]
        if "error" in expect:
            with pytest.raises(CostExceedsCapacity) as raised:
                take(config, state, op["t_ms"], op["cost"])
            assert raised.value.code == expect["error"]
            continue
        decision, state = take(config, state, op["t_ms"], op["cost"])
        actual = {
            "allowed": decision.allowed,
            "remaining_milli": decision.remaining_milli,
            "retry_after_ms": decision.retry_after_ms,
        }
        assert actual == expect, f"operation {index} at t_ms={op['t_ms']}"
