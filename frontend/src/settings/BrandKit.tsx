import {
  Alert,
  Badge,
  Button,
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
} from "@theorvane/design-system";
import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BRAND_PRESETS,
  BRAND_TONES,
  brandPresetFor,
  contrastFeedbackLabel,
  contrastRatio,
  isBrandTone,
  isHexColor,
  MEDIA_ASSET_KINDS,
  type MediaAssetKind,
  type WorkspaceId,
} from "../../../src/studio.ts";
import type { StudioClient } from "../sources/client.ts";
import { createWorkspaceConfigFlow } from "./workspace-config-flow.ts";

interface BrandKitProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const MEDIA_KIND_LABELS: Record<MediaAssetKind, string> = {
  logo: "로고",
  image: "이미지",
  document: "문서",
};

function previewColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  return isHexColor(trimmed) ? trimmed.toUpperCase() : fallback;
}

function contrastSummary(accent: string, ink: string, paper: string): string {
  const accentRatio = contrastRatio(accent, paper);
  const inkRatio = contrastRatio(ink, paper);
  if (accentRatio === null || inkRatio === null) {
    return "대비 · HEX 6자리 값을 입력하면 계산됩니다.";
  }
  return `대비 · 액센트/페이퍼 ${accentRatio.toFixed(2)}:1 (${contrastFeedbackLabel(accentRatio)}) · 잉크/페이퍼 ${inkRatio.toFixed(2)}:1 (${contrastFeedbackLabel(inkRatio)})`;
}

function fileExtension(filename: string): string {
  const trimmed = filename.trim();
  const dot = trimmed.lastIndexOf(".");
  return dot > 0 && dot < trimmed.length - 1 ? trimmed.slice(dot + 1).toUpperCase() : "FILE";
}

export function BrandKit({ client, workspaceId, workspaceName }: BrandKitProps) {
  const [flow] = useState(() => createWorkspaceConfigFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const formHeadingRef = useRef<HTMLHeadingElement>(null);
  const [mediaKind, setMediaKind] = useState<MediaAssetKind>("logo");
  const [mediaLabel, setMediaLabel] = useState("");
  const [mediaFilename, setMediaFilename] = useState("");

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  const busy =
    snapshot.loading ||
    snapshot.brandSubmitting ||
    snapshot.settingsSubmitting ||
    snapshot.resetting ||
    snapshot.brandReloading ||
    snapshot.settingsReloading ||
    snapshot.resetReloading ||
    snapshot.loadProblem !== null;
  const draft = snapshot.brandDraft;
  const previewAccent = previewColor(draft.accent, BRAND_PRESETS.theorvane.accent);
  const previewInk = previewColor(draft.ink, BRAND_PRESETS.theorvane.ink);
  const previewPaper = previewColor(draft.paper, BRAND_PRESETS.theorvane.paper);
  const draftPreset = brandPresetFor(draft.accent, draft.ink, draft.paper, draft.tone);
  const previewStyle = {
    "--bp-accent": previewAccent,
    "--bp-ink": previewInk,
    "--bp-paper": previewPaper,
  } as CSSProperties;
  const brandDirty =
    snapshot.brandKit !== null &&
    (draft.name !== snapshot.brandKit.name ||
      draft.accent !== snapshot.brandKit.accent ||
      draft.ink !== snapshot.brandKit.ink ||
      draft.paper !== snapshot.brandKit.paper ||
      draft.tone !== snapshot.brandKit.tone ||
      JSON.stringify(draft.mediaAssets) !== JSON.stringify(snapshot.brandKit.mediaAssets));

  function focusForm(): void {
    formHeadingRef.current?.scrollIntoView({ block: "start" });
    formHeadingRef.current?.focus({ preventScroll: true });
  }

  function applyPreset(key: "theorvane" | "mono"): void {
    const preset = BRAND_PRESETS[key];
    flow.updateBrandDraft({
      name: preset.name,
      accent: preset.accent,
      ink: preset.ink,
      paper: preset.paper,
      tone: preset.tone,
    });
  }

  function addMediaAsset(): void {
    if (mediaLabel.trim().length === 0 && mediaFilename.trim().length === 0) return;
    if (
      flow.updateBrandDraft({
        mediaAssets: [
          ...draft.mediaAssets,
          { kind: mediaKind, label: mediaLabel, filename: mediaFilename },
        ],
      })
    ) {
      setMediaLabel("");
      setMediaFilename("");
    }
  }

  async function handleSubmitBrand(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await flow.saveBrand();
  }

  async function handleReloadBrand(): Promise<void> {
    const succeeded = await flow.reloadBrandAfterConflict();
    if (succeeded) focusForm();
  }

  return (
    <section className="view" id="view-brand" aria-labelledby="brand-title">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">
            <span className="eyebrow-num">04</span>
            <span>Media / Brand Kit</span>
          </div>
          <h1 className="page-title" id="brand-title" tabIndex={-1}>
            미디어 · 브랜드 키트
          </h1>
          <p className="page-lead">
            브랜드명·팔레트·톤과 로컬 미디어 자산 메타데이터를 편집합니다. 저장한 브랜드 키트는
            워크스페이스별 로컬 SQLite에 보관되며, 이미지 업로드나 외부 URL 가져오기는 없습니다.
          </p>
        </div>
        <div className="page-head-aside">
          <Badge className="badge-demo" variant="neutral">
            {workspaceName} ·{" "}
            {snapshot.brandKit === null ? "BRAND KIT" : `r${snapshot.brandKit.revision}`}
          </Badge>
          <Button asChild size="sm" variant="secondary">
            <a href="#/settings">
              연결 · 호스팅 설정 <span aria-hidden="true">→</span>
            </a>
          </Button>
        </div>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="panel config-state" role="status">
          <Spinner label="브랜드 키트를 불러오는 중" />
          <p>브랜드 키트를 불러오는 중…</p>
        </div>
      ) : snapshot.loadProblem !== null ? (
        <div className="panel config-state">
          <Alert role="alert" title={snapshot.loadProblem.title} variant="danger">
            <p>{snapshot.loadProblem.detail}</p>
            <div className="source-alert-actions">
              <Button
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
        </div>
      ) : (
        <div className="settings-grid">
          <form className="panel brand-editor" noValidate onSubmit={handleSubmitBrand}>
            <div className="panel-head">
              <div>
                <span className="panel-kicker">BRAND KIT</span>
                <h2
                  className="panel-title"
                  id="brand-editor-title"
                  ref={formHeadingRef}
                  tabIndex={-1}
                >
                  브랜드 아이덴티티
                </h2>
              </div>
              <div className="config-head-badges">
                {brandDirty ? <Badge variant="warning">저장되지 않은 변경</Badge> : null}
                <Badge variant="neutral">
                  {draftPreset === "custom" ? "사용자 지정" : BRAND_PRESETS[draftPreset].label}
                </Badge>
              </div>
            </div>

            <fieldset aria-label="브랜드 프리셋" className="brand-presets">
              <Button
                aria-pressed={draftPreset === "theorvane"}
                disabled={busy}
                onClick={() => applyPreset("theorvane")}
                size="sm"
                type="button"
                variant="secondary"
              >
                {BRAND_PRESETS.theorvane.label}
              </Button>
              <Button
                aria-pressed={draftPreset === "mono"}
                disabled={busy}
                onClick={() => applyPreset("mono")}
                size="sm"
                type="button"
                variant="secondary"
              >
                {BRAND_PRESETS.mono.label}
              </Button>
            </fieldset>

            <div className="brand-id-row">
              <div
                aria-label="브랜드 로고 플레이스홀더"
                className="logo-placeholder"
                role="img"
                style={previewStyle}
              >
                <svg aria-hidden="true" viewBox="0 0 32 32">
                  <rect className="bp-ink" height="12" width="12" x="2" y="2" />
                  <rect className="bp-accent" height="12" width="12" x="18" y="2" />
                  <rect className="bp-accent" height="12" width="12" x="2" y="18" />
                  <rect className="bp-ink" height="12" width="12" x="18" y="18" />
                </svg>
              </div>
              <div className="brand-id-copy">
                <Field
                  description="로고는 지오메트릭 플레이스홀더이며 이미지 업로드는 포함되지 않습니다."
                  id="brand-name"
                  label="브랜드명"
                  required
                >
                  <Input
                    autoComplete="off"
                    disabled={busy}
                    maxLength={24}
                    onChange={(event) => flow.updateBrandDraft({ name: event.target.value })}
                    value={draft.name}
                  />
                </Field>
              </div>
            </div>

            <fieldset aria-label="브랜드 팔레트" className="palette-grid">
              {(
                [
                  { key: "accent", label: "액센트", value: draft.accent },
                  { key: "ink", label: "잉크", value: draft.ink },
                  { key: "paper", label: "페이퍼", value: draft.paper },
                ] as const
              ).map((field) => (
                <div className="palette-field" key={field.key}>
                  <Label htmlFor={`brand-${field.key}-hex`}>{field.label}</Label>
                  <div className="color-control">
                    <input
                      aria-label={`${field.label} 색상 선택`}
                      className="color-picker"
                      disabled={busy}
                      onChange={(event) =>
                        flow.updateBrandDraft({ [field.key]: event.target.value.toUpperCase() })
                      }
                      type="color"
                      value={previewColor(field.value, BRAND_PRESETS.theorvane[field.key])}
                    />
                    <Input
                      autoComplete="off"
                      disabled={busy}
                      id={`brand-${field.key}-hex`}
                      maxLength={7}
                      onChange={(event) =>
                        flow.updateBrandDraft({ [field.key]: event.target.value })
                      }
                      spellCheck={false}
                      value={field.value}
                    />
                  </div>
                </div>
              ))}
            </fieldset>

            <Field
              description="톤은 미리보기 캡션과 이후 승인 구성에 표시됩니다."
              id="brand-tone"
              label="브랜드 톤"
            >
              <Select
                disabled={busy}
                onValueChange={(value) => {
                  if (isBrandTone(value)) flow.updateBrandDraft({ tone: value });
                }}
                value={draft.tone}
              >
                <SelectTrigger id="brand-tone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BRAND_TONES.map((tone) => (
                    <SelectItem key={tone} value={tone}>
                      {tone}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <div className="brand-live" style={previewStyle}>
              <div className="brand-live-head">
                <span className="panel-kicker">LIVE PREVIEW</span>
                <span className="kit-code">
                  {draftPreset === "custom"
                    ? "KIT · CUSTOM"
                    : `KIT · ${BRAND_PRESETS[draftPreset].id.toUpperCase()}`}
                </span>
              </div>
              <div className="brand-live-card">
                <div className="brand-live-top">
                  <svg aria-hidden="true" viewBox="0 0 32 32">
                    <rect className="bl-ink" height="12" width="12" x="2" y="2" />
                    <rect className="bl-accent" height="12" width="12" x="18" y="2" />
                    <rect className="bl-accent" height="12" width="12" x="2" y="18" />
                    <rect className="bl-ink" height="12" width="12" x="18" y="18" />
                  </svg>
                  <span>{draft.name.trim() || "브랜드명"}</span>
                </div>
                <p className="brand-live-headline">
                  한 소스, 네 채널.
                  <br />
                  태도는 그대로.
                </p>
                <div className="brand-live-tags">
                  <span className="brand-live-accent">
                    <span aria-hidden="true" className="brand-live-square" />
                    액센트 {previewAccent}
                  </span>
                  <span className="brand-live-tone">{draft.tone}</span>
                </div>
              </div>
              <p className="contrast-note">
                {contrastSummary(draft.accent, draft.ink, draft.paper)}
              </p>
            </div>

            {snapshot.brandProblem !== null ? (
              <Alert
                className="source-alert"
                role="alert"
                title={snapshot.brandProblem.title}
                variant={snapshot.brandProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{snapshot.brandProblem.detail}</p>
                {snapshot.brandProblem.issues.length > 0 ? (
                  <ul className="source-issues">
                    {snapshot.brandProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {snapshot.brandProblem.code === "conflict" ? (
                  <div className="source-alert-actions">
                    <Button
                      disabled={busy}
                      onClick={() => {
                        void handleReloadBrand();
                      }}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {snapshot.brandReloading ? "불러오는 중…" : "최신 브랜드 불러오기"}
                    </Button>
                  </div>
                ) : null}
              </Alert>
            ) : null}

            {snapshot.brandReloadProblem !== null ? (
              <Alert
                className="source-alert"
                role="alert"
                title={snapshot.brandReloadProblem.title}
                variant="danger"
              >
                <p>{snapshot.brandReloadProblem.detail}</p>
              </Alert>
            ) : null}

            {snapshot.brandNotice !== null ? (
              <Alert className="source-alert" role="status" variant="success">
                {snapshot.brandNotice}
              </Alert>
            ) : null}

            <div className="source-form-actions">
              <Button disabled={busy} size="sm" type="submit" variant="primary">
                {snapshot.brandSubmitting ? "저장 중…" : "브랜드 설정 저장"}
              </Button>
              <Button
                disabled={busy}
                onClick={() => applyPreset("theorvane")}
                size="sm"
                type="button"
                variant="secondary"
              >
                Theorvane 기본값으로
              </Button>
            </div>
            <p className="source-form-note">
              저장하면 현재 워크스페이스의 브랜드 키트 revision이 증가합니다. 이후 초안 생성 시
              브랜드 스냅샷을 고정하고 변경 시 명시적 재적용을 요구할 예정입니다.
            </p>
          </form>

          <div className="settings-col">
            <section className="panel media-panel" aria-labelledby="media-title">
              <div className="panel-head">
                <div>
                  <span className="panel-kicker">MEDIA LIBRARY</span>
                  <h2 className="panel-title" id="media-title">
                    로컬 미디어 자산
                  </h2>
                </div>
                <Badge variant="neutral">참조 {draft.mediaAssets.length}개</Badge>
              </div>

              {draft.mediaAssets.length === 0 ? (
                <EmptyState
                  description="파일명과 라벨만 안전한 로컬 참조로 추가할 수 있습니다. 실제 업로드나 외부 URL 가져오기는 없습니다."
                  icon={<span className="offline-mark">MEDIA</span>}
                  title="저장된 로컬 미디어 자산이 없습니다"
                />
              ) : (
                <div className="media-grid">
                  {(() => {
                    const keyCounts = new Map<string, number>();
                    return draft.mediaAssets.map((asset, index) => {
                      const baseKey = `${asset.kind}:${asset.label}:${asset.filename}`;
                      const occurrence = keyCounts.get(baseKey) ?? 0;
                      keyCounts.set(baseKey, occurrence + 1);
                      return (
                        <article
                          className="media-tile"
                          key={`${baseKey}:${occurrence}`}
                          style={previewStyle}
                        >
                          <div aria-hidden="true" className="media-tile-art">
                            <span className="media-ext">{fileExtension(asset.filename)}</span>
                          </div>
                          <div className="media-tile-info">
                            <span className="media-tile-label">
                              {MEDIA_KIND_LABELS[asset.kind]}
                            </span>
                            <span className="media-tile-name">
                              {asset.label.trim() || "라벨 없음"}
                            </span>
                            <span className="media-tile-meta">
                              {asset.filename.trim() || "파일명 없음"}
                            </span>
                          </div>
                          <Button
                            aria-label={`미디어 자산 제거: ${asset.label.trim() || asset.filename.trim() || occurrence + 1}`}
                            disabled={busy}
                            onClick={() =>
                              flow.updateBrandDraft({
                                mediaAssets: draft.mediaAssets.filter(
                                  (_, itemIndex) => itemIndex !== index,
                                ),
                              })
                            }
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            제거
                          </Button>
                        </article>
                      );
                    });
                  })()}
                </div>
              )}

              <div className="media-add-row">
                <Field id="media-kind" label="자산 유형">
                  <Select
                    disabled={busy}
                    onValueChange={(value) => {
                      if (value === "logo" || value === "image" || value === "document") {
                        setMediaKind(value);
                      }
                    }}
                    value={mediaKind}
                  >
                    <SelectTrigger id="media-kind">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MEDIA_ASSET_KINDS.map((kind) => (
                        <SelectItem key={kind} value={kind}>
                          {MEDIA_KIND_LABELS[kind]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field id="media-label" label="라벨">
                  <Input
                    autoComplete="off"
                    disabled={busy}
                    maxLength={60}
                    onChange={(event) => setMediaLabel(event.target.value)}
                    placeholder="예: 브랜드 로고"
                    value={mediaLabel}
                  />
                </Field>
                <Field id="media-filename" label="로컬 파일명">
                  <Input
                    autoComplete="off"
                    disabled={busy}
                    maxLength={120}
                    onChange={(event) => setMediaFilename(event.target.value)}
                    placeholder="logo.svg"
                    value={mediaFilename}
                  />
                </Field>
                <Button
                  disabled={busy}
                  onClick={addMediaAsset}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  자산 추가
                </Button>
              </div>
              <p className="field-hint">
                실제 파일 업로드·분석·외부 전송은 없습니다. 파일명은 경로나 URL 없이 안전한 로컬
                이름만 허용하며 변경 사항은 브랜드 설정 저장 시 함께 저장됩니다.
              </p>
            </section>

            <section className="panel" aria-labelledby="brand-scope-title">
              <div className="panel-head">
                <div>
                  <span className="panel-kicker">APPLIES TO</span>
                  <h2 className="panel-title" id="brand-scope-title">
                    브랜드 적용 범위
                  </h2>
                </div>
              </div>
              <ul className="rule-list">
                <li>
                  <strong>컴포저 미리보기</strong>
                  <span>
                    액센트·잉크·페이퍼와 브랜드명이 이후 채널 프레임 미리보기에 반영됩니다.
                  </span>
                </li>
                <li>
                  <strong>스냅샷 · 명시적 재적용</strong>
                  <span>
                    브랜드 revision은 저장할 때마다 증가하며, 이후 초안은 생성 시점 스냅샷을
                    유지합니다.
                  </span>
                </li>
                <li>
                  <strong>고정된 앱 크롬</strong>
                  <span>
                    앱 UI 강조색은 Signal Pink로 고정되며 브랜드 팔레트는 콘텐츠 미리보기에만
                    적용됩니다.
                  </span>
                </li>
              </ul>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}
