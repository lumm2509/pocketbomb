import Image from "@tiptap/extension-image"
import { EditorContent, useEditor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { Bold, Code, Heading2, Heading3, ImageIcon, Italic, Link2, List, ListOrdered, Quote, Redo2, Strikethrough, Undo2 } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { CodeEditor } from "@/components/common/code-editor"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type RichEditorProps = {
  value: string
  onChange: (value: string) => void
  id?: string
  "aria-invalid"?: boolean
  "aria-describedby"?: string
}

const supported = new Set(
  "p,br,strong,b,em,i,s,u,code,pre,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,hr,a,img".split(",")
)

/** Reports whether the visual editor could lose part of the content. */
const isUnsupported = (html: string) => {
  const { body } = new DOMParser().parseFromString(html, "text/html")
  return [...body.querySelectorAll("*")].some((el) => !supported.has(el.localName) || el.hasAttribute("style") || el.hasAttribute("class"))
}

const RichEditor = ({ value, onChange, ...props }: RichEditorProps) => {
  const { t } = useTranslation()
  const [isSource, setIsSource] = useState(() => isUnsupported(value))

  return (
    <div className={cn("border-input bg-card overflow-hidden rounded-lg border", props["aria-invalid"] && "border-destructive")}>
      {isSource ? (
        <CodeEditor {...props} language="html" value={value} onChange={onChange} minHeight="160px" maxHeight="480px" className="rounded-none border-0" />
      ) : (
        <VisualEditor {...props} value={value} onChange={onChange} />
      )}
      <div className="text-muted-foreground flex items-center justify-between border-t px-2 py-1 text-xs">
        <span>{isSource && isUnsupported(value) && t("The visual editor would remove part of this HTML.")}</span>
        <Button type="button" variant="ghost" size="xs" onClick={() => setIsSource(!isSource)}>
          {isSource ? t("Visual editor") : "HTML"}
        </Button>
      </div>
    </div>
  )
}

const VisualEditor = ({ value, onChange, ...props }: RichEditorProps) => {
  const { t } = useTranslation()
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), Image],
    content: value,
    injectCSS: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { class: "rich-text min-h-40 max-h-[480px] overflow-y-auto px-3 py-2 outline-none", ...(props.id && { id: props.id }) },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  })

  // external changes, e.g. after a reset
  useEffect(() => {
    if (editor && !editor.isDestroyed && value !== editor.getHTML() && !(editor.isEmpty && !value)) {
      editor.commands.setContent(value, { emitUpdate: false })
    }
  }, [editor, value])

  if (!editor) {
    return null
  }

  const chain = () => editor.chain().focus()
  const setLink = () => {
    const url = window.prompt(t("Link URL"), editor.getAttributes("link").href ?? "https://")
    if (url !== null) {
      if (url) {
        chain().extendMarkRange("link").setLink({ href: url }).run()
      } else {
        chain().extendMarkRange("link").unsetLink().run()
      }
    }
  }
  const addImage = () => {
    const src = window.prompt(t("Image URL"), "https://")
    if (src) {
      chain().setImage({ src }).run()
    }
  }

  const tools = [
    { icon: Heading2, label: t("Heading 2"), active: editor.isActive("heading", { level: 2 }), run: () => chain().toggleHeading({ level: 2 }).run() },
    { icon: Heading3, label: t("Heading 3"), active: editor.isActive("heading", { level: 3 }), run: () => chain().toggleHeading({ level: 3 }).run() },
    { icon: Bold, label: t("Bold"), active: editor.isActive("bold"), run: () => chain().toggleBold().run() },
    { icon: Italic, label: t("Italic"), active: editor.isActive("italic"), run: () => chain().toggleItalic().run() },
    { icon: Strikethrough, label: t("Strikethrough"), active: editor.isActive("strike"), run: () => chain().toggleStrike().run() },
    { icon: List, label: t("Bullet list"), active: editor.isActive("bulletList"), run: () => chain().toggleBulletList().run() },
    { icon: ListOrdered, label: t("Numbered list"), active: editor.isActive("orderedList"), run: () => chain().toggleOrderedList().run() },
    { icon: Quote, label: t("Quote"), active: editor.isActive("blockquote"), run: () => chain().toggleBlockquote().run() },
    { icon: Code, label: t("Code block"), active: editor.isActive("codeBlock"), run: () => chain().toggleCodeBlock().run() },
    { icon: Link2, label: t("Link"), active: editor.isActive("link"), run: setLink },
    { icon: ImageIcon, label: t("Image"), active: false, run: addImage },
    { icon: Undo2, label: t("Undo"), active: false, run: () => chain().undo().run() },
    { icon: Redo2, label: t("Redo"), active: false, run: () => chain().redo().run() },
  ]

  return (
    <>
      <div className="flex flex-wrap gap-0.5 border-b p-1">
        {tools.map(({ icon: Icon, label, active, run }) => (
          <Button key={label} type="button" variant="ghost" size="icon-xs" aria-label={label} title={label} aria-pressed={active} className={cn(active && "bg-accent")} onClick={run}>
            <Icon />
          </Button>
        ))}
      </div>
      <EditorContent editor={editor} />
    </>
  )
}

export default RichEditor
