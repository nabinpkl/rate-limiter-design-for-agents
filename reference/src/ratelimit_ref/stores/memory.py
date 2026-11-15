"""In-process bucket store with a bound on the number of keys.

Per-process state: under several workers each has its own copy, so the limit is
multiplied by the worker count (identity-limit-one-server/shared-count). At the
bound the least recently used key is evicted, which resets that caller.
"""

from collections import OrderedDict

from ratelimit_ref.algorithms.token_bucket import TokenBucketConfig, TokenBucketDecision, TokenBucketState, take


class MemoryBucketStore:
    def __init__(self, config: TokenBucketConfig, max_keys: int) -> None:
        if max_keys <= 0:
            raise ValueError("max_keys must be positive")
        self._config = config
        self._max_keys = max_keys
        self._states: OrderedDict[str, TokenBucketState] = OrderedDict()

    def take(self, key: str, now_ms: int, cost: int = 1) -> TokenBucketDecision:
        decision, state = take(self._config, self._states.get(key), now_ms, cost)
        self._states[key] = state
        self._states.move_to_end(key)
        if len(self._states) > self._max_keys:
            self._states.popitem(last=False)
        return decision
