import type { ComponentProps, FormEvent } from "react"

/** Form that can be submitted with Cmd/Ctrl + Enter or Cmd/Ctrl + S and ignores the submits of nested forms. */
export const KeyboundForm = ({ onSubmit, onKeyDown, ...props }: ComponentProps<"form">) => (
  <form
    noValidate
    {...props}
    onSubmit={(e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      e.stopPropagation()
      onSubmit?.(e as never)
    }}
    onKeyDown={(e) => {
      onKeyDown?.(e)
      if ((e.metaKey || e.ctrlKey) && (e.key === "Enter" || e.key.toLowerCase() === "s")) {
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.requestSubmit()
      }
    }}
  />
)
