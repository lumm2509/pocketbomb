import { useCallback, useMemo, useRef, useState } from "react"

import type { WebsiteChanges, WebsiteInfo } from "@/lib/js-sdk"

const MAX_HISTORY = 100
const MERGE_DELAY = 800

type History = { past: WebsiteChanges[]; present: WebsiteChanges; future: WebsiteChanges[]; key: string; time: number }

const empty: History = { past: [], present: {}, future: [], key: "", time: 0 }

/** Unsaved changes of the website files with undo and redo. */
export const useDrafts = (info: WebsiteInfo) => {
  const [history, setHistory] = useState(empty)

  const saved = useMemo(() => Object.fromEntries(info.files.map((f) => [f.path, f.content])), [info])
  const hashes = useMemo(() => Object.fromEntries(info.files.map((f) => [f.path, f.hash])), [info])
  const changes = history.present
  // hashes of the files on which the changes are based, to detect the ones made by others in the meantime
  const bases = useRef<Record<string, string>>({})
  const latest = useRef(changes)
  latest.current = changes
  const isDirty = Object.keys(changes).length > 0

  const read = useCallback((path: string): string | undefined => (path in changes ? (changes[path] ?? undefined) : saved[path]), [changes, saved])

  /**
   * Changes one or more files as a single undo step. The consecutive
   * changes with the same key (e.g. while typing) are also a single step.
   */
  const writeAll = useCallback(
    (files: WebsiteChanges, key = "") => {
      for (const path of Object.keys(files)) {
        if (!(path in latest.current)) {
          bases.current[path] = hashes[path] ?? ""
        }
      }
      setHistory((h) => {
        const present = { ...h.present }
        for (const [path, content] of Object.entries(files)) {
          if (content === saved[path] || (content === null && !(path in saved))) {
            delete present[path]
          } else {
            present[path] = content
          }
        }
        const now = Date.now()
        const isMerged = !!key && h.key === key && now - h.time < MERGE_DELAY
        return { past: isMerged ? h.past : [...h.past, h.present].slice(-MAX_HISTORY), present, future: [], key, time: now }
      })
    },
    [saved, hashes]
  )
  const write = useCallback((path: string, content: string | null, key?: string) => writeAll({ [path]: content }, key), [writeAll])

  const undo = useCallback(
    () =>
      setHistory((h) =>
        h.past.length ? { ...empty, past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h
      ),
    []
  )
  const redo = useCallback(
    () => setHistory((h) => (h.future.length ? { ...empty, past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h)),
    []
  )
  const reset = useCallback(() => {
    bases.current = {}
    setHistory(empty)
  }, [])

  /** Removes the changes that were just saved and keeps the ones made in the meantime. */
  const settle = useCallback(
    (done: WebsiteChanges) => {
      bases.current = {}
      setHistory((h) => ({ ...empty, present: Object.fromEntries(Object.entries(h.present).filter(([path, content]) => !(path in done) || done[path] !== content)) }))
    },
    []
  )

  const expected = () => Object.fromEntries(Object.keys(changes).map((path) => [path, bases.current[path] ?? hashes[path] ?? ""]))

  return { changes, expected, isDirty, read, write, writeAll, undo, redo, reset, settle, canUndo: history.past.length > 0, canRedo: history.future.length > 0 }
}
