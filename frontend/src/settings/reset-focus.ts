export interface ResetFocusDocument {
  readonly activeElement: unknown;
  readonly body: unknown;
  readonly documentElement: unknown;
}

export interface ResetFocusTrigger {
  readonly disabled: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
}

export interface ResetFocusRestorer {
  request(): void;
  settleIfReady(
    documentLike: ResetFocusDocument,
    trigger: ResetFocusTrigger | null,
    resetting: boolean,
  ): boolean;
}

function restoreResetFocusIfUnclaimed(
  documentLike: ResetFocusDocument,
  trigger: ResetFocusTrigger | null,
): boolean {
  if (trigger === null || trigger.disabled) return false;
  const active = documentLike.activeElement;
  const focusUnclaimed =
    active === null || active === documentLike.body || active === documentLike.documentElement;
  if (!focusUnclaimed) return false;
  trigger.focus({ preventScroll: true });
  return true;
}

export function createResetFocusRestorer(): ResetFocusRestorer {
  let pending = false;
  return {
    request() {
      pending = true;
    },
    settleIfReady(documentLike, trigger, resetting) {
      if (!pending || resetting) return false;
      pending = false;
      return restoreResetFocusIfUnclaimed(documentLike, trigger);
    },
  };
}
