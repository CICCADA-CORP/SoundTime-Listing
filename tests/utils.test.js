import { describe, expect, it } from "vitest";
import {
  cleanDomain,
  fetchHost,
  generateToken,
  isValidDomain,
  MAX_NODE_COUNTER,
  safeCounter,
  truncate,
} from "../src/utils.js";

describe("safeCounter", () => {
  it("accepts non-negative safe integers within the limit", () => {
    expect(safeCounter(0)).toBe(0);
    expect(safeCounter(42)).toBe(42);
    expect(safeCounter(MAX_NODE_COUNTER)).toBe(MAX_NODE_COUNTER);
  });

  it("accepts canonical decimal strings", () => {
    expect(safeCounter("0")).toBe(0);
    expect(safeCounter("42")).toBe(42);
    expect(safeCounter(String(MAX_NODE_COUNTER))).toBe(MAX_NODE_COUNTER);
  });

  it("uses the fallback for invalid strings", () => {
    for (const value of ["", "01", "-1", "1.5", "1e3", " 1", "1\n", "abc"]) {
      expect(safeCounter(value, 7), value).toBe(7);
    }
  });

  it("uses the fallback for negative values and values above the limit", () => {
    expect(safeCounter(-1, 7)).toBe(7);
    expect(safeCounter(MAX_NODE_COUNTER + 1, 7)).toBe(7);
    expect(safeCounter(String(MAX_NODE_COUNTER + 1), 7)).toBe(7);
  });

  it("uses the fallback for floats and unsupported types", () => {
    expect(safeCounter(1.5, 7)).toBe(7);
    expect(safeCounter(Number.MAX_SAFE_INTEGER + 1, 7)).toBe(7);

    for (const value of [null, undefined, true, {}, []]) {
      expect(safeCounter(value, 7)).toBe(7);
    }
  });
});

describe("isValidDomain", () => {
  it("accepts valid hostnames and IPv4 addresses with optional ports", () => {
    const valid = [
      "soundtime.app",
      "node.soundtime.app",
      "sub-1.example.co.uk",
      "localhost",
      "127.0.0.1",
      "EXAMPLE.COM",
      "a-b.c-d.io",
      "music.example.com:8880",
      "51.159.182.207:8880",
      "example.com:1",
      "example.com:65535",
    ];

    for (const domain of valid) {
      expect(isValidDomain(domain), domain).toBe(true);
    }
  });

  it("accepts a hostname up to 253 characters and rejects longer ones", () => {
    const maxLength = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
    expect(maxLength).toHaveLength(253);
    expect(isValidDomain(maxLength)).toBe(true);
    expect(isValidDomain(`${maxLength}:65535`)).toBe(true);
    expect(isValidDomain(`${maxLength}e`)).toBe(false);
    expect(isValidDomain(`${maxLength}e:8880`)).toBe(false);
  });

  it("rejects invalid hostnames", () => {
    const invalid = [
      "",
      " ",
      "node example.com",
      "node.example.com/path",
      ":8880",
      "example.com:0",
      "example.com:65536",
      "example.com:abc",
      "example.com:08",
      "example.com:",
      "example.com:8880/",
      "a:1:2",
      "2001:db8::1",
      "[::1]:8880",
      "256.1.1.1",
      "https://node.example.com",
      "http://node.example.com",
      "-leading.example.com",
      "trailing-.example.com",
      "double..dot.example.com",
      "under_score.example.com",
      ".leadingdot.example.com",
      "trailingdot.example.com.",
      "example.com\n",
      " example.com",
      "example.com ",
    ];

    for (const domain of invalid) {
      expect(isValidDomain(domain), domain).toBe(false);
    }
  });

  it("rejects non-string values", () => {
    for (const value of [null, undefined, 42, {}, []]) {
      expect(isValidDomain(value)).toBe(false);
    }
  });
});

describe("fetchHost", () => {
  it("maps IPv4 literals to sslip.io and preserves an optional port", () => {
    expect(fetchHost("51.158.125.227")).toBe("51-158-125-227.sslip.io");
    expect(fetchHost("51.158.125.227:8880")).toBe("51-158-125-227.sslip.io:8880");
  });

  it("maps IPv4 boundary addresses", () => {
    expect(fetchHost("0.0.0.0")).toBe("0-0-0-0.sslip.io");
    expect(fetchHost("255.255.255.255")).toBe("255-255-255-255.sslip.io");
  });

  it("leaves invalid IPv4 literals, hostnames and localhost unchanged", () => {
    expect(fetchHost("256.1.1.1")).toBe("256.1.1.1");
    expect(fetchHost("node.example.com")).toBe("node.example.com");
    expect(fetchHost("node.example.com:8880")).toBe("node.example.com:8880");
    expect(fetchHost("localhost")).toBe("localhost");
    expect(fetchHost("localhost:8880")).toBe("localhost:8880");
  });
});

describe("cleanDomain", () => {
  it("strips a leading http(s):// scheme and a trailing slash", () => {
    expect(cleanDomain("https://soundtime.app")).toBe("soundtime.app");
    expect(cleanDomain("http://soundtime.app")).toBe("soundtime.app");
    expect(cleanDomain("https://soundtime.app/")).toBe("soundtime.app");
    expect(cleanDomain("http://soundtime.app/")).toBe("soundtime.app");
  });

  it("strips a trailing slash without a scheme and leaves bare domains untouched", () => {
    expect(cleanDomain("soundtime.app/")).toBe("soundtime.app");
    expect(cleanDomain("soundtime.app")).toBe("soundtime.app");
  });

  it("strips a trailing slash after a port before validation", () => {
    const cleaned = cleanDomain("example.com:8880/");
    expect(cleaned).toBe("example.com:8880");
    expect(isValidDomain(cleaned)).toBe(true);
  });
});

describe("truncate", () => {
  it("truncates strings longer than maxLength", () => {
    expect(truncate("hello world", 5)).toBe("hello");
    expect(truncate("a".repeat(150), 100)).toBe("a".repeat(100));
  });

  it("keeps strings within maxLength unchanged", () => {
    expect(truncate("short", 100)).toBe("short");
    expect(truncate("abc", 3)).toBe("abc");
  });

  it("returns non-string values unchanged", () => {
    expect(truncate(null, 5)).toBe(null);
    expect(truncate(undefined, 5)).toBe(undefined);
    expect(truncate(42, 5)).toBe(42);
  });
});

describe("generateToken", () => {
  it("returns a 64-character lowercase hex string", () => {
    for (let i = 0; i < 5; i++) {
      const token = generateToken();
      expect(token).toHaveLength(64);
      expect(token).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("returns a different token on each call", () => {
    expect(generateToken()).not.toBe(generateToken());
  });
});
