import "monaco-editor/features/register.all"
import "monaco-editor/languages/definitions/css/register"
import "monaco-editor/languages/definitions/javascript/register"
import "monaco-editor/languages/definitions/xml/register"
import "monaco-editor/languages/features/css/register"
import "monaco-editor/languages/features/json/register"

import * as monaco from "monaco-editor/editor"
import EditorWorker from "monaco-editor/editor/editor.worker?worker"
import CSSWorker from "monaco-editor/languages/features/css/css.worker?worker"
import JSONWorker from "monaco-editor/languages/features/json/json.worker?worker"

import type { WebsiteTag } from "@/lib/js-sdk"

import { configuration, filters, language, standardTags } from "./liquid"

self.MonacoEnvironment = {
  getWorker: (_, label) => (label === "json" ? new JSONWorker() : ["css", "scss", "less"].includes(label) ? new CSSWorker() : new EditorWorker()),
}

// the colors of JSON are only loaded with its first file, but they are also needed in the {% schema %} of the others
monaco.editor.createModel("", "json").dispose()

let components: () => string[] = () => []

/** Sets the files offered by the completion of the current theme. */
export const setThemeFiles = (get: () => string[]) => {
  components = get
}

let tags: { name: string; description?: string }[] = standardTags.map((name) => ({ name }))

/** Sets the Liquid tags offered and highlighted in addition to the standard ones. */
export const setThemeTags = (themeTags: WebsiteTag[]) => {
  const names = themeTags.flatMap((tag) => (tag.hasBody ? [tag, { name: "end" + tag.name }] : [tag]))
  tags = [...standardTags.map((name) => ({ name })), ...names]
  monaco.languages.setMonarchTokensProvider("liquid", { ...language, tags: tags.map((tag) => tag.name) })
}

monaco.languages.register({ id: "liquid", extensions: [".liquid"] })
monaco.languages.setLanguageConfiguration("liquid", configuration)
monaco.languages.setMonarchTokensProvider("liquid", language)
monaco.languages.registerCompletionItemProvider("liquid", {
  triggerCharacters: ["%", "|", "'", '"', " "],
  provideCompletionItems: (model, position) => {
    const before = model.getValueInRange({ startLineNumber: position.lineNumber, startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column })
    const word = model.getWordUntilPosition(position)
    const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn }
    const { CompletionItemKind } = monaco.languages
    const items = (values: string[], kind: monaco.languages.CompletionItemKind) => ({ suggestions: values.map((label) => ({ label, kind, insertText: label, range })) })
    const names = (dir: string) =>
      components()
        .filter((path) => path.startsWith(dir + "/"))
        .map((path) => (dir === "assets" ? path.slice(dir.length + 1) : path.slice(dir.length + 1).replace(/\.\w+$/, "")))

    if (/\{%-?\s*render\s+['"][\w-]*$/.test(before)) {
      return items(names("snippets"), CompletionItemKind.File)
    }
    if (/\{\{-?\s*['"][\w.-]*$/.test(before)) {
      return items(names("assets"), CompletionItemKind.File)
    }
    if (/\{%-?\s*\w*$/.test(before)) {
      return { suggestions: tags.map((tag) => ({ label: tag.name, documentation: tag.description, kind: CompletionItemKind.Keyword, insertText: tag.name, range })) }
    }
    if (/\{[{%][^}]*\|\s*\w*$/.test(before)) {
      return items(filters, CompletionItemKind.Function)
    }
    return { suggestions: [] }
  },
})

export const languageOf = (path: string) => {
  const extension = path.split(".").pop() ?? ""
  return { liquid: "liquid", json: "json", webmanifest: "json", css: "css", js: "javascript", mjs: "javascript", svg: "xml", xml: "xml" }[extension] ?? "plaintext"
}

export { monaco }
