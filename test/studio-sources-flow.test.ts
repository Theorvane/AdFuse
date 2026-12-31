import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createSourcesFlow } from "../frontend/src/sources/sources-flow.ts";
import type { SaveSourceOptions, Source, SourceInput } from "../src/studio.ts";

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface ControlledClient {
  readonly client: StudioClient;
  readonly listRequests: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<Source[]>;
  }>;
  readonly saveRequests: Array<{
    readonly workspaceId: string;
    readonly input: SourceInput;
    readonly options: SaveSourceOptions | undefined;
    readonly deferred: Deferred<Source>;
  }>;
}

function createControlledClient(): ControlledClient {
  const listRequests: ControlledClient["listRequests"] = [];
  const saveRequests: ControlledClient["saveRequests"] = [];
  const client: StudioClient = {
    listSources(workspaceId) {
      const deferred = defer<Source[]>();
      listRequests.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveSource(workspaceId, input, options) {
      const deferred = defer<Source>();
      saveRequests.push({ workspaceId, input, options, deferred });
      return deferred.promise;
    },
    getBrandKit() {
      throw new Error("Brand kit methods are not used in source flow tests");
    },
    saveBrandKit() {
      throw new Error("Brand kit methods are not used in source flow tests");
    },
    getSettings() {
      throw new Error("Settings methods are not used in source flow tests");
    },
    saveSettings() {
      throw new Error("Settings methods are not used in source flow tests");
    },
    resetWorkspaceConfig() {
      throw new Error("Reset methods are not used in source flow tests");
    },
    listDrafts() {
      throw new Error("Storyboard methods are not used in source flow tests");
    },
    createDraft() {
      throw new Error("Storyboard methods are not used in source flow tests");
    },
    saveDraft() {
      throw new Error("Storyboard methods are not used in source flow tests");
    },
    reapplyDraftBrand() {
      throw new Error("Storyboard methods are not used in source flow tests");
    },
    getComposerState() {
      throw new Error("Composer state methods are not used in source flow tests");
    },
    saveComposerState() {
      throw new Error("Composer state methods are not used in source flow tests");
    },
    getVideoStudio() {
      throw new Error("Video methods are not used in source flow tests");
    },
    saveVideoStudioState() {
      throw new Error("Video methods are not used in source flow tests");
    },
    createVideoJob() {
      throw new Error("Video methods are not used in source flow tests");
    },
    saveVideoArtifact() {
      throw new Error("Video methods are not used in source flow tests");
    },
    getVideoArtifactContent() {
      throw new Error("Video methods are not used in source flow tests");
    },
    getCostStudio() {
      throw new Error("Cost methods are not used in this flow test");
    },
    createCostEstimate() {
      throw new Error("Cost methods are not used in this flow test");
    },
    approveCostEstimate() {
      throw new Error("Cost methods are not used in this flow test");
    },
    consumeCostApproval() {
      throw new Error("Cost methods are not used in this flow test");
    },
    releaseCostApproval() {
      throw new Error("Cost methods are not used in this flow test");
    },
    getTargetStudio() {
      throw new Error("Target methods are not used in this flow test");
    },
    createTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    saveTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    approveTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    revokeTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    getQueueStudio() {
      throw new Error("Queue methods are not used in this flow test");
    },
    claimPublishTarget() {
      throw new Error("Queue methods are not used in this flow test");
    },
    retryPublishAttempt() {
      throw new Error("Queue methods are not used in this flow test");
    },
    reconcilePublishAttempt() {
      throw new Error("Queue methods are not used in this flow test");
    },
    getAnalyticsStudio() {
      throw new Error("Queue methods are not used in this flow test");
    },
  };
  return { client, listRequests, saveRequests };
}

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: "src_seed_one",
    workspaceId: "growth",
    kind: "webpage",
    url: "https://example.com/one",
    title: "Seed One",
    content: "Original facts",
    provenance: "pasted",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

async function loadedFlow(sources: Source[]): Promise<{
  readonly controlled: ControlledClient;
  readonly flow: ReturnType<typeof createSourcesFlow>;
}> {
  const controlled = createControlledClient();
  const flow = createSourcesFlow(controlled.client, "growth");
  const loading = flow.load();
  controlled.listRequests[0]?.deferred.resolve(sources);
  assert.equal(await loading, true);
  return { controlled, flow };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await Promise.resolve();
  }
}

describe("sources flow async coordination", () => {
  it("serializes edits with loading and keeps a successful create through stale response ordering", async () => {
    const controlled = createControlledClient();
    const flow = createSourcesFlow(controlled.client, "growth");
    const seeds = [source(), source({ id: "src_seed_two", title: "Seed Two" })];

    const firstLoad = flow.load();
    assert.equal(flow.getSnapshot().loading, true);
    assert.equal(flow.startCreate(), false);
    assert.equal(flow.startEdit(seeds[0] as Source), false);
    assert.equal(flow.updateDraft("title", "Blocked while loading"), false);
    assert.equal(await flow.submit(), false);
    assert.equal(controlled.saveRequests.length, 0);

    // StrictMode-style dispose/activate supersedes the first pending list response.
    flow.dispose();
    flow.activate();
    const secondLoad = flow.load();
    assert.equal(controlled.listRequests.length, 2);
    controlled.listRequests[1]?.deferred.resolve(seeds);
    assert.equal(await secondLoad, true);
    controlled.listRequests[0]?.deferred.resolve([]);
    assert.equal(await firstLoad, false);
    assert.deepEqual(
      flow.getSnapshot().sources.map((item) => item.id),
      ["src_seed_one", "src_seed_two"],
    );

    assert.equal(flow.startCreate(), true);
    assert.equal(flow.updateDraft("title", "New Source"), true);
    assert.equal(flow.updateDraft("content", "New facts"), true);
    const saving = flow.submit();
    assert.equal(flow.getSnapshot().submitting, true);
    assert.equal(flow.startEdit(seeds[0] as Source), false);
    assert.equal(flow.startCreate(), false);
    assert.equal(flow.updateDraft("title", "Ignored while pending"), false);
    assert.equal(await flow.load(), false);
    assert.equal(controlled.listRequests.length, 2);

    const created = source({
      id: "src_created",
      title: "New Source",
      content: "New facts",
      updatedAt: "2026-12-31T00:00:00.000Z",
    });
    controlled.saveRequests[0]?.deferred.resolve(created);
    assert.equal(await saving, true);
    const snapshot = flow.getSnapshot();
    assert.equal(snapshot.submitting, false);
    assert.equal(snapshot.notice, "소스를 저장했습니다.");
    assert.equal(snapshot.draft.title, "");
    assert.deepEqual(
      snapshot.sources.map((item) => item.id),
      ["src_created", "src_seed_one", "src_seed_two"],
    );
  });

  it("does not let an in-flight save clear a different selected editor", async () => {
    const first = source({ id: "src_a", title: "Editor A", content: "A facts" });
    const second = source({ id: "src_b", title: "Editor B", content: "B facts" });
    const { controlled, flow } = await loadedFlow([first, second]);

    assert.equal(flow.startEdit(first), true);
    const saving = flow.submit();
    assert.equal(flow.getSnapshot().submitting, true);
    assert.equal(flow.startEdit(second), false);
    assert.equal(flow.startCreate(), false);
    assert.equal(flow.updateDraft("title", "Should not replace draft"), false);
    assert.equal(flow.cancelEdit(), false);
    const pending = flow.getSnapshot();
    assert.equal(pending.editing?.sourceId, "src_a");
    assert.equal(pending.draft.title, "Editor A");
    assert.equal(pending.draft.content, "A facts");

    controlled.saveRequests[0]?.deferred.resolve(source({ ...first, revision: 2 }));
    assert.equal(await saving, true);
    const completed = flow.getSnapshot();
    assert.equal(completed.submitting, false);
    assert.equal(completed.editing, null);
    assert.equal(completed.notice, "소스를 수정했습니다.");
    assert.equal(completed.sources.find((item) => item.id === "src_a")?.revision, 2);
  });

  it("keeps the conflict draft and reports failure until conflict reload succeeds", async () => {
    const original = source();
    const { controlled, flow } = await loadedFlow([original]);
    assert.equal(flow.startEdit(original), true);
    assert.equal(flow.updateDraft("content", "Browser corrected facts"), true);
    const saving = flow.submit();
    controlled.saveRequests[0]?.deferred.reject(
      new StudioClientError("conflict", "Changed in another session"),
    );
    assert.equal(await saving, false);
    const conflicted = flow.getSnapshot();
    assert.equal(conflicted.formProblem?.code, "conflict");
    assert.equal(conflicted.draft.content, "Browser corrected facts");
    assert.equal(conflicted.editing?.sourceId, original.id);
    assert.equal(conflicted.notice, null);

    const reread = flow.reloadAfterConflict();
    assert.equal(flow.getSnapshot().conflictReloading, true);
    assert.equal(flow.getSnapshot().draft.content, "Browser corrected facts");
    assert.equal(flow.getSnapshot().formProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().notice, null);
    assert.equal(flow.startEdit(source({ id: "src_other" })), false);
    assert.equal(flow.updateDraft("title", "Blocked during reload"), false);

    controlled.listRequests[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await reread, false);
    const failedReload = flow.getSnapshot();
    assert.equal(failedReload.conflictReloading, false);
    assert.equal(failedReload.editing?.sourceId, original.id);
    assert.equal(failedReload.draft.content, "Browser corrected facts");
    assert.equal(failedReload.formProblem?.code, "conflict");
    assert.equal(failedReload.notice, null);
    assert.equal(failedReload.conflictReloadProblem?.title, "최신 목록을 불러오지 못했습니다.");
    assert.ok(failedReload.conflictReloadProblem?.detail.includes("로컬 소스 서비스"));
    assert.deepEqual(
      failedReload.sources.map((item) => item.id),
      [original.id],
    );

    const retry = flow.reloadAfterConflict();
    assert.equal(flow.getSnapshot().conflictReloading, true);
    assert.equal(flow.getSnapshot().conflictReloadProblem, null);
    assert.equal(flow.getSnapshot().draft.content, "Browser corrected facts");
    const otherSession = source({
      title: "Renamed In Other Session",
      content: "Other session facts",
      revision: 2,
      updatedAt: "2026-12-31T00:00:00.000Z",
    });
    controlled.listRequests[2]?.deferred.resolve([otherSession]);
    assert.equal(await retry, true);
    const recovered = flow.getSnapshot();
    assert.equal(recovered.conflictReloading, false);
    assert.equal(recovered.editing, null);
    assert.equal(recovered.draft.content, "");
    assert.equal(recovered.formProblem, null);
    assert.equal(recovered.conflictReloadProblem, null);
    assert.equal(recovered.notice, "최신 목록을 불러왔습니다. 다시 편집해 주세요.");
    assert.deepEqual(recovered.sources, [otherSession]);
  });

  it("ignores late list and save responses after workspace unmount disposal", async () => {
    const controlled = createControlledClient();
    const growth = createSourcesFlow(controlled.client, "growth");
    const growthLoad = growth.load();
    growth.dispose();
    const launch = createSourcesFlow(controlled.client, "launch");
    const launchLoad = launch.load();
    assert.deepEqual(
      controlled.listRequests.map((request) => request.workspaceId),
      ["growth", "launch"],
    );
    const launchSource = source({
      id: "src_launch",
      workspaceId: "launch",
      title: "Launch Source",
    });
    controlled.listRequests[1]?.deferred.resolve([launchSource]);
    assert.equal(await launchLoad, true);
    controlled.listRequests[0]?.deferred.resolve([source()]);
    assert.equal(await growthLoad, false);
    assert.equal(growth.getSnapshot().sources.length, 0);
    assert.deepEqual(launch.getSnapshot().sources, [launchSource]);

    const saveControlled = createControlledClient();
    const saveFlow = createSourcesFlow(saveControlled.client, "growth");
    const saveLoad = saveFlow.load();
    const editable = source({ id: "src_editable" });
    saveControlled.listRequests[0]?.deferred.resolve([editable]);
    assert.equal(await saveLoad, true);
    assert.equal(saveFlow.startEdit(editable), true);
    const pendingSave = saveFlow.submit();
    const beforeDispose = saveFlow.getSnapshot();
    assert.equal(beforeDispose.submitting, true);
    saveFlow.dispose();
    saveControlled.saveRequests[0]?.deferred.resolve(source({ ...editable, revision: 2 }));
    assert.equal(await pendingSave, false);
    assert.deepEqual(saveFlow.getSnapshot(), beforeDispose);
    assert.deepEqual(launch.getSnapshot().sources, [launchSource]);
  });

  it("reconciles Growth to Launch to Growth when GET resolves before pending POST commits", async () => {
    const controlled = createControlledClient();
    const four = [
      source({ id: "src_1", title: "Source 1", updatedAt: "2027-01-01T00:04:00.000Z" }),
      source({ id: "src_2", title: "Source 2", updatedAt: "2027-01-01T00:03:00.000Z" }),
      source({ id: "src_3", title: "Source 3", updatedAt: "2027-01-01T00:02:00.000Z" }),
      source({ id: "src_4", title: "Source 4", updatedAt: "2027-01-01T00:01:00.000Z" }),
    ];
    const growthBefore = createSourcesFlow(controlled.client, "growth");
    const initialLoad = growthBefore.load();
    controlled.listRequests[0]?.deferred.resolve(four);
    assert.equal(await initialLoad, true);
    assert.equal(growthBefore.startCreate(), true);
    assert.equal(growthBefore.updateDraft("title", "Cross Remount Source"), true);
    assert.equal(growthBefore.updateDraft("content", "Pending facts"), true);
    const pendingSave = growthBefore.submit();
    assert.equal(controlled.saveRequests.length, 1);
    growthBefore.dispose();

    const launch = createSourcesFlow(controlled.client, "launch");
    const launchLoad = launch.load();
    controlled.listRequests[1]?.deferred.resolve([]);
    assert.equal(await launchLoad, true);
    launch.dispose();

    const growthAfter = createSourcesFlow(controlled.client, "growth");
    const returningLoad = growthAfter.load();
    assert.equal(controlled.listRequests.length, 3);
    assert.equal(growthAfter.getSnapshot().loading, true);
    controlled.listRequests[2]?.deferred.resolve(four);
    await flushMicrotasks();
    assert.equal(controlled.listRequests.length, 3);
    assert.equal(growthAfter.getSnapshot().loading, true);
    assert.deepEqual(growthAfter.getSnapshot().sources, []);
    assert.equal(growthAfter.startCreate(), false);
    assert.equal(growthAfter.startEdit(four[0] as Source), false);

    const fifth = source({
      id: "src_5",
      title: "Cross Remount Source",
      content: "Pending facts",
      updatedAt: "2027-01-01T00:05:00.000Z",
    });
    controlled.saveRequests[0]?.deferred.resolve(fifth);
    assert.equal(await pendingSave, false);
    await flushMicrotasks();
    assert.equal(controlled.listRequests.length, 4);
    assert.equal(growthAfter.getSnapshot().loading, true);
    const five = [fifth, ...four];
    controlled.listRequests[3]?.deferred.resolve(five);
    assert.equal(await returningLoad, true);
    const settled = growthAfter.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.submitting, false);
    assert.deepEqual(settled.sources.map((item) => item.id).sort(), [
      "src_1",
      "src_2",
      "src_3",
      "src_4",
      "src_5",
    ]);
    assert.equal(settled.draft.title, "");
    assert.equal(growthAfter.startCreate(), true);
    assert.equal(growthAfter.cancelEdit(), true);
  });

  it("reconciles Growth to Launch to Growth when POST commits before stale GET response resolves", async () => {
    const controlled = createControlledClient();
    const four = [
      source({ id: "src_1", title: "Source 1", updatedAt: "2027-01-01T00:04:00.000Z" }),
      source({ id: "src_2", title: "Source 2", updatedAt: "2027-01-01T00:03:00.000Z" }),
      source({ id: "src_3", title: "Source 3", updatedAt: "2027-01-01T00:02:00.000Z" }),
      source({ id: "src_4", title: "Source 4", updatedAt: "2027-01-01T00:01:00.000Z" }),
    ];
    const growthBefore = createSourcesFlow(controlled.client, "growth");
    const initialLoad = growthBefore.load();
    controlled.listRequests[0]?.deferred.resolve(four);
    assert.equal(await initialLoad, true);
    assert.equal(growthBefore.startCreate(), true);
    assert.equal(growthBefore.updateDraft("title", "Cross Remount Source"), true);
    assert.equal(growthBefore.updateDraft("content", "Pending facts"), true);
    const pendingSave = growthBefore.submit();
    assert.equal(controlled.saveRequests.length, 1);
    growthBefore.dispose();

    const launch = createSourcesFlow(controlled.client, "launch");
    const launchLoad = launch.load();
    controlled.listRequests[1]?.deferred.resolve([]);
    assert.equal(await launchLoad, true);
    launch.dispose();

    const growthAfter = createSourcesFlow(controlled.client, "growth");
    const returningLoad = growthAfter.load();
    assert.equal(controlled.listRequests.length, 3);
    const staleReturningGet = controlled.listRequests[2];
    const fifth = source({
      id: "src_5",
      title: "Cross Remount Source",
      content: "Pending facts",
      updatedAt: "2027-01-01T00:05:00.000Z",
    });
    controlled.saveRequests[0]?.deferred.resolve(fifth);
    assert.equal(await pendingSave, false);
    await flushMicrotasks();
    assert.equal(controlled.listRequests.length, 3);
    assert.equal(growthAfter.getSnapshot().loading, true);
    assert.equal(growthAfter.startCreate(), false);

    staleReturningGet?.deferred.resolve(four);
    await flushMicrotasks();
    assert.equal(controlled.listRequests.length, 4);
    assert.equal(growthAfter.getSnapshot().loading, true);
    assert.equal(growthAfter.getSnapshot().submitting, false);
    const five = [fifth, ...four];
    controlled.listRequests[3]?.deferred.resolve(five);
    assert.equal(await returningLoad, true);
    const settled = growthAfter.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.submitting, false);
    assert.deepEqual(settled.sources.map((item) => item.id).sort(), [
      "src_1",
      "src_2",
      "src_3",
      "src_4",
      "src_5",
    ]);
    assert.equal(settled.draft.title, "");
    assert.equal(growthAfter.startCreate(), true);
    assert.equal(growthAfter.cancelEdit(), true);
  });

  it("maps unauthorized and forbidden failures to session and permission problems", async () => {
    const controlled = createControlledClient();
    const flow = createSourcesFlow(controlled.client, "growth");
    const cases = [
      {
        code: "unauthorized",
        title: "세션이 만료되었습니다.",
        detail: "다시 로그인한 뒤 작업을 직접 다시 실행해 주세요.",
      },
      {
        code: "forbidden",
        title: "접근 권한이 없습니다.",
        detail: "이 작업을 수행할 권한이 없습니다.",
      },
    ] as const;
    for (const testCase of cases) {
      const index = controlled.listRequests.length;
      const loading = flow.load();
      controlled.listRequests[index]?.deferred.reject(
        new StudioClientError(testCase.code, "Denied"),
      );
      assert.equal(await loading, false);
      const problem = flow.getSnapshot().loadProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }
  });
});
