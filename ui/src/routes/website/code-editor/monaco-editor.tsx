import { useEffect, useRef } from "react"

import type { WebsiteTag } from "@/lib/js-sdk"
import { useTheme } from "@/providers/theme-provider"

import { languageOf, monaco, setThemeFiles, setThemeTags } from "./monaco"

export type Problem = { path: string; line: number; message: string }

type Props = {
  path: string
  files: string[]
  tags: WebsiteTag[]
  read: (path: string) => string | undefined
  onChange: (path: string, content: string) => void
  readOnly?: boolean
  problem?: Problem
  /** Position to show (a new object each time). */
  target?: { path: string; line: number }
}

/** Editor of VS Code. Each file keeps its own undo history, cursor and scroll. */
export const MonacoEditor = (props: Props) => {
  const { path, read, problem, target, readOnly, tags } = props
  const { value: colorScheme } = useTheme()
  const container = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(null)
  const models = useRef(new Map<string, monaco.editor.ITextModel>())
  const views = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>())
  const isSyncing = useRef(false)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    const instance = monaco.editor.create(container.current!, {
      model: null,
      automaticLayout: true,
      fontSize: 13,
      tabSize: 2,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      bracketPairColorization: { enabled: true },
      padding: { top: 8 },
    })
    editor.current = instance
    setThemeFiles(() => latest.current.files)
    const all = models.current
    return () => {
      editor.current = null
      instance.dispose()
      all.forEach((model) => model.dispose())
      all.clear()
      setThemeFiles(() => [])
    }
  }, [])

  useEffect(() => setThemeTags(tags), [tags])

  useEffect(() => {
    monaco.editor.setTheme(colorScheme === "dark" ? "vs-dark" : "vs")
  }, [colorScheme])

  useEffect(() => {
    editor.current?.updateOptions({ readOnly })
  }, [readOnly])

  // the files could be changed from the outside, e.g. discarded or saved by someone else
  useEffect(() => {
    isSyncing.current = true
    for (const [file, model] of models.current) {
      const content = read(file)
      if (content === undefined) {
        model.dispose()
        models.current.delete(file)
        views.current.delete(file)
      } else if (content.replace(/\r\n?/g, "\n") !== model.getValue(monaco.editor.EndOfLinePreference.LF)) {
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null)
      }
    }
    isSyncing.current = false
  }, [read])

  useEffect(() => {
    const instance = editor.current!
    let model = models.current.get(path)
    if (!model) {
      model = monaco.editor.createModel(read(path) ?? "", languageOf(path), monaco.Uri.parse(`theme:///${path}`))
      const created = model
      created.onDidChangeContent(() => {
        if (!isSyncing.current) {
          latest.current.onChange(path, created.getValue())
        }
      })
      models.current.set(path, created)
    }
    instance.setModel(model)
    instance.restoreViewState(views.current.get(path) ?? null)
    instance.focus()
    return () => {
      if (editor.current) {
        views.current.set(path, editor.current.saveViewState())
      }
    }
  }, [path])

  useEffect(() => {
    if (target?.path === path) {
      editor.current?.revealLineInCenter(target.line)
      editor.current?.setPosition({ lineNumber: target.line, column: 1 })
    }
  }, [target, path])

  useEffect(() => {
    for (const [file, model] of models.current) {
      const line = problem?.path === file ? Math.min(Math.max(problem.line, 1), model.getLineCount()) : 0
      monaco.editor.setModelMarkers(
        model,
        "theme",
        line ? [{ severity: monaco.MarkerSeverity.Error, message: problem!.message, startLineNumber: line, endLineNumber: line, startColumn: 1, endColumn: model.getLineMaxColumn(line) }] : []
      )
    }
  }, [problem, path])

  return <div ref={container} className="h-full w-full" />
}
