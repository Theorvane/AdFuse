import {
  Alert,
  Badge,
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
  Spinner,
  Textarea,
} from "@theorvane/design-system";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type {
  SaveSourceOptions,
  Source,
  SourceInput,
  SourceKind,
  SourceProvenance,
  StudioErrorCode,
  WorkspaceId,
} from "../../../src/studio.ts";
import { formatKstDateTime } from "../calendar/calendar.ts";
import { type StudioClient, StudioClientError } from "./client.ts";

interface SourcesProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

interface Problem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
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

function toProblem(error: unknown): Problem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 소스 서비스에 연결할 수 없습니다.",
      detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  if (error.code === "invalid") {
    return {
      code: "invalid",
      title: "입력 내용을 확인해 주세요.",
      detail: "서버 유효성 검사를 통과하지 못했습니다.",
      issues: error.issues ?? [error.message],
    };
  }
  if (error.code === "conflict") {
    return {
      code: "conflict",
      title: "소스가 변경되었습니다.",
      detail:
        "다른 세션에서 먼저 수정되었거나 현재 워크스페이스에 없는 소스입니다. 최신 목록을 불러온 뒤 다시 편집해 주세요.",
      issues: [],
    };
  }
  return {
    code: "unavailable",
    title: "로컬 소스 서비스에 연결할 수 없습니다.",
    detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function formatSourceTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatKstDateTime(ms) : iso;
}

function sortSources(sources: readonly Source[]): Source[] {
  return [...sources].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id),
  );
}

export function Sources({ client, workspaceId, workspaceName }: SourcesProps) {
  const [sources, setSources] = useState<Source[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<Problem | null>(null);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [expectedRevision, setExpectedRevision] = useState<number | null>(null);
  const [kind, setKind] = useState<SourceKind>("webpage");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [content, setContent] = useState("");
  const [useSample, setUseSample] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formProblem, setFormProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const formHeadingRef = useRef<HTMLHeadingElement>(null);
  const loadGenerationRef = useRef(0);

  const loadSources = useCallback(async (): Promise<void> => {
    loadGenerationRef.current += 1;
    const generation = loadGenerationRef.current;
    setLoading(true);
    setLoadProblem(null);
    try {
      const list = await client.listSources(workspaceId);
      if (loadGenerationRef.current !== generation) return;
      setSources(sortSources(list));
    } catch (error) {
      if (loadGenerationRef.current !== generation) return;
      setSources([]);
      setLoadProblem(toProblem(error));
    } finally {
      if (loadGenerationRef.current === generation) setLoading(false);
    }
  }, [client, workspaceId]);

  useEffect(() => {
    void loadSources();
    return () => {
      loadGenerationRef.current += 1;
    };
  }, [loadSources]);

  function clearForm(): void {
    setEditingSourceId(null);
    setExpectedRevision(null);
    setKind("webpage");
    setTitle("");
    setUrl("");
    setContent("");
    setUseSample(false);
    setFormProblem(null);
  }

  function focusForm(): void {
    formHeadingRef.current?.scrollIntoView({ block: "start" });
    formHeadingRef.current?.focus({ preventScroll: true });
  }

  function startCreate(): void {
    clearForm();
    setNotice(null);
    focusForm();
  }

  function startEdit(source: Source): void {
    setEditingSourceId(source.id);
    setExpectedRevision(source.revision);
    setKind(source.kind);
    setTitle(source.title ?? "");
    setUrl(source.url ?? "");
    setContent(source.content);
    setUseSample(false);
    setFormProblem(null);
    setNotice(null);
    focusForm();
  }

  function cancelEdit(): void {
    clearForm();
    setNotice(null);
    focusForm();
  }

  function reloadAfterConflict(): void {
    clearForm();
    setNotice("최신 목록을 불러왔습니다. 다시 편집해 주세요.");
    void loadSources();
    focusForm();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFormProblem(null);
    setNotice(null);

    const trimmedTitle = title.trim();
    const trimmedUrl = url.trim();
    const input: SourceInput = {
      kind,
      ...(trimmedTitle.length > 0 ? { title: trimmedTitle } : {}),
      ...(trimmedUrl.length > 0 ? { url: trimmedUrl } : {}),
      ...(content.trim().length > 0 ? { content } : {}),
    };
    const options: SaveSourceOptions = {
      ...(editingSourceId === null || expectedRevision === null
        ? {}
        : { sourceId: editingSourceId, expectedRevision }),
      ...(useSample ? { useSample: true } : {}),
    };
    const wasEditing = editingSourceId !== null;

    try {
      const saved = await client.saveSource(workspaceId, input, options);
      setSources((current) =>
        sortSources(
          wasEditing
            ? current.map((source) => (source.id === saved.id ? saved : source))
            : [saved, ...current.filter((source) => source.id !== saved.id)],
        ),
      );
      clearForm();
      setNotice(wasEditing ? "소스를 수정했습니다." : "소스를 저장했습니다.");
    } catch (error) {
      setFormProblem(toProblem(error));
    } finally {
      setSubmitting(false);
    }
  }

  const formTitle = editingSourceId === null ? "새 소스 추가" : "소스 편집";

  return (
    <section className="view" id="view-sources" aria-labelledby="sources-title">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">
            <span className="eyebrow-num">03</span>
            <span>Sources</span>
          </div>
          <h1 className="page-title" id="sources-title" tabIndex={-1}>
            소스 라이브러리
          </h1>
          <p className="page-lead">
            현재 워크스페이스의 로컬 소스를 확인하고, URL 참조와 붙여넣은 사실을 저장·수정하세요.
            URL은 참조로만 보관하며 가져오지 않고, 모든 입력은 로컬 SQLite에 불활성 텍스트로
            저장됩니다.
          </p>
        </div>
        <div className="page-head-aside">
          <Badge className="badge-demo" variant="neutral">
            {workspaceName} · LOCAL SQLITE
          </Badge>
          <Button onClick={startCreate} size="sm" variant="secondary">
            <span aria-hidden="true">+</span> 새 소스 추가
          </Button>
        </div>
      </header>

      <div className="sources-grid">
        <div className="sources-main">
          {loading ? (
            <div aria-live="polite" aria-busy="true" className="panel source-state" role="status">
              <Spinner label="소스를 불러오는 중" />
              <p>소스를 불러오는 중…</p>
            </div>
          ) : loadProblem !== null ? (
            <div className="panel source-state">
              <Alert role="alert" title={loadProblem.title} variant="danger">
                <p>{loadProblem.detail}</p>
                <div className="source-alert-actions">
                  <Button
                    onClick={() => {
                      void loadSources();
                    }}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    다시 시도
                  </Button>
                </div>
              </Alert>
            </div>
          ) : sources.length === 0 ? (
            <div className="panel offline-panel">
              <EmptyState
                action={
                  <Button onClick={startCreate} size="sm" variant="primary">
                    첫 소스 추가
                  </Button>
                }
                description="URL 참조나 붙여넣은 사실을 저장하면 이 워크스페이스의 소스 라이브러리에 표시됩니다. 다른 워크스페이스의 소스는 여기에 보이지 않습니다."
                icon={<span className="offline-mark">03</span>}
                title={`${workspaceName}에 저장된 소스가 없습니다`}
              />
            </div>
          ) : (
            <div className="source-list">
              {sources.map((source) => (
                <article className="panel source-card" key={source.id}>
                  <div className="source-card-head">
                    <div className="source-card-copy">
                      <div className="source-badges">
                        <Badge variant="neutral">{KIND_LABELS[source.kind]}</Badge>
                        <Badge variant={source.provenance === "pasted" ? "brand" : "neutral"}>
                          {PROVENANCE_LABELS[source.provenance]}
                        </Badge>
                        {source.url !== null ? (
                          <Badge variant="neutral">URL 참조 · 가져오지 않음</Badge>
                        ) : null}
                        {source.revision > 1 ? (
                          <Badge variant="neutral">수정 r{source.revision}</Badge>
                        ) : null}
                      </div>
                      <h3 className="source-card-title">{source.title ?? "제목 없는 소스"}</h3>
                    </div>
                    <Button
                      aria-label={`소스 편집: ${source.title ?? KIND_LABELS[source.kind]}`}
                      onClick={() => startEdit(source)}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      편집
                    </Button>
                  </div>
                  {source.url !== null ? (
                    <div className="source-url-box">
                      <span className="source-url-label">URL 참조</span>
                      <code>{source.url}</code>
                    </div>
                  ) : null}
                  <p className="source-content">{source.content}</p>
                  <div className="source-meta">
                    <span>r{source.revision}</span>
                    <span>{PROVENANCE_LABELS[source.provenance]}</span>
                    <span>수정 {formatSourceTime(source.updatedAt)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <aside className="panel source-form-panel" aria-labelledby="source-form-title">
          <div className="panel-head">
            <div>
              <span className="panel-kicker">
                {editingSourceId === null ? "ADD SOURCE" : "EDIT SOURCE"}
              </span>
              <h2 className="panel-title" id="source-form-title" ref={formHeadingRef} tabIndex={-1}>
                {formTitle}
              </h2>
            </div>
            {editingSourceId !== null ? (
              <Badge variant="neutral">r{expectedRevision ?? 0}</Badge>
            ) : null}
          </div>

          <form className="source-form" noValidate onSubmit={handleSubmit}>
            <Field id="source-kind" label="소스 유형" required>
              <Select
                disabled={submitting}
                onValueChange={(value) => {
                  if (value === "webpage" || value === "app" || value === "manual") {
                    setKind(value);
                  }
                }}
                value={kind}
              >
                <SelectTrigger id="source-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="webpage">웹페이지</SelectItem>
                  <SelectItem value="app">앱</SelectItem>
                  <SelectItem value="manual">매뉴얼</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field id="source-title" label="제목 (선택)">
              <Input
                autoComplete="off"
                disabled={submitting}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="예: Theorvane 랜딩 페이지"
                value={title}
              />
            </Field>

            <Field
              description="URL은 참조로만 저장하며 자동으로 가져오지 않습니다."
              id="source-url"
              label="URL 참조 (선택)"
            >
              <Input
                autoComplete="off"
                disabled={submitting}
                inputMode="url"
                maxLength={2048}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://example.com/product"
                value={url}
              />
            </Field>

            <Field
              description="URL만 입력하려면 아래 명시적 샘플을 선택하거나 사실을 직접 붙여넣으세요."
              id="source-content"
              label="붙여넣은 텍스트 · 사실"
            >
              <Textarea
                disabled={submitting}
                maxLength={200000}
                onChange={(event) => setContent(event.target.value)}
                placeholder="제품 특징, 가격, 대상 고객, CTA 등 검증된 사실을 붙여넣으세요."
                rows={7}
                value={content}
              />
            </Field>

            <div className="source-check-row">
              <Checkbox
                checked={useSample}
                disabled={submitting}
                id="source-use-sample"
                onCheckedChange={(checked) => setUseSample(checked === true)}
              />
              <Label htmlFor="source-use-sample">URL만 입력한 경우 명시적 샘플 텍스트 사용</Label>
            </div>

            {formProblem !== null ? (
              <Alert
                className="source-alert"
                role="alert"
                title={formProblem.title}
                variant={formProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{formProblem.detail}</p>
                {formProblem.issues.length > 0 ? (
                  <ul className="source-issues">
                    {formProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {formProblem.code === "conflict" ? (
                  <div className="source-alert-actions">
                    <Button
                      disabled={submitting}
                      onClick={reloadAfterConflict}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      최신 목록 불러오기
                    </Button>
                  </div>
                ) : null}
              </Alert>
            ) : null}

            {notice !== null ? (
              <Alert className="source-alert" role="status" variant="success">
                {notice}
              </Alert>
            ) : null}

            <div className="source-form-actions">
              <Button disabled={submitting} size="sm" type="submit" variant="primary">
                {submitting ? "저장 중…" : editingSourceId === null ? "소스 저장" : "수정 저장"}
              </Button>
              {editingSourceId !== null ? (
                <Button
                  disabled={submitting}
                  onClick={cancelEdit}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  편집 취소
                </Button>
              ) : null}
            </div>
            <p className="source-form-note">
              URL은 참조로만 저장하며 자동으로 가져오지 않습니다. 입력 내용은 로컬에서 불활성
              텍스트로 취급합니다.
            </p>
          </form>
        </aside>
      </div>
    </section>
  );
}
