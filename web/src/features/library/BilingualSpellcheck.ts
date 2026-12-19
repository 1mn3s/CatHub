import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  addPersonalDictionaryWord,
  isSpellcheckEnabled,
  normalizeSpellingWord,
  readPersonalDictionary,
  SPELLING_DICTIONARY_EVENT,
  spellingWords
} from './spelling'
import './spelling.css'

export type SpellingMenu = {
  x: number
  y: number
  word: string
  suggestions: string[]
  replace: (word: string) => void
  addToDictionary: () => void
}

type WorkerResponse = { id: number; kind: string; words: string[] }
type PendingHandler = (data: WorkerResponse) => void

const key = new PluginKey<DecorationSet>('bilingualSpellcheck')

// Share a single Hunspell WASM worker across split-view editors and note switches.
let sharedWorker: Worker | null = null
let workerFailed = false
let nextRequestId = 1
const pendingRequests = new Map<number, PendingHandler>()
const errorListeners = new Set<() => void>()

export function disposeSpellcheckWorker() {
  if (sharedWorker) {
    sharedWorker.terminate()
    sharedWorker = null
  }
  pendingRequests.clear()
}

function getSharedWorker(): Worker | null {
  if (workerFailed || !isSpellcheckEnabled()) return null
  if (!sharedWorker) {
    try {
      sharedWorker = new Worker(new URL('./spelling.worker.ts', import.meta.url), { type: 'module' })
      sharedWorker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.kind === 'error') {
          workerFailed = true
          pendingRequests.clear()
          for (const listener of errorListeners) listener()
          return
        }
        const handler = pendingRequests.get(data.id)
        if (handler) {
          pendingRequests.delete(data.id)
          handler(data)
        }
      }
      sharedWorker.onerror = () => {
        workerFailed = true
        pendingRequests.clear()
        for (const listener of errorListeners) listener()
      }
    } catch {
      workerFailed = true
      return null
    }
  }
  return sharedWorker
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
        let snapshot = view.state.doc
        let lastEditable = view.editable
        let enabled = isSpellcheckEnabled()
        let personalWords = buildPersonalWordSet()
        let occurrences: { word: string; from: number; to: number }[] = []
        let menu: { word: string; from: number; to: number; x: number; y: number; doc: typeof snapshot } | null = null
        let destroyed = false

        const clearPending = () => {
          if (checkId) {
            pendingRequests.delete(checkId)
            checkId = 0
          }
          if (menuId) {
            pendingRequests.delete(menuId)
            menuId = 0
          }
        }

        const clearDecorations = () => {
          clearTimeout(timer)
          clearPending()
          menu = null
          onMenu(null)
          if (!destroyed && key.getState(view.state)?.find().length) {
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

        const schedule = () => {
          clearTimeout(timer)
          clearPending()
          menu = null
          onMenu(null)
          if (!enabled || !view.editable) {
            if (!destroyed && key.getState(view.state)?.find().length) {
              view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty))
            }
            return
          }
          const worker = getSharedWorker()
          if (!worker) {
            fallback()
            return
          }
          const requestId = nextRequestId++
          checkId = requestId
          timer = setTimeout(() => {
            if (destroyed || !enabled || !view.editable) return
            snapshot = view.state.doc
            occurrences = []
            const uniqueWords = new Set<string>()
            snapshot.descendants((node, pos) => {
              if (node.type.spec.code || node.type.name === 'inlineMath') return false
              if (node.isTextblock) {
                // Preserve document offsets and words spanning bold/italic text nodes.
                const text = Array<string>(node.content.size).fill(' ')
                node.descendants((child, offset) => {
                  if (child.type.spec.code || child.type.name === 'inlineMath') return false
                  if (child.isText && child.text && !child.marks.some(mark => mark.type.spec.code || mark.type.name === 'link')) {
                    for (let index = 0; index < child.text.length; index++) text[offset + index] = child.text[index]
                  }
                })
                for (const { word, offset } of spellingWords(text.join(''))) {
                  if (isPersonal(word)) continue
                  occurrences.push({ word, from: pos + 1 + offset, to: pos + 1 + offset + word.length })
                  uniqueWords.add(word)
                }
                return false
              }
            })
            if (!uniqueWords.size) {
              if (key.getState(view.state)?.find().length) {
                view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty))
              }
              return
            }
            pendingRequests.set(requestId, (data) => {
              if (destroyed || data.id !== checkId || snapshot !== view.state.doc || !enabled || !view.editable) return
              const wrong = new Set(data.words)
              const decorations = occurrences
                .filter(hit => wrong.has(hit.word) && !isPersonal(hit.word))
                .map(hit => Decoration.inline(hit.from, hit.to, { class: 'editor-spelling-error' }))
              view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(snapshot, decorations)))
            })
            worker.postMessage({ id: requestId, kind: 'check', words: [...uniqueWords] })
          }, 400)
        }

        const contextmenu = (event: MouseEvent) => {
          if (event.defaultPrevented || !enabled || !view.editable) return
          const element = (event.target as HTMLElement).closest('.editor-spelling-error')
          if (!element) return
          const worker = getSharedWorker()
          if (!worker) return
          const position = view.posAtDOM(element, 0)
          const decoration = key.getState(view.state)?.find(position, position + 1)[0]
          if (!decoration) return
          const { from, to } = decoration
          const word = view.state.doc.textBetween(from, to)
          event.preventDefault()
          if (menuId) pendingRequests.delete(menuId)
          const requestId = nextRequestId++
          menuId = requestId
          menu = { word, from, to, x: event.clientX, y: event.clientY, doc: view.state.doc }
          onMenu(null)
          pendingRequests.set(requestId, (data) => {
            if (destroyed || data.id !== menuId || !menu || menu.doc !== view.state.doc) return
            const target = menu
            onMenu({
              x: target.x,
              y: target.y,
              word: target.word,
              suggestions: data.words,
              replace(replacement) {
                if (view.editable && view.state.doc === target.doc) {
                  view.dispatch(view.state.tr.insertText(replacement, target.from, target.to))
                  view.focus()
                }
                onMenu(null)
              },
              addToDictionary() {
                addPersonalDictionaryWord(target.word)
                onMenu(null)
              }
            })
          })
          worker.postMessage({ id: requestId, kind: 'suggest', words: [word] })
        }

        const onPrefsChanged = (event: Event) => {
          const detail = (event as CustomEvent<{ spellcheck?: boolean }>).detail
          const nextEnabled = detail?.spellcheck !== undefined ? detail.spellcheck !== false : isSpellcheckEnabled()
          if (nextEnabled === enabled) return
          enabled = nextEnabled
          view.dom.setAttribute('spellcheck', workerFailed && enabled ? 'true' : 'false')
          if (!enabled) clearDecorations()
          else schedule()
        }

        const onDictionaryChanged = () => {
          personalWords = buildPersonalWordSet()
          schedule()
        }

        errorListeners.add(fallback)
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
              if (!view.editable) clearDecorations()
              else schedule()
              return
            }
            if (previous.doc !== view.state.doc) schedule()
          },
          destroy() {
            destroyed = true
            clearTimeout(timer)
            clearPending()
            errorListeners.delete(fallback)
            view.dom.removeEventListener('contextmenu', contextmenu)
            window.removeEventListener('cathub:editor-prefs-changed', onPrefsChanged)
            window.removeEventListener(SPELLING_DICTIONARY_EVENT, onDictionaryChanged)
          }
        }
      }
    })]
  }
})
