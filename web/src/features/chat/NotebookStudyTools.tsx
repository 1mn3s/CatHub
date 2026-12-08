import { useState } from 'react'
import { HelpCircle, Layers, Plus, Sparkles, Table2, Trash2 } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { useAI } from '../ai/AIContext'
import { MarkdownMessage } from '../ai/MarkdownMessage'
import { parseFlashcardsMarkdown } from '../flashcards/markdownFormat'
import type { ParsedFlashcard } from '../flashcards/markdownFormat'

const quickPrompts = [
  { label: 'Principais conceitos', prompt: 'Liste os principais conceitos, definições e ideias centrais das fontes selecionadas, com referências.' },
  { label: 'Pontos de atenção', prompt: 'Quais são as limitações, ressalvas, exceções ou lacunas apontadas nas fontes selecionadas?' },
  { label: 'Guia de estudo', prompt: 'Organize um guia de estudo estruturado com os tópicos mais importantes das fontes selecionadas.' }
]

export function NotebookAnalysisControls() {
  const ai = useAI()
  if (!ai.notebookId) return null
  return <div className="notebook-analysis-controls">
    <label>Tipo de análise<select aria-label="Tipo de análise" value={ai.notebookAnalysis} disabled={ai.busy} onChange={e => ai.setNotebookAnalysis(e.target.value as typeof ai.notebookAnalysis)}>
      <option value="question">Pergunta pontual</option><option value="summary">Resumo completo</option><option value="compare">Comparar fontes</option>
    </select></label>
    <label>Formato do resultado<select aria-label="Formato do resultado" value={ai.notebookMaterial} disabled={ai.busy} onChange={e => ai.setNotebookMaterial(e.target.value as typeof ai.notebookMaterial)}>
      <option value="answer">Resposta</option><option value="note">Nota de estudo</option><option value="table">Quadro comparativo</option><option value="questions">Perguntas e gabarito</option><option value="flashcards">Flashcards</option>
    </select></label>
    {ai.notebookAnalysis !== 'question' ? (
      <button className="btn primary" disabled={ai.busy} onClick={() => {
        void ai.generate(ai.prompt.trim() || (ai.notebookAnalysis === 'compare' ? 'Compare as fontes selecionadas: concordâncias, diferenças e lacunas.' : 'Resuma o conteúdo completo de todas as fontes selecionadas.'), 'português')
      }}><Sparkles size={14} /> Iniciar {ai.notebookAnalysis === 'compare' ? 'comparação' : 'resumo completo'}</button>
    ) : (
      <div className="notebook-quick-chips" aria-label="Sugestões rápidas">
        {quickPrompts.map(item => (
          <button key={item.label} type="button" className="notebook-chip" disabled={ai.busy} onClick={() => ai.setPrompt(item.prompt)}>{item.label}</button>
        ))}
      </div>
    )}
    <small>{ai.notebookAnalysis === 'question' ? 'Busca os trechos pertinentes à pergunta.' : `${ai.notebookAnalysis === 'compare' ? 'Compare de 2 a 12 fontes. ' : ''}Percorre todos os trechos selecionados e consolida por partes. Pode levar vários minutos; você pode interromper.`}</small>
  </div>
}

export function NotebookStudyActions({ content, topic, messageIndex }: { content: string; topic: string; messageIndex: number }) {
  const ai = useAI()
  const [cards, setCards] = useState<ParsedFlashcard[] | null>(null)
  const [deck, setDeck] = useState('Caderno de análise')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const hasCards = /^\s*(?:Q|P|Pergunta)\s*:/im.test(content)
  function review() {
    // Coverage notices and comparison appendices are not flashcards.
    const body = content.split(/\n(?:---\s*\n|## Síntese de cada fonte consultada)/)[0]
    const parsed = parseFlashcardsMarkdown(body, { defaultDeck: deck })
    setError(parsed.warnings.join(' '))
    setCards(parsed.cards)
  }
  return <>
    <div className="notebook-study-actions">
      {ai.notebookId && (['table', 'questions', 'flashcards'] as const).map(kind => <button key={kind} type="button" className="btn sm" disabled={ai.busy || saving} onClick={() => {
        ai.setNotebookMaterial(kind)
        ai.setNotebookAnalysis('question')
        void ai.generate(`Com base nesta resposta, produza ${kind === 'table' ? 'um quadro comparativo' : kind === 'questions' ? 'perguntas com gabarito' : 'flashcards'} sobre: ${topic.slice(0, 1500)}`, 'português', messageIndex)
      }}>{kind === 'table' ? <><Table2 size={13} /> Criar quadro</> : kind === 'questions' ? <><HelpCircle size={13} /> Criar perguntas</> : <><Layers size={13} /> Criar flashcards</>}</button>)}
      {hasCards && <button type="button" className="btn sm primary" disabled={ai.busy || saving} onClick={review}><Layers size={13} /> Revisar e salvar flashcards</button>}
      {saved && <span className="notebook-saved-msg" role="status">{saved}</span>}
    </div>
    {cards && <Dialog labelledBy="notebook-flashcards-title" className="notebook-dialog" busy={saving} onClose={() => setCards(null)}>
      <div className="notebook-dialog-head">
        <h2 id="notebook-flashcards-title">Revisar flashcards</h2>
        <span className="notebook-badge is-ready">{cards.length} {cards.length === 1 ? 'cartão' : 'cartões'}</span>
      </div>
      <p className="empty-mini">Confira as perguntas, respostas e referências. Edite, adicione ou remova cartões antes de salvar.</p>
      <label>Baralho<input value={deck} maxLength={80} disabled={saving} onChange={e => setDeck(e.target.value)} /></label>
      {cards.map((card, i) => <fieldset className="notebook-card-review" key={i} disabled={saving}>
        <legend>Cartão {i + 1}</legend>
        <label>Pergunta<textarea aria-label={`Pergunta do cartão ${i + 1}`} rows={2} maxLength={8000} value={card.front} onChange={e => setCards(current => current!.map((item, j) => j === i ? { ...item, front: e.target.value } : item))} /></label>
        <label>Resposta<textarea aria-label={`Resposta do cartão ${i + 1}`} rows={3} maxLength={8000} value={card.back} onChange={e => setCards(current => current!.map((item, j) => j === i ? { ...item, back: e.target.value } : item))} /></label>
        <details><summary>Conferir resposta e referências</summary><MarkdownMessage content={card.back} /></details>
        <button type="button" className="btn sm" onClick={() => setCards(current => current!.filter((_item, j) => j !== i))}><Trash2 size={13} /> Remover cartão {i + 1}</button>
      </fieldset>)}
      {!cards.length && <p className="empty-mini">Nenhum cartão válido. Gere flashcards no formato de pergunta e resposta ou adicione manualmente abaixo.</p>}
      <button type="button" className="btn sm" disabled={saving} onClick={() => setCards(current => [...(current || []), { deck: deck.trim() || 'Caderno de análise', cardType: 'basic', front: '', back: '' }])}><Plus size={13} /> Adicionar cartão</button>
      {error && <p className="notebook-error" role="alert">{error}</p>}
      <div className="notebook-actions"><button type="button" className="btn" disabled={saving} onClick={() => setCards(null)}>Cancelar</button>
        <button type="button" className="btn primary" disabled={saving || !deck.trim() || !cards.length || cards.some(card => !card.front.trim() || !card.back.trim())} onClick={async () => {
          setSaving(true); setError('')
          try {
            const result = await api<{ created: number; skipped: number }>('/flashcards/batch', { method: 'POST', body: JSON.stringify({ skipDuplicates: true, cards: cards.map(card => ({ ...card, deck: deck.trim() })) }) })
            setSaved(`${result.created} flashcards salvos; ${result.skipped} duplicados ignorados.`); setCards(null)
          } catch (err) { setError(err instanceof Error ? err.message : 'Falha ao salvar flashcards') }
          finally { setSaving(false) }
        }}>{saving ? 'Salvando…' : 'Salvar flashcards'}</button></div>
    </Dialog>}
  </>
}
