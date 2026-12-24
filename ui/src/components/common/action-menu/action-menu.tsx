import { Ellipsis } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export type Action = {
  icon?: ReactNode
  label: string
  disabled?: boolean
  destructive?: boolean
} & ({ to: string; onClick?: never } | { onClick: () => void; to?: never })

export type ActionGroup = { actions: (Action | false | undefined | null)[] }

type ActionMenuProps = { groups: ActionGroup[]; children?: ReactNode; align?: "start" | "end" }

export const ActionMenu = ({ groups, children, align = "end" }: ActionMenuProps) => {
  const { t } = useTranslation()

  const visible = groups
    .map((group) => group.actions.filter((a): a is Action => !!a))
    .filter((actions) => actions.length > 0)

  if (!visible.length) {
    return null
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {children ?? (
          <Button variant="ghost" size="icon-sm" aria-label={t("Actions")}>
            <Ellipsis />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} onClick={(e) => e.stopPropagation()}>
        {visible.map((actions, i) => (
          <div key={i}>
            {i > 0 && <DropdownMenuSeparator />}
            {actions.map((action) =>
              action.to ? (
                <DropdownMenuItem key={action.label} asChild disabled={action.disabled}>
                  <Link to={action.to}>
                    {action.icon}
                    {action.label}
                  </Link>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  key={action.label}
                  variant={action.destructive ? "destructive" : "default"}
                  disabled={action.disabled}
                  onSelect={() => action.onClick?.()}
                >
                  {action.icon}
                  {action.label}
                </DropdownMenuItem>
              )
            )}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
