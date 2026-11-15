"""Token bucket as a pure function of config, state, time and cost.

Credit is held in exact integer units: one token is `period_ms` units and each
millisecond adds `refill_tokens` units. Refill therefore loses no remainder
between calls, and every intermediate value stays below 2**53 so that the
Python, Lua and TypeScript implementations agree exactly (vectors/token-bucket.json).
"""

from dataclasses import dataclass

SAFE_INTEGER_LIMIT = 2**53


class TokenBucketConfigError(ValueError):
    """The configuration cannot be enforced exactly."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


class CostError(ValueError):
    """A cost the limit cannot charge. An error, never a rejection: retrying cannot help."""

    code = "cost_error"


class CostExceedsCapacity(CostError):
    """A request costs more than the bucket can ever hold."""

    code = "cost_exceeds_capacity"


class InvalidCost(CostError):
    """A cost that is not a positive integer. A negative cost would add tokens."""

    code = "invalid_cost"


@dataclass(frozen=True)
class TokenBucketConfig:
    capacity: int
    refill_tokens: int
    period_ms: int

    def __post_init__(self) -> None:
        for name in ("capacity", "refill_tokens", "period_ms"):
            value = getattr(self, name)
            if not isinstance(value, int) or value <= 0:
                raise TokenBucketConfigError("invalid_config", f"{name} must be a positive integer, got {value!r}")
        if self.capacity * self.period_ms * 1000 >= SAFE_INTEGER_LIMIT:
            raise TokenBucketConfigError(
                "exceeds_safe_integer_range",
                "capacity * period_ms * 1000 must stay below 2**53",
            )

    @property
    def capacity_units(self) -> int:
        return self.capacity * self.period_ms

    @property
    def full_refill_ms(self) -> int:
        """Time to refill from empty to full, rounded up."""
        return -(-self.capacity_units // self.refill_tokens)


@dataclass(frozen=True)
class TokenBucketState:
    units: int
    refilled_at_ms: int


@dataclass(frozen=True)
class TokenBucketDecision:
    allowed: bool
    remaining_milli: int
    retry_after_ms: int


def take(
    config: TokenBucketConfig,
    state: TokenBucketState | None,
    now_ms: int,
    cost: int = 1,
) -> tuple[TokenBucketDecision, TokenBucketState]:
    if isinstance(cost, bool) or not isinstance(cost, int) or cost < 1:
        raise InvalidCost(f"cost must be a positive integer, got {cost!r}")
    if cost > config.capacity:
        raise CostExceedsCapacity(f"cost {cost} exceeds capacity {config.capacity}")
    if state is None:
        state = TokenBucketState(units=config.capacity_units, refilled_at_ms=now_ms)

    # A clock that steps back adds nothing, and the stored time never moves back,
    # so the same interval is never credited twice.
    elapsed_ms = min(max(0, now_ms - state.refilled_at_ms), config.full_refill_ms)
    units = min(config.capacity_units, state.units + elapsed_ms * config.refill_tokens)
    refilled_at_ms = max(state.refilled_at_ms, now_ms)

    cost_units = cost * config.period_ms
    if units >= cost_units:
        units -= cost_units
        decision = TokenBucketDecision(True, units * 1000 // config.period_ms, 0)
    else:
        retry_after_ms = -(-(cost_units - units) // config.refill_tokens)
        decision = TokenBucketDecision(False, units * 1000 // config.period_ms, retry_after_ms)
    return decision, TokenBucketState(units=units, refilled_at_ms=refilled_at_ms)
