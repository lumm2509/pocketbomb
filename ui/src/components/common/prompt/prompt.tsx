import { useState, useSyncExternalStore } from "react"
import { useTranslation } from "react-i18next"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

type PromptOptions = {
  title: string
  description?: string
  confirmText?: string
  destructive?: boolean
  /** Text that has to be typed in order to confirm. */
  verificationText?: string
}

type State = (PromptOptions & { resolve: (confirmed: boolean) => void }) | null

let current: State = null
const listeners = new Set<() => void>()

const set = (state: State) => {
  current = state
  listeners.forEach((listener) => listener())
}

/** Asks for a confirmation and returns the answer. */
export const prompt = (options: PromptOptions) =>
  new Promise<boolean>((resolve) => {
    current?.resolve(false)
    set({ ...options, resolve })
  })

/** Host of the [prompt] dialogs (rendered once). */
export const Prompt = () => {
  const state = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current
  )

  return state && <PromptDialog key={state.title} state={state} />
}

const PromptDialog = ({ state }: { state: NonNullable<State> }) => {
  const { t } = useTranslation()
  const [text, setText] = useState("")

  const close = (confirmed: boolean) => {
    state.resolve(confirmed)
    set(null)
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && close(false)}>
      <AlertDialogContent>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            close(true)
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{state.title}</AlertDialogTitle>
            <AlertDialogDescription className={state.description ? "whitespace-pre-line" : "sr-only"}>
              {state.description || state.title}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {state.verificationText && (
            <label className="space-y-1.5">
              <span className="text-muted-foreground">{t("Type {{text}} to confirm:", { text: state.verificationText })}</span>
              <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} />
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel type="button">{t("Cancel")}</AlertDialogCancel>
            <Button
              type="submit"
              variant={state.destructive ? "destructive" : "default"}
              disabled={!!state.verificationText && text !== state.verificationText}
            >
              {state.confirmText || t("Continue")}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}
