import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  addPersonalDictionaryWord,
  isSpellcheckEnabled,
  normalizeSpellingWord,
  readPersonalDictionary,
  SPELLING_DICTIONARY_EVENT
} from './spelling'
import { collectSpellingBlocks, spellingText, type SpellingHit } from './spellingBlocks'
import { registerActiveWorker } from '../../diagnostics/clientLogger'
import type { Node } from '@tiptap/pm/model'
import './spelling.css'

export type SpellingMenu = {
  x: number
  y: number
  word: string
  suggestions: string[]
  replace: (word: string) => void
  addToDictionary: () => void
}

type WorkerResponse = { id: number; kind: string; words: string[]; hits: SpellingHit[][] }
type Request = { kind: 'check'; texts: string[] } | { kind: 'suggest'; word: string }
const key = new PluginKey<DecorationSet>('bilingualSpellcheck')
const pending = new Map<number, { request: Request; reply: (data: WorkerResponse) => void }>()
const users = new Set<() => void>()
let sharedWorker: Worker | null = null
let unregisterSharedWorker: (() => void) | null = null
let workerGeneration = 0
let workerFailed = false
let nextRequestId = 1
let busy = false
let idle: ReturnType<typeof setTimeout> | undefined

export function disposeSpellcheckWorker() {
  clearTimeout(idle)
  idle = undefined
  workerGeneration += 1
  if (unregisterSharedWorker) {
    const unregister = unregisterSharedWorker
    unregisterSharedWorker = null
    unregister()
  }
  if (sharedWorker) {
    const worker = sharedWorker
    sharedWorker = null
    worker.onmessage = worker.onerror = null
    worker.terminate() // Release the whole WASM heap, including both dictionaries.
  }
  busy = false
  pending.clear()
}

function releaseWorker(user: () => void, immediate = false) {
  users.delete(user)
  if (users.size || !sharedWorker) return
  clearTimeout(idle)
  if (immediate) disposeSpellcheckWorker()
  else idle = setTimeout(disposeSpellcheckWorker, 8000)
}

// One message in flight globally. A view drops its obsolete jobs before scheduling another.
function pump() {
  if (busy || !sharedWorker) return
  const job = pending.entries().next().value
  if (!job) return
  busy = true
  sharedWorker.postMessage({ id: job[0], ...job[1].request })
}

function submit(request: Request, reply: (data: WorkerResponse) => void) {
  const id = nextRequestId++
  pending.set(id, { request, reply })
  pump()
  return id
}

function acquireWorker(user: () => void) {
  clearTimeout(idle)
  if (workerFailed) return false
  users.add(user)
  if (sharedWorker) return true
  const fail = () => {
    workerFailed = true
    disposeSpellcheckWorker()
    for (const fallback of users) fallback()
    users.clear()
  }
  try {
    const generation = ++workerGeneration
    const worker = new Worker(new URL('./spelling.worker.ts', import.meta.url), { type: 'module' })
    sharedWorker = worker
    unregisterSharedWorker = registerActiveWorker('spelling-hunspell-wasm', disposeSpellcheckWorker)
    worker.onerror = () => {
      if (generation !== workerGeneration) return
      fail()
    }
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (generation !== workerGeneration || sharedWorker !== worker) return
      if (data.kind === 'error') return fail()
      const job = pending.get(data.id)
      pending.delete(data.id)
      busy = false
      job?.reply(data)
      pump()
    }
    return true
  } catch {
    fail()
    return false
  }
}

function buildPersonalWordSet() {
  const set = new Set<string>()
  for (const word of readPersonalDictionary()) {
    const normalized = normalizeSpellingWord(word)
    set.add(normalized)
    set.add(normalized.toLocaleLowerCase())
  }
  return set
}

export const BilingualSpellcheck = Extension.create<{
  onMenu: (menu: SpellingMenu | null) => void
}>({
  name: 'bilingualSpellcheck',
  addOptions: () => ({ onMenu: () => {} }),
  addProseMirrorPlugins() {
    const onMenu = this.options.onMenu
    return [new Plugin({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, value) => tr.getMeta(key) ?? value.map(tr.mapping, tr.doc)
      },
      props: { decorations: state => key.getState(state) },
      view(view) {
        let timer: ReturnType<typeof setTimeout>
        let checkId = 0
        let menuId = 0
        const checked = new WeakMap<Node, SpellingHit[]>()
        let lastEditable = view.editable
        let enabled = isSpellcheckEnabled()
        let personalWords = buildPersonalWordSet()
        let menu: { word: string; from: number; to: number; x: number; y: number; doc: Node } | null = null
        let destroyed = false

        const clearPending = () => {
          if (checkId) {
            pending.delete(checkId)
            checkId = 0
          }
          if (menuId) {
            pending.delete(menuId)
            menuId = 0
          }
        }

        const clearDecorations = () => {
          clearTimeout(timer)
          clearPending()
          menu = null
          onMenu(null)
          if (!destroyed && key.getState(view.state) !== DecorationSet.empty) {
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty))
          }
        }

        const fallback = () => {
          if (destroyed) return
          clearDecorations()
          view.dom.setAttribute('spellcheck', enabled ? 'true' : 'false')
        }

        const isPersonal = (word: string) => {
          const normalized = normalizeSpellingWord(word)
          return personalWords.has(normalized) || personalWords.has(normalized.toLocaleLowerCase())
        }

        const viewport = () => {
          if (view.state.doc.childCount === 1 && view.state.doc.firstChild?.isTextblock) return null
          const rect = view.dom.getBoundingClientRect()
          const pane = view.dom.closest('.note-main, .split-pane-body')?.getBoundingClientRect()
          const top = Math.max(0, rect.top, pane?.top ?? 0)
          const bottom = Math.min(innerHeight, rect.bottom, pane?.bottom ?? innerHeight)
          if (bottom <= top) return null
          const left = (rect.left + rect.right) / 2
          // Only the block matters. posAtCoords can probe every character in a long line.
          const blockAt = (y: number) => {
            const element = view.dom.ownerDocument.elementFromPoint(left, y)
            if (!element || element === view.dom || !view.dom.contains(element)) return null
            return view.posAtDOM(element, 0)
          }
          const from = blockAt(top + 1)
          const to = blockAt(bottom - 1)
          return from == null || to == null ? null : { from, to }
        }

        const scan = () => {
          if (destroyed || !enabled || !view.editable) return
          const { doc, selection } = view.state
          let marks: Decoration[] = []
          const decorate = (pos: number, hits: SpellingHit[]) => {
            for (const { word, offset } of hits) {
              if (isPersonal(word)) continue
              const from = pos + 1 + offset
              marks.push(Decoration.inline(from, from + word.length, { class: 'editor-spelling-error' }))
            }
          }
          const blocks = collectSpellingBlocks(doc, checked, selection.head, viewport(), decorate)
          let cursor = 0
          let first = true
          const paint = () => {
            const previous = key.getState(view.state) ?? DecorationSet.empty
            const next = first ? DecorationSet.create(doc, marks) : previous.add(doc, marks)
            marks = []
            first = false
            if (previous !== next) view.dispatch(view.state.tr.setMeta(key, next))
          }
          const batch = () => {
            if (destroyed || doc !== view.state.doc || !enabled || !view.editable) return
            const start = cursor
            const texts: string[] = []
            let size = 0
            while (cursor < blocks.length && size < 32000 && texts.length < 128) {
              const text = spellingText(blocks[cursor++].node)
              texts.push(text)
              size += text.length
            }
            if (!texts.length) return paint()
            checkId = submit({ kind: 'check', texts }, data => {
              if (destroyed || data.id !== checkId || doc !== view.state.doc || !enabled || !view.editable) return
              checkId = 0
              data.hits.forEach((hits, index) => {
                const { node, pos } = blocks[start + index]
                checked.set(node, hits)
                decorate(pos, hits)
              })
              paint()
              if (cursor < blocks.length) timer = setTimeout(batch, 0)
            })
          }
          batch()
        }

        const schedule = () => {
          clearTimeout(timer)
          clearPending()
          if (menu) {
            menu = null
            onMenu(null)
          }
          if (!enabled || !view.editable) {
            releaseWorker(fallback, !enabled)
            clearDecorations()
            return
          }
          if (!acquireWorker(fallback)) return fallback()
          timer = setTimeout(scan, 400)
        }

        const contextmenu = (event: MouseEvent) => {
          if (event.defaultPrevented || !enabled || !view.editable) return
          const element = (event.target as HTMLElement).closest('.editor-spelling-error')
          if (!element) return
          if (!sharedWorker) return
          const position = view.posAtDOM(element, 0)
          const decoration = key.getState(view.state)?.find(position, position + 1)[0]
          if (!decoration) return
          const { from, to } = decoration
          const word = view.state.doc.textBetween(from, to)
          event.preventDefault()
          if (menuId) pending.delete(menuId)
          menu = { word, from, to, x: event.clientX, y: event.clientY, doc: view.state.doc }
          onMenu(null)
          menuId = submit({ kind: 'suggest', word }, data => {
            if (destroyed || data.id !== menuId || !menu || menu.doc !== view.state.doc) return
            const target = menu
            onMenu({
              x: target.x,
              y: target.y,
              word: target.word,
              suggestions: data.words,
              replace(replacement) {
                if (destroyed) return
                if (view.editable && view.state.doc === target.doc) {
                  view.dispatch(view.state.tr.insertText(replacement, target.from, target.to))
                  view.focus()
                }
                onMenu(null)
              },
              addToDictionary() {
                if (destroyed) return
                addPersonalDictionaryWord(target.word)
                onMenu(null)
              }
            })
          })
        }

        const onPrefsChanged = (event: Event) => {
          const detail = (event as CustomEvent<{ spellcheck?: boolean }>).detail
          const nextEnabled = detail?.spellcheck !== undefined ? detail.spellcheck !== false : isSpellcheckEnabled()
          if (nextEnabled === enabled) return
          enabled = nextEnabled
          view.dom.setAttribute('spellcheck', workerFailed && enabled ? 'true' : 'false')
          schedule()
        }

        const onDictionaryChanged = () => {
          personalWords = buildPersonalWordSet()
          schedule()
        }

        view.dom.setAttribute('spellcheck', workerFailed && enabled ? 'true' : 'false')
        view.dom.addEventListener('contextmenu', contextmenu)
        window.addEventListener('cathub:editor-prefs-changed', onPrefsChanged)
        window.addEventListener(SPELLING_DICTIONARY_EVENT, onDictionaryChanged)
        schedule()
        return {
          update(_view, previous) {
            const editableChanged = view.editable !== lastEditable
            lastEditable = view.editable
            if (editableChanged) {
              schedule()
              return
            }
            if (previous.doc !== view.state.doc) schedule()
          },
          destroy() {
            destroyed = true
            clearTimeout(timer)
            clearPending()
            releaseWorker(fallback)
            view.dom.removeEventListener('contextmenu', contextmenu)
            window.removeEventListener('cathub:editor-prefs-changed', onPrefsChanged)
            window.removeEventListener(SPELLING_DICTIONARY_EVENT, onDictionaryChanged)
          }
        }
      }
    })]
  }
})
