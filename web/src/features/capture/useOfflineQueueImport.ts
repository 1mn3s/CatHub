import { useEffect, useRef } from 'react'
import { api } from '../../api'

type QueuedNote = { id: string; title: string; body: string; tags?: string[]; updatedAt?: string }
type Bridge = { getOfflineNotesJson?: () => string; acknowledgeOfflineNote?: (id: string, version: string) => void }
export function useOfflineQueueImport(userId: string | undefined, onImported: () => Promise<void>, onMessage: (text: string) => void) {
  const latest = useRef({ onImported, onMessage })
  latest.current = { onImported, onMessage }
  useEffect(() => {
    if (!userId) return
    let stopped = false, busy = false, again = false
    const run = async () => {
      if (stopped || document.visibilityState === 'hidden') return
      if (busy) { again = true; return }
      busy = true
      let imported = 0
      try {
        const bridge = (window as unknown as { CatHubMobile?: Bridge }).CatHubMobile
        const raw = bridge?.getOfflineNotesJson?.() || localStorage.getItem('cathub.offline.queue.v1')
        const notes: QueuedNote[] = JSON.parse(raw || '[]')
        if (!Array.isArray(notes)) return
        // Old Android builds cannot acknowledge one item safely. Keep their queue
        // and let users update rather than erase concurrent edits or duplicate notes.
        if (bridge?.getOfflineNotesJson && !bridge.acknowledgeOfflineNote && notes.length) {
          latest.current.onMessage('Atualize o Android para importar as notas offline com segurança. As notas foram preservadas.')
          return
        }
        for (const note of notes) {
          if (stopped) break
          await api('/pages/offline-import', { method: 'POST', body: JSON.stringify(note) })
          if (bridge?.acknowledgeOfflineNote) bridge.acknowledgeOfflineNote(note.id, note.updatedAt || '')
          else {
            const current: QueuedNote[] = JSON.parse(localStorage.getItem('cathub.offline.queue.v1') || '[]')
            localStorage.setItem('cathub.offline.queue.v1', JSON.stringify(current.filter(n =>
              n.id !== note.id || n.updatedAt !== note.updatedAt)))
          }
          imported++
        }
      } catch (error) {
        if (!stopped) latest.current.onMessage(`Importação offline pendente: ${error instanceof Error ? error.message : 'verifique a conexão'}. As capturas restantes foram preservadas.`)
      } finally {
        busy = false
        if (imported && !stopped) {
          await latest.current.onImported().catch(() => {})
          latest.current.onMessage(`${imported} nota(s) offline importada(s).`)
        }
        if (again) { again = false; void run() }
      }
    }
    void run()
    const resume = () => { void run() }
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    const timer = window.setInterval(resume, 30_000)
    return () => { stopped = true; clearInterval(timer); window.removeEventListener('online', resume); document.removeEventListener('visibilitychange', resume) }
  }, [userId])
}
