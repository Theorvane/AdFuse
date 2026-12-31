import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createAuthService, SESSION_COOKIE_NAME } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import {
  createStudioHttpServer,
  MAX_STUDIO_BODY_BYTES,
  type StudioHttpServer,
} from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type {
  BrandKitInput,
  BrandKitResponse,
  ListSourcesResponse,
  ResetWorkspaceConfigResponse,
  SaveSourceResponse,
  StudioErrorResponse,
  WorkspaceSettingsInput,
  WorkspaceSettingsResponse,
} from "../src/studio.ts";
import { BRAND_PRESETS, BRAND_TONES } from "../src/studio.ts";

interface RunningServer {
  readonly port: number;
  readonly origin: string;
  readonly cookie: string;
  authFetch: typeof fetch;
  stop(): Promise<void>;
}

let activeAuthFetch: typeof fetch = fetch;
const TEST_USER_EMAIL = "http-test@example.com";
const TEST_USER_PASSWORD = "http-test-password-1";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-http-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function startServer(
  t: TestContext,
  dbPath: string,
  staticDir?: string,
): Promise<RunningServer> {
  const db = openStudioDatabase(dbPath);
  const service = createStudioService(db);
  const authService = createAuthService(db);
  const reg = authService.register({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  const authResult = reg.ok
    ? reg
    : authService.login({ email: TEST_USER_EMAIL, password: TEST_USER_PASSWORD });
  const token = authResult.ok ? authResult.token : "";
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
  const server: StudioHttpServer = createStudioHttpServer(
    staticDir === undefined ? { service, authService } : { service, authService, staticDir },
  );
  const { port, origin } = await server.listen(0);
  let closed = false;
  const stop = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    try {
      await server.close();
    } finally {
      db.close();
    }
  };
  const authFetch: RunningServer["authFetch"] = (input, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has("Cookie")) headers.set("Cookie", cookie);
    return fetch(input, { ...init, headers });
  };
  activeAuthFetch = authFetch;
  t.after(stop);
  return { port, origin, cookie, authFetch, stop };
}

interface RawResponse {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

function rawRequest(
  port: number,
  options: {
    readonly method?: string;
    readonly path?: string;
    readonly headers?: Record<string, string>;
    readonly body?: string;
  },
): Promise<RawResponse> {
  return new Promise((resolvePromise, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "GET",
        path: options.path ?? "/",
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolvePromise({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

function sourcesUrl(origin: string, workspaceId: string): string {
  return `${origin}/api/workspaces/${encodeURIComponent(workspaceId)}/sources`;
}

async function postSource(
  origin: string,
  workspaceId: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return await activeAuthFetch(sourcesUrl(origin, workspaceId), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("studio HTTP transport", () => {
  it("serves loopback API reads, same-origin creates, and explicit samples", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));

    const listResponse = await server.authFetch(sourcesUrl(server.origin, "growth"));
    assert.equal(listResponse.status, 200);
    assert.equal(listResponse.headers.get("cache-control"), "no-store");
    const listed = (await listResponse.json()) as ListSourcesResponse;
    assert.equal(listed.sources.length, 2);

    const subpathList = await server.authFetch(
      `${server.origin}/studio/api/workspaces/growth/sources`,
    );
    assert.equal(subpathList.status, 200);
    const listedSubpath = (await subpathList.json()) as ListSourcesResponse;
    assert.equal(listedSubpath.sources.length, 2);

    const createResponse = await postSource(server.origin, "growth", {
      input: {
        kind: "app",
        url: "https://example.com/app",
        title: "Example App",
        content: "Pasted app facts stored locally.",
      },
    });
    assert.equal(createResponse.status, 201);
    const created = (await createResponse.json()) as SaveSourceResponse;
    assert.equal(created.source.workspaceId, "growth");
    assert.equal(created.source.revision, 1);
    assert.equal(created.source.provenance, "pasted");

    const urlOnly = await postSource(server.origin, "growth", {
      input: { kind: "webpage", url: "https://example.com/only" },
    });
    assert.equal(urlOnly.status, 400);
    const urlOnlyError = (await urlOnly.json()) as StudioErrorResponse;
    assert.equal(urlOnlyError.error.code, "invalid");
    assert.match(
      urlOnlyError.error.message,
      /URL-only input needs pasted text or an explicit sample/,
    );
    assert.ok(urlOnlyError.error.issues?.some((issue) => issue.includes("explicit sample option")));

    const sample = await postSource(server.origin, "growth", {
      input: { kind: "webpage", url: "https://example.com/only" },
      useSample: true,
    });
    assert.equal(sample.status, 201);
    const sampled = (await sample.json()) as SaveSourceResponse;
    assert.equal(sampled.source.provenance, "explicit-sample");
    assert.equal(sampled.source.url, "https://example.com/only");

    const after = await server.authFetch(sourcesUrl(server.origin, "growth"));
    const afterList = (await after.json()) as ListSourcesResponse;
    assert.equal(afterList.sources.length, 4);
  });

  it("rejects non-loopback hosts, cross-origin writes, malformed bodies, and oversized requests", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));

    const badHost = await rawRequest(server.port, {
      path: "/api/workspaces/growth/sources",
      headers: { Host: "evil.example" },
    });
    assert.equal(badHost.status, 403);
    assert.equal((JSON.parse(badHost.body) as StudioErrorResponse).error.code, "invalid");

    const crossOriginRead = await rawRequest(server.port, {
      path: "/api/workspaces/growth/sources",
      headers: { Host: `127.0.0.1:${server.port}`, Origin: "http://example.invalid" },
    });
    assert.equal(crossOriginRead.status, 403);

    const missingOriginWrite = await rawRequest(server.port, {
      method: "POST",
      path: "/api/workspaces/growth/sources",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { kind: "manual", content: "no origin" } }),
    });
    assert.equal(missingOriginWrite.status, 403);

    const crossOriginWrite = await postSource(
      server.origin,
      "growth",
      { input: { kind: "manual", content: "cross origin" } },
      { Origin: "http://127.0.0.1:9" },
    );
    assert.equal(crossOriginWrite.status, 403);

    const crossHostOrigin = await postSource(
      server.origin,
      "growth",
      { input: { kind: "manual", content: "other host" } },
      { Origin: `http://localhost:${server.port}` },
    );
    assert.equal(crossHostOrigin.status, 403);

    const malformed = await server.authFetch(sourcesUrl(server.origin, "growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.equal(((await malformed.json()) as StudioErrorResponse).error.code, "invalid");

    const wrongType = await server.authFetch(sourcesUrl(server.origin, "growth"), {
      method: "POST",
      headers: { "Content-Type": "text/plain", Origin: server.origin },
      body: JSON.stringify({ input: { kind: "manual", content: "text" } }),
    });
    assert.equal(wrongType.status, 415);

    const emptyBody = await server.authFetch(sourcesUrl(server.origin, "growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: "",
    });
    assert.equal(emptyBody.status, 400);

    const oversizedPayload = JSON.stringify({
      input: { kind: "manual", content: "x".repeat(MAX_STUDIO_BODY_BYTES) },
    });
    const oversized = await server.authFetch(sourcesUrl(server.origin, "growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: oversizedPayload,
    });
    assert.equal(oversized.status, 413);
    assert.equal(((await oversized.json()) as StudioErrorResponse).error.code, "invalid");

    const chunkedOversized = await rawRequest(server.port, {
      method: "POST",
      path: "/api/workspaces/growth/sources",
      headers: {
        "Content-Type": "application/json",
        Origin: server.origin,
        Cookie: server.cookie,
        "Transfer-Encoding": "chunked",
      },
      body: oversizedPayload,
    });
    assert.equal(chunkedOversized.status, 413);

    const badEncoding = await rawRequest(server.port, {
      path: "/api/workspaces/%E0%A4%A/sources",
      headers: { Cookie: server.cookie },
    });
    assert.equal(badEncoding.status, 400);

    const methodNotAllowed = await server.authFetch(sourcesUrl(server.origin, "growth"), {
      method: "DELETE",
      headers: { Origin: server.origin },
    });
    assert.equal(methodNotAllowed.status, 405);
    assert.equal(methodNotAllowed.headers.get("allow"), "GET, POST");

    const unknownRoute = await server.authFetch(`${server.origin}/api/unknown`, {
      headers: { Origin: server.origin },
    });
    assert.equal(unknownRoute.status, 404);

    const list = await server.authFetch(sourcesUrl(server.origin, "growth"));
    const listed = (await list.json()) as ListSourcesResponse;
    assert.equal(listed.sources.length, 2);
  });

  it("rejects stale revisions and cross-workspace edits over HTTP", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));

    const createResponse = await postSource(server.origin, "growth", {
      input: { kind: "manual", content: "Initial facts" },
    });
    assert.equal(createResponse.status, 201);
    const created = (await createResponse.json()) as SaveSourceResponse;

    const editResponse = await postSource(server.origin, "growth", {
      sourceId: created.source.id,
      expectedRevision: 1,
      input: { kind: "manual", content: "Corrected facts" },
    });
    assert.equal(editResponse.status, 200);
    const edited = (await editResponse.json()) as SaveSourceResponse;
    assert.equal(edited.source.revision, 2);

    const staleResponse = await postSource(server.origin, "growth", {
      sourceId: created.source.id,
      expectedRevision: 1,
      input: { kind: "manual", content: "Stale overwrite" },
    });
    assert.equal(staleResponse.status, 409);
    assert.equal(((await staleResponse.json()) as StudioErrorResponse).error.code, "conflict");

    const crossWorkspace = await postSource(server.origin, "launch", {
      sourceId: created.source.id,
      expectedRevision: 2,
      input: { kind: "manual", content: "Cross workspace edit" },
    });
    assert.equal(crossWorkspace.status, 409);
    assert.equal(((await crossWorkspace.json()) as StudioErrorResponse).error.code, "conflict");

    const launchListResponse = await server.authFetch(sourcesUrl(server.origin, "launch"));
    const launchList = (await launchListResponse.json()) as ListSourcesResponse;
    assert.deepEqual(launchList.sources, []);

    const launchCreated = await postSource(server.origin, "launch", {
      input: { kind: "app", url: "https://example.com/launch", content: "Launch facts" },
    });
    assert.equal(launchCreated.status, 201);

    const growthAfter = await server.authFetch(sourcesUrl(server.origin, "growth"));
    const growthList = (await growthAfter.json()) as ListSourcesResponse;
    assert.equal(
      growthList.sources.some((source) => source.content === "Launch facts"),
      false,
    );
  });

  it("serves built assets on loopback with safe subpath resolution", async (t) => {
    const dir = createTempDir(t);
    const staticDir = join(dir, "dist");
    mkdirSync(join(staticDir, "assets"), { recursive: true });
    writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>Studio</title>");
    writeFileSync(join(staticDir, "assets", "app.js"), "console.log('studio');");
    const server = await startServer(t, join(dir, "studio.sqlite"), staticDir);

    const root = await fetch(`${server.origin}/`);
    assert.equal(root.status, 200);
    assert.match(root.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await root.text(), /Studio/);

    const studioRoot = await fetch(`${server.origin}/studio/`);
    assert.equal(studioRoot.status, 200);
    assert.match(await studioRoot.text(), /Studio/);

    const asset = await fetch(`${server.origin}/studio/assets/app.js`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type") ?? "", /text\/javascript/);

    const redirect = await rawRequest(server.port, { path: "/studio" });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.location, "/studio/");

    const missing = await fetch(`${server.origin}/assets/missing.js`);
    assert.equal(missing.status, 404);

    const traversal = await rawRequest(server.port, {
      path: "/studio/assets/%2e%2e%2f%2e%2e%2fpackage.json",
    });
    assert.equal(traversal.status, 404);

    const staticPost = await fetch(`${server.origin}/studio/`, {
      method: "POST",
      headers: { Origin: server.origin },
    });
    assert.equal(staticPost.status, 405);

    const staticCrossOrigin = await rawRequest(server.port, {
      path: "/studio/",
      headers: { Origin: "http://example.invalid" },
    });
    assert.equal(staticCrossOrigin.status, 403);
  });

  it("keeps persisted sources across a server restart and shared service lifecycle", async (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "studio.sqlite");
    const first = await startServer(t, dbPath);
    const createResponse = await postSource(first.origin, "launch", {
      input: {
        kind: "webpage",
        url: "https://example.com/restart",
        title: "Restart Test",
        content: "Facts persisted across restart.",
      },
    });
    assert.equal(createResponse.status, 201);
    const created = (await createResponse.json()) as SaveSourceResponse;
    await first.stop();

    const second = await startServer(t, dbPath);
    const listResponse = await second.authFetch(sourcesUrl(second.origin, "launch"));
    assert.equal(listResponse.status, 200);
    const listed = (await listResponse.json()) as ListSourcesResponse;
    assert.deepEqual(
      listed.sources.map((source) => [source.id, source.title, source.revision]),
      [[created.source.id, "Restart Test", 1]],
    );
  });

  it("runs the injected StudioClient contract against the real HTTP transport", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));
    const browserLikeFetch: typeof fetch = (input, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      if (method !== "GET" && method !== "HEAD") headers.set("Origin", server.origin);
      return server.authFetch(input, { ...init, headers });
    };
    const client = createStudioClient({
      fetch: browserLikeFetch,
      apiBase: "./api/",
      documentBase: `${server.origin}/`,
    });

    const growth = await client.listSources("growth");
    assert.equal(growth.length, 2);

    const created = await client.saveSource("growth", {
      kind: "app",
      url: "https://example.com/client-app",
      title: "Client App",
      content: "Pasted facts from the client contract test.",
    });
    assert.equal(created.revision, 1);
    assert.equal(created.provenance, "pasted");

    const edited = await client.saveSource(
      "growth",
      { kind: "app", title: "Client App Edited", content: "Edited facts." },
      { sourceId: created.id, expectedRevision: 1 },
    );
    assert.equal(edited.revision, 2);
    assert.equal(edited.title, "Client App Edited");

    await assert.rejects(
      async () =>
        await client.saveSource(
          "growth",
          { kind: "app", content: "Stale" },
          { sourceId: created.id, expectedRevision: 1 },
        ),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "conflict");
        return true;
      },
    );

    await assert.rejects(
      async () =>
        await client.saveSource("growth", {
          kind: "webpage",
          url: "javascript:alert(1)",
          content: "bad url",
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "invalid");
        assert.ok(error.issues?.some((issue) => issue.includes("valid http(s) URL")));
        return true;
      },
    );

    const sampled = await client.saveSource(
      "launch",
      { kind: "webpage", url: "https://example.com/sample" },
      { useSample: true },
    );
    assert.equal(sampled.workspaceId, "launch");
    assert.equal(sampled.provenance, "explicit-sample");

    const growthAfter = await client.listSources("growth");
    assert.equal(
      growthAfter.some((source) => source.id === sampled.id),
      false,
    );
    assert.deepEqual(await client.listSources("launch"), [sampled]);

    await assert.rejects(
      async () => await client.listSources("growth/../launch"),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "invalid");
        return true;
      },
    );
  });

  it("serves brand kit and settings endpoints with validation, conflicts, and isolated reset", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));
    const brandUrl = (workspaceId: string) =>
      `${server.origin}/api/workspaces/${workspaceId}/brand`;
    const settingsUrl = (workspaceId: string) =>
      `${server.origin}/api/workspaces/${workspaceId}/settings`;
    const resetUrl = (workspaceId: string) =>
      `${server.origin}/api/workspaces/${workspaceId}/reset`;

    const growthBrandResponse = await server.authFetch(brandUrl("growth"));
    assert.equal(growthBrandResponse.status, 200);
    const growthBrand = (await growthBrandResponse.json()) as BrandKitResponse;
    assert.equal(growthBrand.brandKit.preset, "theorvane");
    assert.equal(growthBrand.brandKit.revision, 1);

    const launchSettingsResponse = await server.authFetch(
      `${server.origin}/studio/api/workspaces/launch/settings`,
    );
    assert.equal(launchSettingsResponse.status, 200);
    const launchSettings = (await launchSettingsResponse.json()) as WorkspaceSettingsResponse;
    assert.equal(launchSettings.settings.scheduleTimezone, "Asia/Seoul");
    assert.equal(launchSettings.settings.externalHosting, false);

    const brandInput: BrandKitInput = {
      name: "HTTP Brand",
      accent: "#123456",
      ink: "#101010",
      paper: "#FFFFFF",
      tone: BRAND_TONES[1],
      mediaAssets: [{ kind: "document", label: "Brief", filename: "brief.pdf" }],
    };
    const saveBrand = await server.authFetch(brandUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ expectedRevision: 1, input: brandInput }),
    });
    assert.equal(saveBrand.status, 200);
    const savedBrand = (await saveBrand.json()) as BrandKitResponse;
    assert.equal(savedBrand.brandKit.revision, 2);
    assert.equal(savedBrand.brandKit.preset, "custom");
    assert.equal(savedBrand.brandKit.name, "HTTP Brand");

    const staleBrand = await server.authFetch(brandUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 1,
        input: { ...brandInput, name: "Stale" },
      }),
    });
    assert.equal(staleBrand.status, 409);
    assert.equal(((await staleBrand.json()) as StudioErrorResponse).error.code, "conflict");

    const invalidBrand = await server.authFetch(brandUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 2,
        input: {
          ...brandInput,
          mediaAssets: [{ kind: "image", label: "Bad", filename: "../escape.png" }],
        },
      }),
    });
    assert.equal(invalidBrand.status, 400);
    const invalidBrandError = (await invalidBrand.json()) as StudioErrorResponse;
    assert.equal(invalidBrandError.error.code, "invalid");
    assert.ok(
      invalidBrandError.error.issues?.some((issue) => issue.includes("safe local filename")),
    );

    const launchBrand = await server.authFetch(brandUrl("launch"));
    const launchBrandBody = (await launchBrand.json()) as BrandKitResponse;
    assert.equal(launchBrandBody.brandKit.revision, 1);
    assert.equal(launchBrandBody.brandKit.name, "Theorvane Launch");

    const settingsInput: WorkspaceSettingsInput = {
      defaultFormats: ["1:1", "4:5"],
      scheduleTimezone: "Asia/Seoul",
      scheduleSlotMinutes: 30,
      connections: { youtube: false, instagram: true, tiktok: true },
      monthlyBudgetKrw: 500000,
      externalHosting: false,
    };
    const invalidSettings = await server.authFetch(settingsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 1,
        input: { ...settingsInput, externalHosting: true },
      }),
    });
    assert.equal(invalidSettings.status, 400);
    assert.ok(
      ((await invalidSettings.json()) as StudioErrorResponse).error.issues?.some((issue) =>
        issue.includes("externalHosting"),
      ),
    );

    const saveSettings = await server.authFetch(settingsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ expectedRevision: 1, input: settingsInput }),
    });
    assert.equal(saveSettings.status, 200);
    const savedSettings = (await saveSettings.json()) as WorkspaceSettingsResponse;
    assert.equal(savedSettings.settings.revision, 2);
    assert.deepEqual(savedSettings.settings.defaultFormats, ["1:1", "4:5"]);
    assert.equal(savedSettings.settings.monthlyBudgetKrw, 500000);

    const wrongReset = await server.authFetch(resetUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ expectedBrandRevision: 2, expectedSettingsRevision: 1 }),
    });
    assert.equal(wrongReset.status, 409);
    assert.equal(((await wrongReset.json()) as StudioErrorResponse).error.code, "conflict");

    const reset = await server.authFetch(resetUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ expectedBrandRevision: 2, expectedSettingsRevision: 2 }),
    });
    assert.equal(reset.status, 200);
    const resetBody = (await reset.json()) as ResetWorkspaceConfigResponse;
    assert.equal(resetBody.brandKit.name, "Theorvane");
    assert.equal(resetBody.brandKit.revision, 3);
    assert.deepEqual(resetBody.settings.defaultFormats, ["9:16", "16:9", "1:1"]);
    assert.equal(resetBody.settings.revision, 3);
    assert.equal(resetBody.settings.monthlyBudgetKrw, 300000);

    const getMethodNotAllowed = await server.authFetch(resetUrl("growth"));
    assert.equal(getMethodNotAllowed.status, 405);
    assert.equal(getMethodNotAllowed.headers.get("allow"), "POST");
  });

  it("runs the injected StudioClient brand/settings contract against real HTTP", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));
    const browserLikeFetch: typeof fetch = (input, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      if (method !== "GET" && method !== "HEAD") headers.set("Origin", server.origin);
      return server.authFetch(input, { ...init, headers });
    };
    const client = createStudioClient({
      fetch: browserLikeFetch,
      apiBase: "./api/",
      documentBase: `${server.origin}/`,
    });

    const growthBrand = await client.getBrandKit("growth");
    const launchBrand = await client.getBrandKit("launch");
    assert.equal(growthBrand.preset, "theorvane");
    assert.equal(launchBrand.preset, "mono");
    assert.equal(growthBrand.name, "Theorvane");
    assert.equal(launchBrand.name, "Theorvane Launch");

    const savedBrand = await client.saveBrandKit(
      "growth",
      {
        name: "Client Brand",
        accent: BRAND_PRESETS.theorvane.accent,
        ink: BRAND_PRESETS.theorvane.ink,
        paper: BRAND_PRESETS.theorvane.paper,
        tone: BRAND_TONES[0],
        mediaAssets: [{ kind: "logo", label: "Logo", filename: "client-logo.svg" }],
      },
      { expectedRevision: 1 },
    );
    assert.equal(savedBrand.revision, 2);
    assert.equal(savedBrand.name, "Client Brand");
    assert.equal(savedBrand.preset, "theorvane");

    await assert.rejects(
      async () =>
        await client.saveBrandKit(
          "growth",
          {
            name: "Stale",
            accent: BRAND_PRESETS.theorvane.accent,
            ink: BRAND_PRESETS.theorvane.ink,
            paper: BRAND_PRESETS.theorvane.paper,
            tone: BRAND_TONES[0],
            mediaAssets: [],
          },
          { expectedRevision: 1 },
        ),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "conflict");
        return true;
      },
    );

    await assert.rejects(
      async () =>
        await client.saveBrandKit(
          "growth",
          {
            name: "Unsafe",
            accent: "#000000",
            ink: "#111111",
            paper: "#FFFFFF",
            tone: BRAND_TONES[0],
            mediaAssets: [
              { kind: "logo", label: "Bad", filename: "https://example.invalid/a.svg" },
            ],
          },
          { expectedRevision: 2 },
        ),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "invalid");
        assert.ok(error.issues?.some((issue) => issue.includes("safe local filename")));
        return true;
      },
    );

    const growthSettings = await client.getSettings("growth");
    assert.equal(growthSettings.scheduleSlotMinutes, 15);
    const savedSettings = await client.saveSettings(
      "growth",
      {
        defaultFormats: ["9:16", "4:5"],
        scheduleTimezone: "Asia/Seoul",
        scheduleSlotMinutes: 60,
        connections: { youtube: false, instagram: false, tiktok: true },
        monthlyBudgetKrw: 250000,
        externalHosting: false,
      },
      { expectedRevision: 1 },
    );
    assert.equal(savedSettings.revision, 2);
    assert.deepEqual(savedSettings.defaultFormats, ["9:16", "4:5"]);
    assert.equal(savedSettings.monthlyBudgetKrw, 250000);

    const reset = await client.resetWorkspaceConfig("growth", {
      expectedBrandRevision: 2,
      expectedSettingsRevision: 2,
    });
    assert.equal(reset.brandKit.name, "Theorvane");
    assert.equal(reset.brandKit.revision, 3);
    assert.equal(reset.settings.scheduleSlotMinutes, 15);
    assert.equal(reset.settings.revision, 3);

    const launchAfter = await client.getBrandKit("launch");
    assert.equal(launchAfter.revision, 1);
    assert.equal(launchAfter.name, "Theorvane Launch");
  });
});
