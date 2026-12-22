import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInvite, parseServer, sessionKey, validRoomCode } from "../src/endpoint.ts";

test("LAN HTTP is opt-in and limited to RFC1918 IPv4 literals", () => {
  for (const ip of ["10.1.1.1", "172.16.1.1", "172.31.1.1", "192.168.43.1"]) {
    const url = `http://${ip}:8787`;
    assert.equal(parseServer(url, true), url);
    assert.throws(() => parseServer(url, false));
  }
  for (const host of ["localhost", "127.0.0.1", "172.15.0.1", "172.32.0.1", "game.example.com", "0xa000001", "010.0.0.1", "192.168.0.1.evil.net", "10.0.0.1:65536"]) {
    assert.throws(() => parseServer(`http://${host}`, true));
  }
});
test("manual WSS uses the HTTPS origin, never accepted for scanned invitations", () => {
  assert.equal(parseServer("WSS://GAME.example.org:443/", false), "https://game.example.org");
  assert.equal(parseServer("wss://game.example.org:8787", true), "https://game.example.org:8787");
  assert.throws(() => parseServer("ws://10.0.0.1", true));
  assert.throws(() => parseInvite("wss://game.example.org/room/0004", true));
});
test("Only canonical game invitation links without credentials or redirects are accepted", () => {
  assert.deepEqual(parseInvite("https://GAME.example.org:443/room/0037", false), {origin: "https://game.example.org", code: "0037"});
  assert.deepEqual(parseInvite("http://10.0.0.5:8787/room/1234", true), {origin: "http://10.0.0.5:8787", code: "1234"});
  for (const bad of ["javascript:alert(1)", "https://user:pwd@game.example.com/room/1234", "https://game.example.com/room/1234?url=evil", "https://game.example.com/room/1234#token", "https://game.example.com/a/../room/1234", "https://game.example.com/room/abc", "https://game.example.com/room/12a4", "https://game.example.com/room/123456", "https://game.example.com/room/ABCDE23", "http://game.example.com/room/0004", "https://localhost/room/0004"]) assert.throws(() => parseInvite(bad, true));
  assert.equal(validRoomCode("AB-C23"), false);
});
test("Native credentials are partitioned by protocol, host and port; browser retains its key", () => {
  const key = sessionKey(true, "https://game.example.org");
  for (const other of ["http://game.example.org", "https://game.example.org:8787", "https://second.example.org"]) assert.notEqual(key, sessionKey(true, other));
  assert.equal(sessionKey(true, null), null);
  assert.equal(sessionKey(false, "http://localhost:8787"), "gxa3.session.v1");
});
