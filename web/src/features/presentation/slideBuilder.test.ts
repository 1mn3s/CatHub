import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPresentationDeck, buildSlidesForNote, type SourceNote } from './slideBuilder.ts'

test('buildSlidesForNote splits by horizontalRule (---) and extracts speaker notes', () => {
  const note: SourceNote = {
    id: 'n1',
    title: 'Biologia Celular',
    tags: ['biologia', 'aula1'],
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Introdução' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Células procariontes e eucariontes.' }] },
        {
          type: 'blockquote',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Fala: enfatizar organelas.' }] }
          ]
        },
        { type: 'horizontalRule' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Mitose' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Prófase, metáfase, anáfase, telófase.' }] }
      ]
    }
  }
  const slides = buildSlidesForNote(note)
  assert.equal(slides.length, 3) // cover + 2 content slides
  assert.equal(slides[0].isCover, true)
  assert.ok(slides[0].html.includes('Biologia Celular'))
  assert.ok(slides[0].html.includes('#biologia'))
  assert.equal(slides[1].speakerNotes, 'enfatizar organelas.')
  assert.equal(slides[1].html.includes('enfatizar organelas'), false)
  assert.ok(slides[2].html.includes('Mitose'))
})

test('buildSlidesForNote falls back to splitting by H1/H2 when no horizontalRule exists', () => {
  const note: SourceNote = {
    id: 'n2',
    title: 'História',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Revolução Industrial' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Século XVIII.' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Consequências' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Urbanização acelerada.' }] }
      ]
    }
  }
  const slides = buildSlidesForNote(note)
  assert.equal(slides.length, 2) // starts with H1, no extra cover needed
  assert.ok(slides[0].html.includes('Revolução Industrial'))
  assert.ok(slides[1].html.includes('Consequências'))
})

test('buildPresentationDeck builds 2D Trilium-style columns for parent + child notes', () => {
  const root: SourceNote = {
    id: 'root',
    title: 'Curso de Física',
    content: { type: 'doc', content: [] }
  }
  const child1: SourceNote = {
    id: 'c1',
    title: 'Cinemática',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'MRU' }] },
        { type: 'horizontalRule' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'MRUV' }] }
      ]
    }
  }
  const deck = buildPresentationDeck(root, [child1])
  assert.equal(deck.length, 2)
  assert.equal(deck[0].sourceId, 'root')
  assert.equal(deck[1].sourceId, 'c1')
  assert.equal(deck[1].slides.length, 3) // cover + MRU + MRUV as vertical sub-slides
})
