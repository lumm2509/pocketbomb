import type { languages } from "monaco-editor/editor"

/** The other ones are sent by the server, see WebsiteInfo.tags. */
export const standardTags = [
  "assign", "break", "capture", "case", "comment", "continue", "cycle", "decrement", "echo", "else", "elsif", "endcapture", "endcase", "endcomment", "endfor", "endif", "endjavascript",
  "endraw", "endschema", "endstylesheet", "endtablerow", "endunless", "for", "if", "increment", "javascript", "raw", "schema", "stylesheet", "tablerow", "unless", "when",
]

export const filters = [
  "abs", "append", "asset_url", "at_least", "at_most", "base64_decode", "base64_encode", "capitalize", "ceil", "color_brightness", "color_darken", "color_lighten", "compact",
  "concat", "date", "default", "default_pagination", "divided_by", "downcase", "escape", "escape_once", "field", "file_url", "first", "floor", "join", "json", "last", "lstrip", "map", "minus",
  "modulo", "newline_to_br", "plus", "prepend", "raw", "remove", "remove_first", "replace", "replace_first", "reverse", "round", "rstrip", "size", "slice", "sort",
  "sort_natural", "split", "strip", "strip_html", "strip_newlines", "times", "truncate", "truncatewords", "uniq", "upcase", "url_decode", "url_encode", "where",
]

export const configuration: languages.LanguageConfiguration = {
  comments: { blockComment: ["{% comment %}", "{% endcomment %}"] },
  brackets: [
    ["<!--", "-->"],
    ["{{", "}}"],
    ["{%", "%}"],
    ["{", "}"],
    ["[", "]"],
    ["(", ")"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "%", close: "%" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
}

// {% name %}...{% endname %} with the content in other language
const embedded = (name: string, language: string): languages.IMonarchLanguageRule[] => [
  [
    new RegExp(`(\\{%-?)(\\s*)(${name})(\\s*)(-?%\\})`),
    ["delimiter", "", "keyword", "", { token: "delimiter", next: "@embedded", nextEmbedded: language }],
  ],
]

/** HTML with Liquid, and with JSON, CSS and JS in their tags. */
export const language: languages.IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".liquid",
  tags: standardTags,
  filters,
  constants: ["true", "false", "nil", "null", "empty", "blank"],
  operators: ["and", "or", "contains", "in", "with", "as"],
  tokenizer: {
    root: [
      ...embedded("schema", "json"),
      ...embedded("stylesheet", "css"),
      ...embedded("javascript", "javascript"),
      { include: "@liquid" },
      [/<!--/, "comment", "@htmlComment"],
      [/<!DOCTYPE[^>]*>/i, "metatag"],
      [/(<)(style)(?=[\s>])/, ["delimiter.html", { token: "tag", next: "@styleTag" }]],
      [/(<)(script)(?=[\s>])/, ["delimiter.html", { token: "tag", next: "@scriptTag" }]],
      [/(<\/?)([\w:-]+)/, ["delimiter.html", { token: "tag", next: "@tag" }]],
      [/[^<{]+/, ""],
      [/[<{]/, ""],
    ],
    embedded: [[/\{%-?\s*end(?:schema|stylesheet|javascript)\s*-?%\}/, { token: "@rematch", next: "@pop", nextEmbedded: "@pop" }]],
    styleTag: [[/>/, { token: "delimiter.html", switchTo: "@style", nextEmbedded: "css" }], { include: "@attributes" }],
    style: [[/<\/style/, { token: "@rematch", next: "@pop", nextEmbedded: "@pop" }]],
    scriptTag: [[/>/, { token: "delimiter.html", switchTo: "@script", nextEmbedded: "javascript" }], { include: "@attributes" }],
    script: [[/<\/script/, { token: "@rematch", next: "@pop", nextEmbedded: "@pop" }]],
    tag: [[/\/?>/, "delimiter.html", "@pop"], { include: "@attributes" }],
    attributes: [
      { include: "@liquid" },
      [/"/, "attribute.value", "@doubleQuoted"],
      [/'/, "attribute.value", "@singleQuoted"],
      [/[\w:@.-]+/, "attribute.name"],
      [/=/, "delimiter"],
      [/\s+/, ""],
    ],
    doubleQuoted: [{ include: "@liquid" }, [/[^"{]+/, "attribute.value"], [/"/, "attribute.value", "@pop"], [/\{/, "attribute.value"]],
    singleQuoted: [{ include: "@liquid" }, [/[^'{]+/, "attribute.value"], [/'/, "attribute.value", "@pop"], [/\{/, "attribute.value"]],
    htmlComment: [[/-->/, "comment", "@pop"], [/[^-]+/, "comment"], [/-/, "comment"]],
    liquid: [
      [/\{%-?\s*comment\s*-?%\}/, "comment", "@comment"],
      [/\{%-?\s*raw\s*-?%\}/, "keyword", "@raw"],
      [/\{\{-?/, "delimiter", "@output"],
      [/\{%-?/, "delimiter", "@liquidTag"],
    ],
    comment: [[/\{%-?\s*endcomment\s*-?%\}/, "comment", "@pop"], [/[^{]+/, "comment"], [/\{/, "comment"]],
    raw: [[/\{%-?\s*endraw\s*-?%\}/, "keyword", "@pop"], [/[^{]+/, ""], [/\{/, ""]],
    output: [[/-?\}\}/, "delimiter", "@pop"], { include: "@expression" }],
    liquidTag: [[/-?%\}/, "delimiter", "@pop"], { include: "@expression" }],
    expression: [
      [/"[^"]*"|'[^']*'/, "string"],
      [/-?\d+(\.\d+)?/, "number"],
      [/(\|)(\s*)(\w+)/, ["delimiter", "", { cases: { "@filters": "type", "@default": "invalid" } }]],
      [/(\.)([\w-]+)/, ["delimiter", "variable"]],
      [/[a-zA-Z_][\w-]*/, { cases: { "@tags": "keyword", "@operators": "keyword", "@constants": "keyword", "@default": "variable" } }],
      [/[=!<>]=?/, "operator"],
      [/\s+/, ""],
      [/./, "delimiter"],
    ],
  },
}
