import { autocompletion, type CompletionContext } from "@codemirror/autocomplete"
import { html } from "@codemirror/lang-html"
import { json } from "@codemirror/lang-json"
import { sql } from "@codemirror/lang-sql"
import { EditorState, type Extension } from "@codemirror/state"
import { keymap } from "@codemirror/view"
import CodeMirror, { EditorView } from "@uiw/react-codemirror"
import { useMemo } from "react"

import { cn } from "@/lib/utils"
import { useTheme } from "@/providers/theme-provider"

export type CodeEditorProps = {
  value: string
  onChange?: (value: string) => void
  onBlur?: () => void
  onSubmit?: () => void
  language?: "json" | "sql" | "html" | "filter" | "text"
  readOnly?: boolean
  singleLine?: boolean
  placeholder?: string
  minHeight?: string
  maxHeight?: string
  completions?: string[]
  className?: string
  id?: string
  "aria-invalid"?: boolean
  "aria-label"?: string
}

const theme = EditorView.theme({
  // over the background of the dark theme of the editor
  "&": { backgroundColor: "transparent !important", fontSize: "12px" },
  "&.cm-focused": { outline: "none" },
  ".cm-content": { fontFamily: "var(--font-mono)", padding: "7px 0" },
  ".cm-line": { padding: "0 10px" },
  ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "var(--muted-foreground)" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  ".cm-tooltip": { borderRadius: "8px", border: "1px solid var(--border)", backgroundColor: "var(--popover)" },
})

const singleLineFilter = EditorState.transactionFilter.of((tr) => (tr.newDoc.lines > 1 ? [] : tr))

const Editor = ({
  value,
  onChange,
  onBlur,
  onSubmit,
  language = "text",
  readOnly,
  singleLine,
  placeholder,
  minHeight,
  maxHeight,
  completions,
  className,
  ...props
}: CodeEditorProps) => {
  const { value: appTheme } = useTheme()

  const extensions = useMemo(() => {
    const result: Extension[] = [theme]
    if (!singleLine) {
      result.push(EditorView.lineWrapping)
    } else {
      result.push(singleLineFilter)
    }
    if (language === "json") {
      result.push(json())
    } else if (language === "sql") {
      result.push(sql())
    } else if (language === "html") {
      result.push(html())
    }
    if (completions?.length) {
      const options = completions.map((label) => ({ label, type: label.startsWith("@") ? "keyword" : "variable" }))
      result.push(
        autocompletion({
          override: [
            (context: CompletionContext) => {
              const word = context.matchBefore(/[@\w.:]+/)
              return word || context.explicit ? { from: word?.from ?? context.pos, options, validFor: /^[@\w.:]*$/ } : null
            },
          ],
        })
      )
    }
    if (onSubmit) {
      result.push(
        keymap.of([
          {
            key: singleLine ? "Enter" : "Mod-Enter",
            run: () => {
              onSubmit()
              return true
            },
          },
        ])
      )
    }
    return result
  }, [language, singleLine, completions, onSubmit])

  return (
    <CodeMirror
      {...props}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      theme={appTheme}
      readOnly={readOnly}
      placeholder={placeholder}
      minHeight={minHeight}
      maxHeight={maxHeight}
      extensions={extensions}
      basicSetup={{
        lineNumbers: false,
        foldGutter: false,
        highlightActiveLine: false,
        searchKeymap: false,
        autocompletion: false,
      }}
      className={cn(
        "border-input bg-card focus-within:border-ring focus-within:ring-ring/50 min-w-0 overflow-hidden rounded-lg border focus-within:ring-[3px]",
        props["aria-invalid"] && "border-destructive",
        readOnly && "bg-muted border-border",
        className
      )}
    />
  )
}

export default Editor
