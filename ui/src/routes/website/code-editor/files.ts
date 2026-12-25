export const folders = ["layout", "templates", "groups", "sections", "blocks", "snippets", "assets", "config"]

const extensions: Record<string, string> = { templates: ".json", groups: ".json", config: ".json", assets: "" }

const initial: Record<string, string> = {
  sections: '<div class="container">{{ section.settings.title }}</div>\n\n{% schema %}\n{\n  "name": "New section",\n  "settings": [{ "type": "text", "id": "title", "label": "Title", "default": "Hello" }],\n  "presets": [{ "name": "New section" }]\n}\n{% endschema %}\n',
  blocks: '<p>{{ block.settings.text }}</p>\n\n{% schema %}\n{\n  "name": "New block",\n  "settings": [{ "type": "text", "id": "text", "label": "Text", "default": "Hello" }],\n  "presets": [{ "name": "New block" }]\n}\n{% endschema %}\n',
  templates: '{\n  "sections": {},\n  "order": []\n}\n',
  groups: '{\n  "sections": {},\n  "order": []\n}\n',
  config: "{}\n",
}

export const folderOf = (path: string) => path.split("/")[0]

export const initialContent = (path: string) => (path.endsWith(".svg") ? '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n' : (initial[folderOf(path)] ?? ""))

/** Adds the extension if it's missing. */
export const filePath = (folder: string, name: string) => {
  const extension = extensions[folder] ?? ".liquid"
  return `${folder}/${name}${name.endsWith(extension) ? "" : extension}`
}

const binary = "png|jpg|jpeg|gif|webp|avif|ico|woff|woff2|ttf|otf"
// the same rules of the server (tools/theme)
const validPath = new RegExp(
  `^(?:(?:layout|sections|blocks|snippets)/[\\w-]{1,64}\\.liquid|(?:templates|groups|config)/[\\w-]{1,64}\\.json|assets/[\\w-][\\w.-]{0,99}\\.(?:css|js|mjs|json|svg|txt|xml|webmanifest|${binary}))$`
)

export const isValidPath = (path: string) => validPath.test(path)
export const isBinaryPath = (path: string) => new RegExp(`\\.(?:${binary})$`).test(path)
export const isImagePath = (path: string) => /\.(?:png|jpe?g|gif|webp|avif|ico|svg)$/.test(path)

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

/** Content of an uploaded file as expected by the API: base64 for the images and fonts. */
export const readUpload = (path: string, file: File) => (isBinaryPath(path) ? toBase64(file) : file.text())

export type Match = { path: string; line: number; text: string }

const MAX_MATCHES = 200

export const search = (paths: string[], read: (path: string) => string | undefined, query: string) => {
  const needle = query.toLowerCase()
  const names = paths.filter((path) => path.toLowerCase().includes(needle))
  const matches: Match[] = []
  for (const path of query.length > 1 ? paths : []) {
    if (isBinaryPath(path)) {
      continue
    }
    const lines = (read(path) ?? "").split("\n")
    for (let i = 0; i < lines.length && matches.length < MAX_MATCHES; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        matches.push({ path, line: i + 1, text: lines[i].trim().slice(0, 200) })
      }
    }
  }
  return { names, matches }
}
