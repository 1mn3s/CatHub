import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export type SearchMatch = { from: number; to: number }

export type SearchHighlightMeta = {
  matches: SearchMatch[]
  activeIndex: number
}

export const searchHighlightKey = new PluginKey<{ decorations: DecorationSet }>('editorSearchHighlight')

export const SearchHighlight = Extension.create({
  name: 'searchHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: searchHighlightKey,
        state: {
          init() {
            return { decorations: DecorationSet.empty }
          },
          apply(tr, pluginState) {
            const meta = tr.getMeta(searchHighlightKey) as SearchHighlightMeta | undefined
            if (meta) {
              if (!meta.matches.length) {
                return { decorations: DecorationSet.empty }
              }
              const maxPos = tr.doc.content.size
              const decos: Decoration[] = []
              for (let i = 0; i < meta.matches.length; i++) {
                const m = meta.matches[i]
                if (m.from < 0 || m.to > maxPos || m.from >= m.to) continue
                decos.push(
                  Decoration.inline(m.from, m.to, {
                    class: i === meta.activeIndex ? 'editor-search-match is-active' : 'editor-search-match'
                  })
                )
              }
              return { decorations: DecorationSet.create(tr.doc, decos) }
            }
            if (tr.docChanged) {
              return { decorations: pluginState.decorations.map(tr.mapping, tr.doc) }
            }
            return pluginState
          }
        },
        props: {
          decorations(state) {
            return searchHighlightKey.getState(state)?.decorations ?? DecorationSet.empty
          }
        }
      })
    ]
  }
})
