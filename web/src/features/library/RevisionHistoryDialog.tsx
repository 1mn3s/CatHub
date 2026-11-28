import { useCallback, useEffect, useState } from 'react'
import { History, Plus, RotateCcw, X } from 'lucide-react'
import { api } from '../../api'
import type { NoteDoc, Page } from '../../types'
import { Dialog } from '../../components/Dialog'
import { NoteDocView } from '../../components/NoteDocView'

type RevisionMeta = {
  id: string
  pageId: string
  title: string
  reason: string
  preview: string
  createdAt: string
}

type RevisionDetail = {
  id: string
  pageId: string
  title: string
  content: NoteDoc
  plainText: string
  reason: string
  createdAt: string
}

const reasonLabel: Record<string, string> = {
  auto: 'Automático',
  manual: 'Manual',
  'before-restore': 'Antes de restaurar'
}

const fmtDate = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function RevisionHistoryDialog({
  open,
  pageId,
  pageTitle,
  currentPlainText,
  onClose,
  onRestored,
  onMessage
}: {
  open: boolean
  pageId: string | null
  pageTitle: string
  currentPlainText: string
  onClose: () => void
  onRestored: (page: Page) => void
  onMessage: (text: string) => void
}) {
  const [revisions, setRevisions] = useState<RevisionMeta[]>([])
  const [selected, setSelected] = useState<RevisionDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showDiff, setShowDiff] = useState(false)

  const loadList = useCallback(async () => {
    if (!pageId) return
    setLoading(true)
    try {
      const res = await api<{ revisions: RevisionMeta[] }>(`/pages/${pageId}/revisions`)
      setRevisions(res.revisions || [])
      if (res.revisions?.length) {
        const first = await api<{ revision: RevisionDetail }>(
          `/pages/${pageId}/revisions/${res.revisions[0].id}`
        )
        setSelected(first.revision)
      } else {
        setSelected(null)
      }
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao carregar histórico')
    } finally {
      setLoading(false)
    }
  }, [pageId, onMessage])

  useEffect(() => {
    if (open && pageId) {
      setShowDiff(false)
      void loadList()
    }
  }, [open, pageId, loadList])

  if (!open || !pageId) return null

  const openRevision = async (revId: string) => {
    setBusy(true)
    try {
      const res = await api<{ revision: RevisionDetail }>(`/pages/${pageId}/revisions/${revId}`)
      setSelected(res.revision)
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao abrir versão')
    } finally {
      setBusy(false)
    }
  }

  const saveManualSnapshot = async () => {
    setBusy(true)
    try {
      await api(`/pages/${pageId}/revisions`, { method: 'POST' })
      await loadList()
      onMessage('Ponto de restauração salvo.')
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao criar versão')
    } finally {
      setBusy(false)
    }
  }

  const restoreSelected = async () => {
    if (!selected) return
    if (!confirm('Restaurar esta versão? O estado atual será guardado automaticamente no histórico.'))
      return
    setBusy(true)
    try {
      const res = await api<{ page: Page }>(
        `/pages/${pageId}/revisions/${selected.id}/restore`,
        { method: 'POST' }
      )
      onRestored(res.page)
      onMessage('Versão restaurada com sucesso.')
      onClose()
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao restaurar versão')
    } finally {
      setBusy(false)
    }
  }

  const diffLines = (() => {
    if (!selected || !showDiff) return [] as Array<{ kind: 'same' | 'add' | 'del'; text: string }>
    const oldWords = selected.plainText.split(/\s+/).filter(Boolean)
    const curWords = currentPlainText.split(/\s+/).filter(Boolean)
    const oldSet = new Set(oldWords)
    const curSet = new Set(curWords)
    const removed = oldWords.filter((w) => !curSet.has(w)).slice(0, 60)
    const added = curWords.filter((w) => !oldSet.has(w)).slice(0, 60)
    return [
      ...(removed.length
        ? [{ kind: 'del' as const, text: `Nesta versão antiga (ausente na atual): ${removed.join(' ')}` }]
        : []),
      ...(added.length
        ? [{ kind: 'add' as const, text: `Adicionado desde esta versão: ${added.join(' ')}` }]
        : []),
      ...(!removed.length && !added.length
        ? [{ kind: 'same' as const, text: 'Texto idêntico ao da nota atual.' }]
        : [])
    ]
  })()

  return (
    <Dialog
      className="revision-history-dialog"
      labelledBy="rev-history-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-heading">
        <span className="modal-icon">
          <History size={20} />
        </span>
        <div>
          <h2 id="rev-history-title">Histórico de versões · {pageTitle}</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar histórico"
          disabled={busy}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="rev-toolbar">
        <button
          type="button"
          className="btn secondary sm"
          disabled={busy}
          onClick={() => void saveManualSnapshot()}
        >
          <Plus size={14} /> Salvar ponto de restauração agora
        </button>
        {selected && (
          <>
            <button
              type="button"
              className="btn quiet sm"
              onClick={() => setShowDiff((v) => !v)}
            >
              {showDiff ? 'Ver documento completo' : 'Comparar com atual'}
            </button>
            <button
              type="button"
              className="btn primary sm"
              disabled={busy}
              onClick={() => void restoreSelected()}
            >
              <RotateCcw size={14} /> Restaurar esta versão
            </button>
          </>
        )}
      </div>
      <div className="rev-layout">
        <aside className="rev-sidebar" aria-label="Versões salvas">
          {loading ? (
            <p role="status">Carregando…</p>
          ) : !revisions.length ? (
            <p className="empty-mini">
              Nenhuma versão anterior ainda. Versões são salvas automaticamente durante edições ou clicando acima.
            </p>
          ) : (
            revisions.map((rev) => (
              <button
                key={rev.id}
                type="button"
                className={`rev-list-item ${selected?.id === rev.id ? 'is-active' : ''}`}
                onClick={() => void openRevision(rev.id)}
              >
                <strong>{fmtDate(rev.createdAt)}</strong>
                <span className="rev-reason">{reasonLabel[rev.reason] || rev.reason}</span>
                <small>{rev.title}</small>
              </button>
            ))
          )}
        </aside>
        <section className="rev-preview">
          {selected ? (
            showDiff ? (
              <div className="rev-diff">
                {diffLines.map((line, i) => (
                  <p key={i} className={`rev-diff-line is-${line.kind}`}>
                    {line.text}
                  </p>
                ))}
              </div>
            ) : (
              <>
                <h3>{selected.title}</h3>
                <NoteDocView doc={selected.content} />
              </>
            )
          ) : (
            <p className="empty-mini">Selecione uma versão à esquerda para visualizar.</p>
          )}
        </section>
      </div>
    </Dialog>
  )
}
