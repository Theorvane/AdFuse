import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import type {
  BrandKit,
  BrandKitInput,
  WorkspaceSettings,
  WorkspaceSettingsInput,
} from "../src/studio.ts";

interface RecordedCall {
  readonly url: string;
  readonly init: RequestInit;
}

function createFetchStub(responses: readonly (Response | Error)[]): {
  readonly fetchFn: typeof fetch;
  readonly calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let index = 0;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init: init ?? {} });
    const response = responses[index];
    index += 1;
    if (response === undefined) throw new Error("Unexpected fetch call in test");
    if (response instanceof Error) throw response;
    return response;
  }) as typeof fetch;
  return { fetchFn, calls };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function brandKit(overrides: Partial<BrandKit> = {}): BrandKit {
  return {
    workspaceId: "growth",
    preset: "theorvane",
    name: "Theorvane",
    accent: "#EA1C6F",
    ink: "#17131A",
    paper: "#F7F3EC",
    tone: "단정하고 단호한 에디토리얼",
    mediaAssets: [{ kind: "logo", label: "Logo", filename: "logo.svg" }],
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function settings(overrides: Partial<WorkspaceSettings> = {}): WorkspaceSettings {
  return {
    workspaceId: "growth",
    defaultFormats: ["9:16", "16:9", "1:1"],
    scheduleTimezone: "Asia/Seoul",
    scheduleSlotMinutes: 15,
    connections: { youtube: true, instagram: true, tiktok: false },
    monthlyBudgetKrw: 300000,
    externalHosting: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

const brandInput: BrandKitInput = {
  name: "Custom Brand",
  accent: "#112233",
  ink: "#101010",
  paper: "#F0F0F0",
  tone: "친근하고 명확한 설명형",
  mediaAssets: [{ kind: "image", label: "Hero", filename: "hero.png" }],
};

const settingsInput: WorkspaceSettingsInput = {
  defaultFormats: ["1:1", "4:5"],
  scheduleTimezone: "Asia/Seoul",
  scheduleSlotMinutes: 30,
  connections: { youtube: false, instagram: true, tiktok: true },
  monthlyBudgetKrw: 450000,
  externalHosting: false,
};

describe("StudioClient brand and settings contract", () => {
  it("reads and saves brand kits with revision validation", async () => {
    const first = brandKit();
    const second = brandKit({
      preset: "custom",
      name: "Custom Brand",
      accent: "#112233",
      ink: "#101010",
      paper: "#F0F0F0",
      tone: "친근하고 명확한 설명형",
      mediaAssets: brandInput.mediaAssets,
      revision: 2,
    });
    const stub = createFetchStub([
      jsonResponse(200, { brandKit: first }),
      jsonResponse(200, { brandKit: second }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      documentBase: "http://127.0.0.1:4173/studio/",
    });

    assert.deepEqual(await client.getBrandKit("growth"), first);
    assert.equal(stub.calls[0]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/brand");
    assert.equal(stub.calls[0]?.init.method, "GET");
    assert.equal(stub.calls[0]?.init.credentials, "same-origin");

    assert.deepEqual(
      await client.saveBrandKit("growth", brandInput, { expectedRevision: 1 }),
      second,
    );
    assert.equal(stub.calls[1]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/brand");
    assert.equal(stub.calls[1]?.init.method, "POST");
    assert.equal(stub.calls[1]?.init.credentials, "same-origin");
    assert.deepEqual(stub.calls[1]?.init.headers, {
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    assert.deepEqual(JSON.parse(String(stub.calls[1]?.init.body)), {
      expectedRevision: 1,
      input: brandInput,
    });
  });

  it("rejects malformed brand responses and revision mismatches", async () => {
    const invalidBrandPayloads: unknown[] = [
      {},
      { brandKit: null },
      { brandKit: brandKit({ workspaceId: "launch" }) },
      { brandKit: brandKit({ preset: "custom" }) },
      { brandKit: brandKit({ preset: "theorvane", accent: "#000000" }) },
      { brandKit: brandKit({ accent: "#FFF" }) },
      { brandKit: brandKit({ tone: "unknown" as BrandKit["tone"] }) },
      {
        brandKit: brandKit({
          mediaAssets: [
            {
              kind: "video" as BrandKit["mediaAssets"][number]["kind"],
              label: "x",
              filename: "x.mp4",
            },
          ],
        }),
      },
      { brandKit: brandKit({ mediaAssets: [{ kind: "logo", label: "", filename: "x.svg" }] }) },
      { brandKit: brandKit({ mediaAssets: [{ kind: "logo", label: "x", filename: "../x" }] }) },
      { brandKit: brandKit({ mediaAssets: [{ kind: "logo", label: "x", filename: "/abs.svg" }] }) },
      {
        brandKit: brandKit({
          mediaAssets: [{ kind: "logo", label: "x", filename: "https://example.com/a.svg" }],
        }),
      },
      {
        brandKit: brandKit({ mediaAssets: [{ kind: "logo", label: "x", filename: "C:logo.svg" }] }),
      },
      { brandKit: brandKit({ mediaAssets: [{ kind: "logo", label: "x", filename: ".env" }] }) },
      {
        brandKit: brandKit({
          mediaAssets: [{ kind: "logo", label: "x", filename: "logo?.svg" }],
        }),
      },
      {
        brandKit: brandKit({
          mediaAssets: [{ kind: "logo", label: "x", filename: "logo\u0001.svg" }],
        }),
      },
      {
        brandKit: brandKit({
          mediaAssets: [{ kind: "logo", label: "x".repeat(61), filename: "logo.svg" }],
        }),
      },
      {
        brandKit: brandKit({
          mediaAssets: [{ kind: "logo", label: "Logo", filename: `${"x".repeat(120)}.svg` }],
        }),
      },
      {
        brandKit: brandKit({
          mediaAssets: [{ kind: "logo", label: " Logo", filename: "logo.svg" }],
        }),
      },
      {
        brandKit: brandKit({
          mediaAssets: [
            { kind: "logo", label: "Logo", filename: "Logo.SVG" },
            { kind: "image", label: "Logo again", filename: "logo.svg" },
          ],
        }),
      },
      {
        brandKit: brandKit({
          mediaAssets: Array.from({ length: 9 }, (_, index) => ({
            kind: "image" as const,
            label: `Image ${index}`,
            filename: `image-${index}.png`,
          })),
        }),
      },
      { brandKit: brandKit({ revision: 0 }) },
      { brandKit: brandKit({ revision: -1 }) },
      { brandKit: brandKit({ revision: 1.5 }) },
      { brandKit: brandKit({ revision: 2 ** 53 }) },
      { brandKit: brandKit({ revision: Number.MAX_VALUE }) },
      { brandKit: brandKit({ createdAt: 42 as unknown as string }) },
    ];
    for (const payload of invalidBrandPayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.getBrandKit("growth"),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const invalidSaveRevisions = [
      brandKit({ revision: 2 }),
      brandKit({ revision: 4 }),
      brandKit({ workspaceId: "launch", revision: 3 }),
    ];
    for (const responseBrand of invalidSaveRevisions) {
      const stub = createFetchStub([jsonResponse(200, { brandKit: responseBrand })]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveBrandKit("growth", brandInput, { expectedRevision: 2 }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }
  });

  it("reads and saves workspace settings with strict validation", async () => {
    const first = settings();
    const second = settings({
      defaultFormats: ["1:1", "4:5"],
      scheduleSlotMinutes: 30,
      connections: { youtube: false, instagram: true, tiktok: true },
      monthlyBudgetKrw: 450000,
      revision: 2,
    });
    const stub = createFetchStub([
      jsonResponse(200, { settings: first }),
      jsonResponse(200, { settings: second }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });

    assert.deepEqual(await client.getSettings("growth"), first);
    assert.equal(stub.calls[0]?.url, "http://127.0.0.1:4173/api/workspaces/growth/settings");
    assert.equal(stub.calls[0]?.init.method, "GET");
    assert.deepEqual(
      await client.saveSettings("growth", settingsInput, { expectedRevision: 1 }),
      second,
    );
    assert.equal(stub.calls[1]?.init.method, "POST");
    assert.deepEqual(JSON.parse(String(stub.calls[1]?.init.body)), {
      expectedRevision: 1,
      input: settingsInput,
    });
  });

  it("rejects malformed settings and reset responses", async () => {
    const invalidSettingsPayloads: unknown[] = [
      {},
      { settings: null },
      { settings: settings({ workspaceId: "launch" }) },
      { settings: settings({ defaultFormats: [] }) },
      { settings: settings({ defaultFormats: ["9:16", "9:16"] }) },
      {
        settings: settings({
          defaultFormats: ["3:4" as WorkspaceSettings["defaultFormats"][number]],
        }),
      },
      { settings: settings({ scheduleTimezone: "UTC" as WorkspaceSettings["scheduleTimezone"] }) },
      {
        settings: settings({ scheduleSlotMinutes: 45 as WorkspaceSettings["scheduleSlotMinutes"] }),
      },
      {
        settings: settings({
          connections: {
            youtube: "yes",
            instagram: true,
            tiktok: false,
          } as unknown as WorkspaceSettings["connections"],
        }),
      },
      { settings: settings({ monthlyBudgetKrw: -1 }) },
      { settings: settings({ monthlyBudgetKrw: 1.5 }) },
      { settings: settings({ monthlyBudgetKrw: 1_000_000_001 }) },
      { settings: settings({ externalHosting: true as unknown as false }) },
      { settings: settings({ revision: 0 }) },
      { settings: settings({ revision: -1 }) },
      { settings: settings({ revision: 1.5 }) },
      { settings: settings({ revision: 2 ** 53 }) },
      { settings: settings({ revision: Number.MAX_VALUE }) },
      { settings: settings({ updatedAt: null as unknown as string }) },
    ];
    for (const payload of invalidSettingsPayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.getSettings("growth"),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const invalidSaveRevisions = [
      settings({ revision: 2 }),
      settings({ revision: 4 }),
      settings({ workspaceId: "launch", revision: 3 }),
    ];
    for (const responseSettings of invalidSaveRevisions) {
      const stub = createFetchStub([jsonResponse(200, { settings: responseSettings })]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveSettings("growth", settingsInput, { expectedRevision: 2 }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const resetBrand = brandKit({ revision: 3, preset: "theorvane" });
    const resetSettings = settings({ revision: 3 });
    const validResetStub = createFetchStub([
      jsonResponse(200, { brandKit: resetBrand, settings: resetSettings }),
    ]);
    const validResetClient = createStudioClient({
      fetch: validResetStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    assert.deepEqual(
      await validResetClient.resetWorkspaceConfig("growth", {
        expectedBrandRevision: 2,
        expectedSettingsRevision: 2,
      }),
      { brandKit: resetBrand, settings: resetSettings },
    );
    assert.equal(validResetStub.calls[0]?.url, "http://127.0.0.1:4173/api/workspaces/growth/reset");
    assert.deepEqual(JSON.parse(String(validResetStub.calls[0]?.init.body)), {
      expectedBrandRevision: 2,
      expectedSettingsRevision: 2,
    });

    const invalidResetPayloads: unknown[] = [
      null,
      { brandKit: resetBrand, settings: null },
      { brandKit: brandKit({ revision: 2 }), settings: resetSettings },
      { brandKit: resetBrand, settings: settings({ revision: 2 }) },
      { brandKit: brandKit({ workspaceId: "launch", revision: 3 }), settings: resetSettings },
      {
        brandKit: brandKit({ revision: 2 ** 53 }),
        settings: resetSettings,
      },
      {
        brandKit: resetBrand,
        settings: settings({ revision: 2 ** 53 }),
      },
    ];
    for (const payload of invalidResetPayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () =>
          await client.resetWorkspaceConfig("growth", {
            expectedBrandRevision: 2,
            expectedSettingsRevision: 2,
          }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }
  });

  it("rejects unsafe expected and returned revisions at write boundaries", async () => {
    const unsafeExpectedBrand = createFetchStub([
      jsonResponse(200, { brandKit: brandKit({ revision: 2 ** 53 }) }),
    ]);
    const unsafeExpectedBrandClient = createStudioClient({
      fetch: unsafeExpectedBrand.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      async () =>
        await unsafeExpectedBrandClient.saveBrandKit("growth", brandInput, {
          expectedRevision: 2 ** 53,
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );

    const unchangedSettingsRevision = createFetchStub([
      jsonResponse(200, { settings: settings({ revision: 2 ** 53 }) }),
    ]);
    const unchangedSettingsClient = createStudioClient({
      fetch: unchangedSettingsRevision.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      async () =>
        await unchangedSettingsClient.saveSettings("growth", settingsInput, {
          expectedRevision: 2 ** 53,
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );

    const overflowSettings = createFetchStub([
      jsonResponse(200, { settings: settings({ revision: Number.MAX_SAFE_INTEGER }) }),
    ]);
    const overflowSettingsClient = createStudioClient({
      fetch: overflowSettings.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      async () =>
        await overflowSettingsClient.saveSettings("growth", settingsInput, {
          expectedRevision: Number.MAX_SAFE_INTEGER,
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );

    const overflowReset = createFetchStub([
      jsonResponse(200, {
        brandKit: brandKit({ revision: Number.MAX_SAFE_INTEGER }),
        settings: settings({ revision: 3 }),
      }),
    ]);
    const overflowResetClient = createStudioClient({
      fetch: overflowReset.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      async () =>
        await overflowResetClient.resetWorkspaceConfig("growth", {
          expectedBrandRevision: Number.MAX_SAFE_INTEGER,
          expectedSettingsRevision: 2,
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );
  });

  it("maps conflict errors for brand, settings, and reset endpoints", async () => {
    for (const run of [
      async (client: ReturnType<typeof createStudioClient>) =>
        await client.saveBrandKit("growth", brandInput, { expectedRevision: 1 }),
      async (client: ReturnType<typeof createStudioClient>) =>
        await client.saveSettings("growth", settingsInput, { expectedRevision: 1 }),
      async (client: ReturnType<typeof createStudioClient>) =>
        await client.resetWorkspaceConfig("growth", {
          expectedBrandRevision: 1,
          expectedSettingsRevision: 1,
        }),
    ]) {
      const stub = createFetchStub([
        jsonResponse(409, {
          error: { code: "conflict", message: "Revision conflict" },
        }),
      ]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await run(client),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "conflict");
          return true;
        },
      );
    }
  });
});
