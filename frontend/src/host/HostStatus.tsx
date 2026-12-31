import { Badge, Tooltip, TooltipContent, TooltipTrigger } from "@theorvane/design-system";
import { useEffect, useState } from "react";
import type { HostCapability } from "./host-capability.ts";

export type HostStatusPhase = "checking" | "browser" | "desktop";

export interface HostStatusText {
  readonly full: string;
  readonly short: string;
  readonly details: string;
  readonly announcement: string;
  readonly mode: HostStatusPhase;
}

export function hostStatusText(capability: HostCapability, phase: HostStatusPhase): HostStatusText {
  if (phase === "checking") {
    const announcement = "로컬 호스트 연결을 확인하는 중입니다.";
    return {
      full: "호스트 확인 중",
      short: "확인 중",
      details: announcement,
      announcement,
      mode: "checking",
    };
  }
  const full = capability.label;
  const short = capability.shortLabel;
  return {
    full,
    short,
    details: capability.details,
    announcement: `${full}. ${capability.details}`,
    mode: capability.mode,
  };
}

export function useHostStatusPhase(capability: HostCapability): HostStatusPhase {
  const [phase, setPhase] = useState<HostStatusPhase>("checking");
  useEffect(() => {
    setPhase(capability.mode);
  }, [capability.mode]);
  return phase;
}

export function HostStatus({ capability }: { readonly capability: HostCapability }) {
  const phase = useHostStatusPhase(capability);
  const text = hostStatusText(capability, phase);
  return (
    <div
      className="host-status"
      data-host-mode={text.mode}
      data-host-transport={text.mode === "checking" ? "unknown" : capability.transport}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge className="host-status-badge host-status-trigger" tabIndex={0} variant="neutral">
            <span aria-hidden="true" className="host-status-dot" />
            <span className="host-status-full">{text.full}</span>
            <span className="host-status-short">{text.short}</span>
          </Badge>
        </TooltipTrigger>
        <TooltipContent className="host-status-tooltip">{text.details}</TooltipContent>
      </Tooltip>
      <span aria-atomic="true" aria-live="polite" className="host-status-live" role="status">
        {text.announcement}
      </span>
    </div>
  );
}
