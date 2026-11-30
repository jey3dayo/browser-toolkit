import { t } from "@/i18n";

export function formatElapsed(ms: number): string {
  // Truncate before splitting into minutes to keep the displayed seconds below 60.
  const totalTenths = Math.floor(ms / 100);
  const totalSeconds = totalTenths / 10;
  if (totalSeconds < 60) {
    return t("overlay.status.elapsedSeconds", {
      seconds: totalSeconds.toFixed(1),
    });
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return t("overlay.status.elapsedMinutes", {
    minutes,
    seconds: seconds.toFixed(1),
  });
}
