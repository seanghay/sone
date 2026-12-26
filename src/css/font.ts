import type { SpanProps } from "../nodes/index.ts";

/**
 * Build CSS font string from span properties
 * @param props - span properties containing font info
 * @returns CSS font string for canvas context
 * @example fontBuilder({font: ["Arial"], size: 14, weight: "bold"}) // "bold 14px Arial"
 */
export function fontBuilder(props: SpanProps): string {
  const family = props.font != null ? props.font?.join(", ") : "";
  const size = props.size ?? "";
  const weight = props.weight ?? "";
  const style = props.style ?? "";
  return `${style} ${weight} ${size}px ${family}`.trim();
}
