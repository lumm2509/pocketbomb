import { StatusBadge, type StatusColor } from "@/components/common/status-badge"

export const DELIVERY_STATUSES = ["success", "failed", "retrying", "pending", "disabled"]

const colors: Record<string, StatusColor> = { success: "success", failed: "critical", retrying: "warning", pending: "info" }

export const DeliveryStatus = ({ status }: { status: string }) => <StatusBadge color={colors[status]}>{status}</StatusBadge>

export const ResponseStatus = ({ code }: { code?: number }) =>
  code ? <StatusBadge color={code < 300 ? "success" : code < 500 ? "warning" : "critical"}>{code}</StatusBadge> : <span className="text-muted-foreground">–</span>
