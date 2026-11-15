import json
from pathlib import Path

import pytest

VECTORS_DIR = Path(__file__).resolve().parents[2] / "vectors"


def load_vector_cases(algorithm: str) -> list[dict]:
    return json.loads((VECTORS_DIR / f"{algorithm}.json").read_text())["cases"]


@pytest.fixture
def vectors_dir() -> Path:
    return VECTORS_DIR
