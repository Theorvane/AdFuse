export interface ComposerFocusTrigger {
  readonly disabled: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

export function restoreComposerFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: ComposerFocusTrigger | null,
): boolean {
  if (trigger === null || trigger.disabled) return false;
  const focusUnclaimed =
    activeElement === null || activeElement === body || activeElement === documentElement;
  if (!focusUnclaimed) return false;
  trigger.focus({ preventScroll: false });
  trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}
