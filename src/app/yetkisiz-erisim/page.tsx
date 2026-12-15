import { redirect } from "next/navigation";

export default function UnauthorizedDirectAccessPage() {
  const rawPanel = (
    process.env.PANEL_URL ||
    process.env.PANEL_INTERNAL_URL ||
    "https://www.vakifyonetim.space"
  )
    .trim()
    .replace(/\/+$/, "");
  const panelUrl =
    rawPanel === "https://vakifyonetim.space"
      ? "https://www.vakifyonetim.space"
      : rawPanel;
  redirect(panelUrl);
}
