import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { spellingWords } from './spelling'
import './spelling.css'

export type SpellingMenu = {
  x: number; y: number; suggestions: string[]; replace: (word: string) => void
}
const key = new PluginKey<DecorationSet>('bilingualSpellcheck')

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
        const worker = new Worker(new URL('./spelling.worker.ts', import.meta.url), { type: 'module' })
        let id = 0
        let timer: ReturnType<typeof setTimeout>
        let checkId = 0
        let menuId = 0
        let snapshot = view.state.doc
        let occurrences: { word: string; from: number; to: number }[] = []
        let menu: { from: number; to: number; x: number; y: number; doc: typeof snapshot } | null = null
        const fallback = () => {
          view.dom.setAttribute('spellcheck', 'true')
          view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty))
          onMenu(null)
        }
        const schedule = () => {
          clearTimeout(timer)
          checkId = ++id
          menu = null
          onMenu(null)
          timer = setTimeout(() => {
            snapshot = view.state.doc
            occurrences = []
            if (!view.editable) return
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
                  occurrences.push({ word, from: pos + 1 + offset, to: pos + 1 + offset + word.length })
                }
                return false
              }
            })
            worker.postMessage({ id: checkId, kind: 'check', words: [...new Set(occurrences.map(hit => hit.word))] })
          }, 400)
        }
        worker.onmessage = ({ data }: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
          if (data.kind === 'error') {
            fallback()
          } else if (data.kind === 'check' && data.id === checkId && snapshot === view.state.doc) {
            const wrong = new Set(data.words)
            const decorations = occurrences.filter(hit => wrong.has(hit.word)).map(hit =>
              Decoration.inline(hit.from, hit.to, { class: 'editor-spelling-error' }))
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(snapshot, decorations)))
          } else if (data.kind === 'suggest' && data.id === menuId && menu && menu.doc === view.state.doc) {
            const target = menu
            onMenu({ x: target.x, y: target.y, suggestions: data.words, replace(word) {
              if (view.editable && view.state.doc === target.doc) {
                view.dispatch(view.state.tr.insertText(word, target.from, target.to))
                view.focus()
              }
              onMenu(null)
            } })
          }
        }
        // Retain native checking if dictionaries cannot be loaded.
        worker.onerror = fallback
        const contextmenu = (event: MouseEvent) => {
          if (event.defaultPrevented || !view.editable) return
          const element = (event.target as HTMLElement).closest('.editor-spelling-error')
          if (!element) return
          const position = view.posAtDOM(element, 0)
          const decoration = key.getState(view.state)?.find(position, position + 1)[0]
          if (!decoration) return
          const { from, to } = decoration
          event.preventDefault()
          menu = { from, to, x: event.clientX, y: event.clientY, doc: view.state.doc }
          menuId = ++id
          onMenu(null)
          worker.postMessage({ id: menuId, kind: 'suggest', words: [view.state.doc.textBetween(from, to)] })
        }
        view.dom.setAttribute('spellcheck', 'false')
        view.dom.addEventListener('contextmenu', contextmenu)
        schedule()
        return {
          update(_view, previous) {
            if (previous.doc !== view.state.doc) schedule()
          },
          destroy() {
            clearTimeout(timer)
            worker.terminate()
            view.dom.removeEventListener('contextmenu', contextmenu)
          }
        }
      }
    })]
  }
})
