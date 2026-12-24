import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useDate } from "@/hooks/use-date"

/** Local date with the UTC value in a tooltip. */
export const DateDisplay = ({ value, relative }: { value?: string | null; relative?: boolean }) => {
  const { formatDateTime, formatRelative, parse } = useDate()
  const date = parse(value)

  if (!date) {
    return <span className="text-muted-foreground">–</span>
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={date.toISOString()} className="whitespace-nowrap tabular-nums">
          {relative ? formatRelative(date) : formatDateTime(date)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{date.toISOString().replace("T", " ")}</TooltipContent>
    </Tooltip>
  )
}
