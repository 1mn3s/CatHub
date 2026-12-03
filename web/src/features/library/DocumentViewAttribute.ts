import { Extension } from '@tiptap/core'

// Preserve the selected view through Tiptap serialization, history and saves.
export const DocumentViewAttribute = Extension.create({
  name: 'documentView',
  addGlobalAttributes() {
    return [{ types: ['doc'], attributes: { documentView: { default: 'note', rendered: false } } }]
  }
})
