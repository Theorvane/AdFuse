import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateSourceInput } from "../src/index.ts";

function expectOk(input: unknown) {
  const result = validateSourceInput(input);
  if (!result.ok) {
    throw new Error(`expected valid source input, got: ${result.errors.join("; ")}`);
  }
  assert.equal(result.ok, true);
  return result.value;
}

function expectErrors(input: unknown): readonly string[] {
  const result = validateSourceInput(input);
  if (result.ok) {
    throw new Error("expected invalid source input");
  }
  assert.equal(result.ok, false);
  return result.errors;
}

describe("validateSourceInput", () => {
  it("accepts a webpage with a URL and title", () => {
    assert.deepEqual(
      expectOk({ kind: "webpage", url: "https://example.com/product", title: "Example Product" }),
      { kind: "webpage", url: "https://example.com/product", title: "Example Product" },
    );
  });

  it("accepts an app URL without optional fields", () => {
    assert.deepEqual(expectOk({ kind: "app", url: "https://apps.example.com/tool" }), {
      kind: "app",
      url: "https://apps.example.com/tool",
    });
  });

  it("accepts a manual with content only", () => {
    assert.deepEqual(expectOk({ kind: "manual", content: "Step 1: install the product." }), {
      kind: "manual",
      content: "Step 1: install the product.",
    });
  });

  it("accepts a source with both url and content", () => {
    const value = expectOk({
      kind: "webpage",
      url: "http://example.com",
      content: "Landing page copy",
    });
    assert.deepEqual(value, {
      kind: "webpage",
      url: "http://example.com",
      content: "Landing page copy",
    });
  });

  it("trims surrounding whitespace from provided fields", () => {
    assert.deepEqual(
      expectOk({
        kind: "manual",
        url: "  https://example.com/docs  ",
        title: "  Getting Started  ",
        content: "\n  Setup instructions  \n",
      }),
      {
        kind: "manual",
        url: "https://example.com/docs",
        title: "Getting Started",
        content: "Setup instructions",
      },
    );
  });

  it("drops unknown fields", () => {
    assert.deepEqual(
      expectOk({
        kind: "webpage",
        url: "https://example.com",
        apiKey: "should-not-leak",
        nested: { secret: true },
      }),
      { kind: "webpage", url: "https://example.com" },
    );
  });

  it("rejects non-object inputs", () => {
    for (const input of [null, undefined, "webpage", 42, true, [], ["webpage"]]) {
      const errors = expectErrors(input);
      assert.deepEqual(errors, ["source input must be an object"]);
    }
  });

  it("rejects a missing kind", () => {
    const errors = expectErrors({ url: "https://example.com" });
    assert.ok(errors.some((error) => error.startsWith("kind is required")));
  });

  it("rejects an unknown or non-string kind", () => {
    for (const kind of ["video", "WEBPAGE", "", 3, null, {}]) {
      const errors = expectErrors({ kind, url: "https://example.com" });
      assert.ok(errors.some((error) => error.startsWith("kind must be one of")));
    }
  });

  it("rejects a source with neither url nor content", () => {
    const errors = expectErrors({ kind: "app", title: "No body" });
    assert.ok(errors.includes("either url or content is required"));
  });

  it("rejects empty or whitespace-only url and content", () => {
    const errors = expectErrors({ kind: "webpage", url: "   ", content: "\n\t " });
    assert.ok(errors.includes("url must not be empty"));
    assert.ok(errors.includes("content must not be empty"));
  });

  it("rejects malformed and non-http(s) URLs", () => {
    for (const url of [
      "not a url",
      "example.com",
      "ftp://example.com/file",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "mailto:hello@example.com",
      "https://",
    ]) {
      const errors = expectErrors({ kind: "webpage", url });
      assert.ok(
        errors.includes("url must be a valid http(s) URL"),
        `expected rejection for ${url}`,
      );
    }
  });

  it("rejects URLs with embedded credentials", () => {
    for (const url of ["https://user:pass@example.com", "https://token@example.com"]) {
      const errors = expectErrors({ kind: "webpage", url });
      assert.ok(errors.includes("url must not contain embedded credentials"));
    }
  });

  it("rejects non-string optional fields", () => {
    const errors = expectErrors({ kind: "app", url: 123, title: {}, content: ["text"] });
    assert.ok(errors.includes("url must be a string"));
    assert.ok(errors.includes("title must be a string"));
    assert.ok(errors.includes("content must be a string"));
  });

  it("rejects empty titles and titles over the length limit", () => {
    assert.ok(
      expectErrors({ kind: "webpage", url: "https://example.com", title: "  " }).includes(
        "title must not be empty",
      ),
    );
    const longTitle = "a".repeat(201);
    assert.ok(
      expectErrors({ kind: "webpage", url: "https://example.com", title: longTitle }).includes(
        "title must be at most 200 characters",
      ),
    );
  });

  it("accepts a title at the length limit", () => {
    const title = "a".repeat(200);
    assert.equal(expectOk({ kind: "webpage", url: "https://example.com", title }).title, title);
  });

  it("rejects URLs over the length limit", () => {
    const url = `https://example.com/${"a".repeat(2040)}`;
    assert.ok(
      expectErrors({ kind: "webpage", url }).includes("url must be at most 2048 characters"),
    );
  });

  it("rejects oversized content", () => {
    const content = "a".repeat(200_001);
    assert.ok(
      expectErrors({ kind: "manual", content }).includes(
        "content must be at most 200000 characters",
      ),
    );
  });
});
