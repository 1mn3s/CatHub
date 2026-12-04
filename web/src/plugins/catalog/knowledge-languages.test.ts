import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ZIM_MAGIC, parseZimHeader, parseWikiSearchResponse } from './catpedia/service.js'
import { parseLocalDictionaryText } from './catdictionary/service.js'
import { OPENSTAX_CATALOG, parseGutendexResponse } from './catbooks/service.js'
import { formatCitation, parseArxivAtomXml, reconstructOpenAlexAbstract } from './catresearch/service.js'
import { stripAnsiCodes } from './catdev/service.js'
import { parseLibreTranslateResponse } from './cattranslate/service.js'
import { kanjiToKanjiVgCode } from './catlanguages/service.js'
import { formatTranscriptNote } from './catvoice/service.js'
import { applyGrammarReplacement, checkOfflineSpelling, parseHunspellDic } from './catgrammar/service.js'

test('CatPedia parses valid ZIM binary headers and Wikipedia search JSON', () => {
  const buf = new ArrayBuffer(80)
  const dv = new DataView(buf)
  dv.setUint32(0, ZIM_MAGIC, true)
  dv.setUint16(4, 6, true)
  dv.setUint16(6, 1, true)
  dv.setUint32(24, 1500, true)
  dv.setUint32(28, 42, true)
  const header = parseZimHeader(buf)
  assert.equal(header.majorVersion, 6)
  assert.equal(header.articleCount, 1500)
  assert.equal(header.clusterCount, 42)
  assert.throws(() => parseZimHeader(new ArrayBuffer(10)), /pequeno/)

  const hits = parseWikiSearchResponse(JSON.stringify({ query: { search: [{ title: 'Gato', snippet: '<b>Felino</b>', pageid: 1 }] } }))
  assert.equal(hits[0].snippet, 'Felino')
})

test('CatDictionary parses JSON and Kaikki JSONL dictionaries offline', () => {
  const jsonDict = parseLocalDictionaryText('{"gato":"Felino doméstico"}')
  assert.equal(jsonDict.gato.meanings[0].definitions[0].definition, 'Felino doméstico')

  const jsonlDict = parseLocalDictionaryText('{"word":"estudo","pos":"noun","lang_code":"pt","senses":[{"glosses":["Ato de estudar"]}]}')
  assert.equal(jsonlDict.estudo.meanings[0].definitions[0].definition, 'Ato de estudar')
})

test('CatBooks & CatResearch parse feeds and generate ABNT/APA/BibTeX citations', () => {
  assert.ok(OPENSTAX_CATALOG.length >= 5)
  const books = parseGutendexResponse(JSON.stringify({ results: [{ id: 1, title: 'Dom Casmurro', authors: [{ name: 'Machado de Assis' }] }] }))
  assert.equal(books[0].title, 'Dom Casmurro')

  assert.equal(reconstructOpenAlexAbstract({ Hello: [0], world: [1] }), 'Hello world')
  const arxiv = parseArxivAtomXml('<feed><entry><id>http://arxiv.org/abs/1</id><title>Test Paper</title><summary>Abstract</summary><published>2025-01-01</published><author><name>Ada Lovelace</name></author></entry></feed>')
  assert.equal(arxiv.length, 1)
  assert.match(formatCitation(arxiv[0], 'abnt'), /LOVELACE, Ada/)
  assert.match(formatCitation(arxiv[0], 'bibtex'), /@article\{lovelace2025/)
})

test('CatDev, CatTranslate, CatLanguages, CatVoice, and CatGrammar core logic', () => {
  assert.equal(stripAnsiCodes('\u001b[32mhello\u001b[0m'), 'hello')
  assert.equal(parseLibreTranslateResponse('{"translatedText":"olá"}'), 'olá')
  assert.equal(kanjiToKanjiVgCode('学'), '05b66')
  assert.match(formatTranscriptNote('Teste de voz', 'pt-BR'), /Teste de voz/)

  const dic = parseHunspellDic('3\ncasa/S\ngato\nlivro\n')
  assert.ok(dic.has('casa'))
  const issues = checkOfflineSpelling('casa gatu livro', dic)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].word, 'gatu')
  assert.ok(issues[0].replacements.includes('gato'))
  assert.equal(applyGrammarReplacement('casa gatu livro', issues[0], 'gato'), 'casa gato livro')
})
