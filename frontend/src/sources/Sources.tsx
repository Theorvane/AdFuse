import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Spinner,
  Textarea,
} from "@theorvane/design-system";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Source, SourceKind, SourceProvenance, WorkspaceId } from "../../../src/studio.ts";
import { formatKstDateTime } from "../calendar/calendar.ts";
import type { StudioClient } from "./client.ts";
import { createSourcesFlow } from "./sources-flow.ts";

interface SourcesProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const KIND_LABELS: Record<SourceKind, string> = {
  webpage: "웹페이지",
  app: "앱",
  manual: "매뉴얼",
};

const PROVENANCE_LABELS: Record<SourceProvenance, string> = {
  pasted: "붙여넣은 텍스트",
  "explicit-sample": "명시적 샘플",
  "demo-seed": "데모 시드",
};

function formatSourceTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatKstDateTime(ms) : iso;
}

export function Sources({ client, workspaceId, workspaceName }: SourcesProps) {
  const [flow] = useState(() => createSourcesFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const formHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  const busy =
    snapshot.loading ||
    snapshot.submitting ||
    snapshot.conflictReloading ||
    snapshot.loadProblem !== null;
  const conflictReloadBusy = snapshot.submitting || snapshot.conflictReloading;
  const formTitle = snapshot.editing === null ? "새 소스 추가" : "소스 편집";

  function focusForm(): void {
    formHeadingRef.current?.scrollIntoView({ block: "start" });
    formHeadingRef.current?.focus({ preventScroll: true });
  }

  function handleCreate(): void {
    if (flow.startCreate()) focusForm();
  }

  function handleEdit(source: Source): void {
    if (flow.startEdit(source)) focusForm();
  }

  function handleCancel(): void {
    if (flow.cancelEdit()) focusForm();
  }

  async function handleConflictReload(): Promise<void> {
    const succeeded = await flow.reloadAfterConflict();
    if (succeeded) focusForm();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await flow.submit();
  }

  return (
    <section className="view" id="view-sources" aria-labelledby="sources-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="sources-title" tabIndex={-1}>
            소스 라이브러리
          </h1>
          <p className="page-lead">
            URL 참조와 붙여넣은 사실을 저장·수정합니다. 모든 입력은 로컬 불활성 텍스트로 저장됩니다.
          </p>
        </div>
        <div className="page-head-aside">
          <Button
            className="ctl"
            disabled={busy}
            onClick={handleCreate}
            size="sm"
            variant="secondary"
          >
            <span aria-hidden="true">+</span> 새 소스 추가
          </Button>
        </div>
      </header>

      <div className="sources-grid">
        <div className="sources-main">
          {snapshot.loading ? (
            <div aria-live="polite" aria-busy="true" className="state-box" role="status">
              <Spinner label="소스를 불러오는 중" />
              <p>소스를 불러오는 중…</p>
            </div>
          ) : snapshot.loadProblem !== null ? (
            <Alert
              className="alert-compact"
              role="alert"
              title={snapshot.loadProblem.title}
              variant="danger"
            >
              <p>{snapshot.loadProblem.detail}</p>
              <div className="alert-actions">
                <Button
                  className="ctl"
                  onClick={() => {
                    void flow.load();
                  }}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  다시 시도
                </Button>
              </div>
            </Alert>
          ) : snapshot.sources.length === 0 ? (
            <EmptyState
              action={
                <Button
                  className="ctl"
                  disabled={busy}
                  onClick={handleCreate}
                  size="sm"
                  variant="primary"
                >
                  첫 소스 추가
                </Button>
              }
              description="URL 참조나 붙여넣은 사실을 저장하면 이 워크스페이스의 소스 라이브러리에 표시됩니다. 다른 워크스페이스의 소스는 여기에 보이지 않습니다."
              title={`${workspaceName}에 저장된 소스가 없습니다`}
            />
          ) : (
            <div className="source-list">
              {snapshot.sources.map((source) => (
                <article className="source-card" key={source.id}>
                  <div className="source-card-head">
                    <div className="source-card-copy">
                      <h3 className="source-card-title">{source.title ?? "제목 없는 소스"}</h3>
                      <p className="source-meta-line">
                        <span>{KIND_LABELS[source.kind]}</span>
                        <span>{PROVENANCE_LABELS[source.provenance]}</span>
                        {source.revision > 1 ? <span>r{source.revision}</span> : null}
                        <span>수정 {formatSourceTime(source.updatedAt)}</span>
                      </p>
                    </div>
                    <Button
                      aria-label={`소스 편집: ${source.title ?? KIND_LABELS[source.kind]}`}
                      className="ctl source-card-edit"
                      disabled={busy}
                      onClick={() => handleEdit(source)}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      편집
                    </Button>
                  </div>
                  {source.url !== null ? (
                    <div className="source-url">
                      <span className="source-url-label">URL 참조 · 가져오지 않음</span>
                      <code>{source.url}</code>
                    </div>
                  ) : null}
                  <p className="source-content">{source.content}</p>
                </article>
              ))}
            </div>
          )}
        </div>

        <section className="source-form-section" aria-labelledby="source-form-title">
          <div className="form-head">
            <h2 className="form-heading" id="source-form-title" ref={formHeadingRef} tabIndex={-1}>
              {formTitle}
            </h2>
          </div>
          <Separator className="section-sep-tight" />

          <form className="source-form" noValidate onSubmit={handleSubmit}>
            <Field className="form-field" id="source-kind" label="소스 유형" required>
              <Select
                disabled={busy}
                onValueChange={(value) => {
                  if (value === "webpage" || value === "app" || value === "manual") {
                    flow.updateDraft("kind", value);
                  }
                }}
                value={snapshot.draft.kind}
              >
                <SelectTrigger className="ctl-input" id="source-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="webpage">웹페이지</SelectItem>
                  <SelectItem value="app">앱</SelectItem>
                  <SelectItem value="manual">매뉴얼</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field className="form-field" id="source-title" label="제목 (선택)">
              <Input
                autoComplete="off"
                className="ctl-input"
                disabled={busy}
                maxLength={200}
                onChange={(event) => flow.updateDraft("title", event.target.value)}
                placeholder="예: Theorvane 랜딩 페이지"
                value={snapshot.draft.title}
              />
            </Field>

            <Field
              className="form-field"
              description="URL은 참조로만 저장하며 자동으로 가져오지 않습니다."
              id="source-url"
              label="URL 참조 (선택)"
            >
              <Input
                autoComplete="off"
                className="ctl-input"
                disabled={busy}
                inputMode="url"
                maxLength={2048}
                onChange={(event) => flow.updateDraft("url", event.target.value)}
                placeholder="https://example.com/product"
                value={snapshot.draft.url}
              />
            </Field>

            <Field
              className="form-field"
              description="URL만 입력하려면 아래 명시적 샘플을 선택하거나 사실을 직접 붙여넣으세요."
              id="source-content"
              label="붙여넣은 텍스트 · 사실"
            >
              <Textarea
                className="ctl-textarea"
                disabled={busy}
                maxLength={200000}
                onChange={(event) => flow.updateDraft("content", event.target.value)}
                placeholder="제품 특징, 가격, 대상 고객, CTA 등 검증된 사실을 붙여넣으세요."
                rows={7}
                value={snapshot.draft.content}
              />
            </Field>

            <div className="check-row">
              <Checkbox
                checked={snapshot.draft.useSample}
                disabled={busy}
                id="source-use-sample"
                onCheckedChange={(checked) => flow.updateDraft("useSample", checked === true)}
              />
              <Label className="check-row-label" htmlFor="source-use-sample">
                URL만 입력한 경우 명시적 샘플 텍스트 사용
              </Label>
            </div>

            {snapshot.formProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.formProblem.title}
                variant={snapshot.formProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{snapshot.formProblem.detail}</p>
                {snapshot.formProblem.issues.length > 0 ? (
                  <ul className="alert-issues">
                    {snapshot.formProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {snapshot.formProblem.code === "conflict" ? (
                  <div className="alert-actions">
                    <Button
                      className="ctl"
                      disabled={conflictReloadBusy}
                      onClick={() => {
                        void handleConflictReload();
                      }}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {snapshot.conflictReloading ? "불러오는 중…" : "최신 목록 불러오기"}
                    </Button>
                  </div>
                ) : null}
              </Alert>
            ) : null}

            {snapshot.conflictReloadProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.conflictReloadProblem.title}
                variant="danger"
              >
                <p>{snapshot.conflictReloadProblem.detail}</p>
              </Alert>
            ) : null}

            {snapshot.notice !== null ? (
              <Alert className="alert-compact" role="status" variant="success">
                {snapshot.notice}
              </Alert>
            ) : null}

            <div className="form-actions">
              <Button className="ctl" disabled={busy} size="sm" type="submit" variant="primary">
                {snapshot.submitting
                  ? "저장 중…"
                  : snapshot.editing === null
                    ? "소스 저장"
                    : "수정 저장"}
              </Button>
              {snapshot.editing !== null ? (
                <Button
                  className="ctl"
                  disabled={busy}
                  onClick={handleCancel}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  편집 취소
                </Button>
              ) : null}
            </div>
          </form>
        </section>
      </div>
    </section>
  );
}
