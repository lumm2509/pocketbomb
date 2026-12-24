import { StatusBadge, type StatusColor } from "@/components/common/status-badge"

const colors: Record<string, StatusColor> = { success: "success", error: "critical", denied: "warning" }

export const LLMStatus = ({ status }: { status: string }) => <StatusBadge color={colors[status]}>{status}</StatusBadge>

export const formatDuration = (ms?: number) => {
  if (!ms) {
    return "–"
  }
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`
}
