// Limit keys for the local edge, the nginx stand-in for a CDN or gateway.
// Same rules as reference/src/ratelimit_ref/client_ip.py: IPv4 by address,
// IPv4-mapped IPv6 converted to IPv4, native IPv6 by /64, and a /56 key for the
// looser second limit. A key is never empty, because nginx skips the limit for an
// empty key (common check empty-key-decided); only the /56 key is empty, for IPv4.

function expandIpv6(address) {
  var parts = address.split("::");
  var head = parts[0] ? parts[0].split(":") : [];
  var groups = head;
  if (parts.length > 1) {
    var tail = parts[1] ? parts[1].split(":") : [];
    var zeros = [];
    for (var i = head.length + tail.length; i < 8; i++) zeros.push("0");
    groups = head.concat(zeros, tail);
  }
  return groups.map(function (g) { return parseInt(g, 16); });
}

function classify(address) {
  var mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return { v4: mapped[1] };
  if (address.indexOf(":") < 0) return { v4: address };
  return { v6: expandIpv6(address) };
}

function hex(n) { return n.toString(16); }

function ipLimitKey(r) {
  var c = classify(r.remoteAddress);
  if (c.v4) return "ipv4:" + c.v4;
  return "ipv6:" + c.v6.slice(0, 4).map(hex).join(":") + "::/64";
}

function coarseIpLimitKey(r) {
  var c = classify(r.remoteAddress);
  if (c.v4) return "";
  var g = c.v6.slice(0, 4);
  g[3] = g[3] & 0xff00;
  return "ipv6:" + g.map(hex).join(":") + "::/56";
}

// Retry-After of 1 or 2 seconds, so rejected callers do not retry in step.
function retryAfterSeconds(r) {
  return String(1 + Math.floor(Math.random() * 2));
}

export default { ipLimitKey, coarseIpLimitKey, retryAfterSeconds, expandIpv6, classify };
