import { CodeEditor } from "@/components/common/code-editor"
import { CopyButton } from "@/components/common/copy-button"

/** Read-only JSON (or text) block. */
export const JsonView = ({ data, maxHeight = "420px" }: { data: unknown; maxHeight?: string }) => {
  const text = typeof data === "string" ? data : JSON.stringify(data, null, 2)

  return (
    <div className="relative">
      <CodeEditor value={text ?? ""} language={typeof data === "string" ? "text" : "json"} readOnly maxHeight={maxHeight} />
      <CopyButton content={text ?? ""} className="bg-card absolute top-1.5 right-1.5" />
    </div>
  )
}
