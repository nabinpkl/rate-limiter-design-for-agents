// Checks the edge's key functions against the same cases as tests/test_client_ip.py.
import { test } from "node:test";
import assert from "node:assert/strict";

import keys from "./client_keys.js";

const cases = [
  ["198.51.100.4", "ipv4:198.51.100.4", ""],
  ["::ffff:198.51.100.4", "ipv4:198.51.100.4", ""],
  ["2001:db8:aa:bb01::1", "ipv6:2001:db8:aa:bb01::/64", "ipv6:2001:db8:aa:bb00::/56"],
  ["2001:db8:aa:bb01:ffff:ffff:ffff:ffff", "ipv6:2001:db8:aa:bb01::/64", "ipv6:2001:db8:aa:bb00::/56"],
  ["2001:db8:aa:bbff::1", "ipv6:2001:db8:aa:bbff::/64", "ipv6:2001:db8:aa:bb00::/56"],
  ["2001:db8::1", "ipv6:2001:db8:0:0::/64", "ipv6:2001:db8:0:0::/56"],
  ["::1", "ipv6:0:0:0:0::/64", "ipv6:0:0:0:0::/56"],
];

for (const [address, key, coarse] of cases) {
  test(`edge keys for ${address}`, () => {
    const r = { remoteAddress: address };
    assert.equal(keys.ipLimitKey(r), key);
    assert.equal(keys.coarseIpLimitKey(r), coarse);
  });
}

test("retry after is one or two seconds", () => {
  for (let i = 0; i < 50; i++) assert.ok(["1", "2"].includes(keys.retryAfterSeconds({})));
});
