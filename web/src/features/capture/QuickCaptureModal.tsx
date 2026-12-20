import { fetchWithProfile } from '../../api'
import { useEffect, useState } from 'react'
import { Bookmark, Globe, ImagePlus, Inbox, Link2 } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'

export type QuickCaptureInitial = {
  mode?: 'inbox' | 'clip'
  url?: string
  title?: string
  excerpt?: string
}

export type QuickCaptureModalProps = {
  initial?: QuickCaptureInitial
  onSaved: (pageId: string, label: string) => void
  onClose: () => void
}

function readDraft(key: string) {
  try { return sessionStorage.getItem(key) || '' } catch { return '' }
}

async function ensureInboxFolder(): Promise<string> {
    const [{ pages }, lib] = await Promise.all([
      api<{ pages: Array<{ id: string; title: string; parentId: string | null }> }>('/pages'),
      api<Record<string, { kind?: string; icon?: string }>>('/workspace/library')
    ])
    const metaMap = lib
    const existing = pages.find(
      (p) =>
        !p.parentId &&
        p.title.trim().toLowerCase() === 'caixa de entrada' &&
        metaMap[p.id]?.kind === 'folder'
    )
    if (existing) return existing.id
    const created = await api<{ page: { id: string } }>('/pages', {
      method: 'POST',
      body: JSON.stringify({ title: 'Caixa de entrada', content: { type: 'doc', content: [] } })
    })
    await api('/workspace/library', {
      method: 'PATCH',
      body: JSON.stringify({ id: created.page.id, kind: 'folder', icon: 'folder' })
    })
    return created.page.id
}

export function QuickCaptureModal({ initial, onSaved, onClose }: QuickCaptureModalProps) {
  const [mode, setMode] = useState<'inbox' | 'clip'>(initial?.mode === 'clip' ? 'clip' : 'inbox')
  const [title, setTitle] = useState(
    () => initial?.title || readDraft('cathub.capture.title')
  )
  const [text, setText] = useState(
    () => initial?.excerpt || readDraft('cathub.capture.text')
  )
  const [url, setUrl] = useState(
    () => initial?.url || readDraft('cathub.capture.url')
  )
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [fetchingUrl, setFetchingUrl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false)

  useEffect(() => {
    try {
      sessionStorage.setItem('cathub.capture.title', title)
      sessionStorage.setItem('cathub.capture.text', text)
      sessionStorage.setItem('cathub.capture.url', url)
    } catch {
      /* ignore */
    }
  }, [title, text, url])

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null)
      return
    }
    const objUrl = URL.createObjectURL(imageFile)
    setImagePreviewUrl(objUrl)
    return () => URL.revokeObjectURL(objUrl)
  }, [imageFile])

  const clearDraft = () => {
    try {
      sessionStorage.removeItem('cathub.capture.title')
      sessionStorage.removeItem('cathub.capture.text')
      sessionStorage.removeItem('cathub.capture.url')
    } catch {
      /* ignore */
    }
  }

  const fetchClipPreview = async () => {
    const cleanUrl = url.trim()
    if (!cleanUrl) {
      setError('Informe a URL antes de buscar o conteúdo.')
      return
    }
    setFetchingUrl(true)
    setError('')
    try {
      const res = await api<{ url: string; title: string; excerpt: string }>('/pages/clip-preview', {
        method: 'POST',
        body: JSON.stringify({ url: cleanUrl })
      })
      if (res.url) setUrl(res.url)
      if (res.title && !title.trim()) setTitle(res.title)
      if (res.excerpt) setText(res.excerpt)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível buscar a página.')
    } finally {
      setFetchingUrl(false)
    }
  }

  useEffect(() => {
    if (initial?.mode) setMode(initial.mode)
    if (initial?.title) setTitle(initial.title)
    if (initial?.excerpt) setText(initial.excerpt)
    if (initial?.url) setUrl(initial.url)
  }, [initial])

  const bookmarkletHref =
    typeof window !== 'undefined'
      ? `javascript:(()=>{const u=encodeURIComponent(location.href),t=encodeURIComponent(document.title),s=encodeURIComponent(String(getSelection()||'').slice(0,2000));window.open('${window.location.origin}/#/capture?mode=clip&url='+u+'&title='+t+'&excerpt='+s,'_blank');})()`
      : ''

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    if (mode === 'clip' && !url.trim()) {
      setError('Informe o endereço (URL) da página da web.')
      return
    }
    if (mode === 'inbox' && !text.trim() && !title.trim() && !imageFile) {
      setError('Digite um texto ou anexe uma imagem para capturar.')
      return
    }
    setBusy(true)
    try {
      const contentNodes: Array<Record<string, unknown>> = []

      if (mode === 'inbox') {
        let uploadedUrl: string | null = null
        if (imageFile) {
          const form = new FormData()
          form.append('file', imageFile)
          const res = await fetchWithProfile('/api/uploads', { method: 'POST', body: form })
          if (!res.ok) throw new Error('Falha ao enviar a imagem capturada.')
          const data = (await res.json()) as { url: string }
          uploadedUrl = data.url
        }
        if (text.trim()) {
          for (const line of text.trim().split(/\r?\n/)) {
            if (line.trim()) {
              contentNodes.push({
                type: 'paragraph',
                content: [{ type: 'text', text: line }]
              })
            }
          }
        }
        if (uploadedUrl) {
          contentNodes.push({
            type: 'image',
            attrs: { src: uploadedUrl, alt: imageFile?.name || 'Imagem capturada' }
          })
        }
        const parentId = await ensureInboxFolder()
        const stamp = new Intl.DateTimeFormat('pt-BR', {
          dateStyle: 'short',
          timeStyle: 'short'
        }).format(new Date())
        const res = await api<{ page: { id: string } }>('/pages', {
          method: 'POST',
          body: JSON.stringify({
            parentId,
            title: title.trim() || `Captura rápida · ${stamp}`,
            content: { type: 'doc', content: contentNodes },
            tags: ['inbox']
          })
        })
        clearDraft()
        onSaved(res.page.id, 'Salvo na Caixa de entrada.')
        onClose()
      } else {
        const cleanUrl = url.trim()
        const capturedAt = new Intl.DateTimeFormat('pt-BR', {
          dateStyle: 'short',
          timeStyle: 'short'
        }).format(new Date())
        if (text.trim()) {
          contentNodes.push({
            type: 'blockquote',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: text.trim() }] }]
          })
        }
        contentNodes.push({
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Fonte: ' },
            {
              type: 'text',
              text: cleanUrl,
              marks: [{ type: 'link', attrs: { href: cleanUrl } }]
            },
            { type: 'text', text: ` · Capturado em ${capturedAt}` }
          ]
        })
        const res = await api<{ page: { id: string } }>('/pages', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim() || cleanUrl.replace(/^https?:\/\//i, '').slice(0, 80),
            content: { type: 'doc', content: contentNodes },
            tags: ['web-clip']
          })
        })
        clearDraft()
        onSaved(res.page.id, 'Página da web salva na biblioteca.')
        onClose()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar a captura.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog className="modal-card" labelledBy="quick-capture-title" busy={busy} onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h2 id="quick-capture-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          {mode === 'inbox' ? <Inbox size={18} /> : <Globe size={18} />}
          {mode === 'inbox' ? 'Captura rápida' : 'Capturador web'}
        </h2>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`btn sm ${mode === 'inbox' ? 'primary' : 'secondary'}`}
            onClick={() => setMode('inbox')}
          >
            <Inbox size={14} /> Caixa de entrada
          </button>
          <button
            type="button"
            className={`btn sm ${mode === 'clip' ? 'primary' : 'secondary'}`}
            onClick={() => setMode('clip')}
          >
            <Globe size={14} /> Página web
          </button>
        </div>
      </div>

      <p className="modal-lead">
        {mode === 'inbox'
          ? 'Guarde uma ideia, trecho ou imagem direto na Caixa de entrada (atalho Alt+Shift+N).'
          : 'Salve endereço, trecho selecionado e data de captura diretamente na sua biblioteca.'}
      </p>

      <form
        className="dialog-form"
        onSubmit={(e) => void submit(e)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !busy) {
            e.preventDefault()
            void submit(e as unknown as React.FormEvent)
          }
        }}
      >
        {mode === 'clip' && (
          <label>
            Endereço (URL)
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="url"
                required
                style={{ flex: 1 }}
                placeholder="https://exemplo.com/artigo"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={busy || fetchingUrl}
              />
              <button
                type="button"
                className="btn secondary sm"
                disabled={busy || fetchingUrl || !url.trim()}
                onClick={() => void fetchClipPreview()}
              >
                {fetchingUrl ? 'Buscando…' : 'Extrair da URL'}
              </button>
            </div>
          </label>
        )}
        <label>
          Título (opcional)
          <input
            type="text"
            maxLength={140}
            placeholder={
              mode === 'inbox' ? 'Ex.: Lembrete de Química Orgânica' : 'Título do artigo ou página'
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          {mode === 'inbox' ? 'Texto ou anotação' : 'Trecho selecionado / resumo'}
          <textarea
            rows={4}
            placeholder={
              mode === 'inbox'
                ? 'Escreva ou cole texto aqui (você também pode colar uma imagem com Ctrl+V)…'
                : 'Cole o trecho selecionado ou resumo do artigo…'
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              if (mode !== 'inbox') return
              const imgItem = [...(e.clipboardData?.items || [])].find((it) =>
                it.type.startsWith('image/')
              )
              const file = imgItem?.getAsFile()
              if (file) {
                e.preventDefault()
                setImageFile(file)
              }
            }}
            disabled={busy}
          />
        </label>

        {mode === 'inbox' && (
          <label>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ImagePlus size={14} /> Imagem (opcional)
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={busy}
              onChange={(e) => setImageFile(e.target.files?.[0] || null)}
            />
            {imageFile && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                {imagePreviewUrl && (
                  <img
                    src={imagePreviewUrl}
                    alt="Prévia da imagem"
                    style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 6 }}
                  />
                )}
                <small style={{ flex: 1 }}>{imageFile.name}</small>
                <button
                  type="button"
                  className="btn quiet sm"
                  onClick={() => setImageFile(null)}
                >
                  Remover
                </button>
              </div>
            )}
          </label>
        )}

        {mode === 'clip' && bookmarkletHref && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--surface2)',
              fontSize: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap'
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Bookmark size={14} /> Favorito rápido para capturar de qualquer site:
            </span>
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => {
                void navigator.clipboard?.writeText(bookmarkletHref)
                setCopiedBookmarklet(true)
              }}
            >
              <Link2 size={13} /> {copiedBookmarklet ? 'Bookmarklet copiado!' : 'Copiar bookmarklet'}
            </button>
          </div>
        )}

        {error && (
          <p role="alert" style={{ color: 'var(--danger, #dc5252)', margin: 0 }}>
            {error}
          </p>
        )}

        <div className="modal-actions">
          <button type="button" className="btn quiet" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy
              ? 'Salvando…'
              : mode === 'inbox'
                ? 'Salvar na Caixa de entrada'
                : 'Salvar página na biblioteca'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
