import ipaddress

import pytest

from ratelimit_ref.settings import Settings


def test_no_configuration_trusts_no_proxy(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TRUSTED_PROXY_COUNT", raising=False)
    monkeypatch.delenv("TRUSTED_PROXY_NETWORKS", raising=False)
    settings = Settings()
    assert settings.trusted_proxy_count == 0
    assert settings.trusted_proxy_networks == []


def test_trusting_a_proxy_requires_its_addresses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRUSTED_PROXY_COUNT", "1")
    monkeypatch.delenv("TRUSTED_PROXY_NETWORKS", raising=False)
    with pytest.raises(ValueError, match="TRUSTED_PROXY_NETWORKS"):
        Settings()


def test_trusted_proxy_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TRUSTED_PROXY_COUNT", "1")
    monkeypatch.setenv("TRUSTED_PROXY_NETWORKS", "10.89.0.2/32")
    assert Settings().trusted_proxy_networks == [ipaddress.ip_network("10.89.0.2/32")]
