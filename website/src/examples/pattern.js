import { Column, Path } from "sone";

/** Fine lines that cross each other in a ring, as on banknotes. */
const lines = Array.from({ length: 30 }, (_, line) => {
  const points = Array.from({ length: 720 }, (_, step) => {
    const angle = (step / 360) * Math.PI;
    const wave =
      Math.sin(12 * angle + (line / 15) * Math.PI) * Math.cos(3 * angle);
    const radius = 230 * (0.7 + 0.3 * wave);
    const x = 230 + radius * Math.cos(angle);
    const y = 230 + radius * Math.sin(angle);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return `M${points.join("L")}Z`;
});

export default Column(
  Path(lines.join("")).stroke("#0b4a3f").strokeWidth(0.7).fill("none"),
)
  .size(560, 540)
  .alignItems("center")
  .justifyContent("center")
  .bg("#f6f3e8");
