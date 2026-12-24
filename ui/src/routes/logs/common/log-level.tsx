import { StatusBadge, type StatusColor } from "@/components/common/status-badge"

export const logLevels: { value: number; label: string; color: StatusColor }[] = [
  { value: -4, label: "DEBUG", color: "neutral" },
  { value: 0, label: "INFO", color: "info" },
  { value: 4, label: "WARN", color: "warning" },
  { value: 8, label: "ERROR", color: "critical" },
]

export const LogLevel = ({ level }: { level: number }) => {
  const info = logLevels.find((l) => l.value === level)

  return <StatusBadge color={info?.color}>{info?.label ?? level}</StatusBadge>
}
