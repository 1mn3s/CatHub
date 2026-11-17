import { useEffect, useRef, useState } from 'react'
import { api, download } from '../../api'
import type { Item } from '../curriculum/types'
import { statuses, priorities, difficulties } from '../curriculum/types'
import './importer.css'
const labels: Record<string, string> = {
  new: 'Novo',
  update: 'Atualizar',
  unchanged: 'Sem mudanças',
  conflict: 'Alteração local / exclusão',
  invalid: 'Inválido'
}
export function Importer({
  items,
  onImported
}: {
  items: Item[]
  onImported: () => Promise<void>
}) {
  const readVersion = useRef(0),
    tableRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(0)
  useEffect(() => {
    if (tableRef.current) tableRef.current.scrollTop = 0
  }, [page])
  const [csv, setCSV] = useState(''),
    [filename, setFilename] = useState(''),
    [sourceKey, setSource] = useState('central-estudos-2026-2027'),
    [sources, setSources] = useState<any[]>([]),
    [preview, setPreview] = useState<any>(null),
    [report, setReport] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [skip, setSkip] = useState(false),
    [overwrite, setOverwrite] = useState<string[]>([])
  async function loadSources() {
    setSources((await api<{ sources: any[] }>('/curriculum-import/sources')).sources)
  }
  useEffect(() => {
    void loadSources().catch((e) => setError(e.message))
  }, [])
  const reset = () => {
    setPage(0)
    setPreview(null)
    setReport(null)
    setOverwrite([])
    setConfirmed(false)
    setSkip(false)
    setError('')
  }
  async function fileSelected(file: File) {
    const version = ++readVersion.current
    reset()
    setCSV('')
    setFilename(file.name)
    try {
      if (!file.name.toLowerCase().endsWith('.csv')) throw Error('Selecione um arquivo .csv')
      if (file.size > 5 * 1024 * 1024) throw Error('O limite é 5 MB')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (readVersion.current === version) setCSV(text)
    } catch (e) {
      if (readVersion.current !== version) return
      setError(
        e instanceof TypeError
          ? 'O arquivo não é UTF-8 válido. Exporte novamente como CSV UTF-8.'
          : e instanceof Error
            ? e.message
            : 'Falha ao ler arquivo'
      )
    }
  }
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha na importação')
    } finally {
      setBusy(false)
    }
  }
  function currentPath(id: string | null) {
    const names: string[] = []
    let node = items.find((i) => i.id === id)
    while (node) {
      names.unshift(node.title)
      node = items.find((i) => i.id === node!.parentId)
    }
    return names.join(' / ') || 'Não disponível'
  }
  function values(value: any) {
    return (
      <dl>
        <dt>Título</dt>
        <dd>{value.title}</dd>
        <dt>Descrição / campos preservados</dt>
        <dd>{value.description}</dd>
        <dt>Status</dt>
        <dd>{(statuses as any)[value.status]}</dd>
        <dt>Prioridade / dificuldade</dt>
        <dd>
          {(priorities as any)[value.priority]} / {(difficulties as any)[value.difficulty]}
        </dd>
        <dt>Carga horária</dt>
        <dd>{value.estimatedMinutes / 60} h</dd>
        <dt>Tags</dt>
        <dd>{value.tags ? value.tags.join(', ') || 'Sem tags' : 'Mantidas da plataforma'}</dd>
        <dt>Classificação tópico/atividade</dt>
        <dd>
          {value.topicType
            ? value.topicType === 'activity'
              ? 'Atividade'
              : 'Tópico'
            : 'Mantida; novos itens são tópicos'}
        </dd>
        <dt>Destino</dt>
        <dd>{value.parentPath ? value.parentPath.join(' / ') : currentPath(value.parentId)}</dd>
        {value.override && (
          <>
            <dt>Domínio manual</dt>
            <dd>{(statuses as any)[value.override.status]}</dd>
          </>
        )}
      </dl>
    )
  }
  return (
    <section className="surface-section curriculum-importer">
      <h2>Importar MATRIZ DE ENSINO</h2>
      <p>
        Exporte a aba do Google Sheets como CSV UTF-8. A prévia não grava dados e não exige conexão
        com o Google.
      </p>
      <details>
        <summary>Abrir importador e exportações portáteis</summary>
        <div className="curr-form">
          <label>
            Identificador estável da planilha
            <input
              aria-label="Identificador da origem"
              value={sourceKey}
              disabled={busy}
              maxLength={100}
              onChange={(e) => {
                setSource(e.target.value)
                reset()
              }}
            />
          </label>
          <small>
            Use o mesmo identificador ao importar novas versões. Letras sem acento, números, ponto,
            traço, sublinhado e dois-pontos são aceitos. IDs iguais em origens diferentes são
            independentes.
          </small>
          {sources.length > 0 && (
            <label>
              Origens já importadas
              <select
                aria-label="Origens já importadas"
                value=""
                disabled={busy}
                onChange={(e) => {
                  setSource(e.target.value)
                  reset()
                }}
              >
                <option value="">Selecionar uma origem</option>
                {sources.map((s) => (
                  <option key={s.source_key} value={s.source_key}>
                    {s.source_key} ({s.topics} IDs)
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Arquivo CSV UTF-8
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Arquivo CSV UTF-8"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void fileSelected(file)
              }}
            />
          </label>
          {filename && <p>{filename}</p>}
          <button
            className="btn primary"
            disabled={busy || !csv}
            onClick={() =>
              void run(async () => {
                reset()
                setPreview(
                  await api('/curriculum-import/preview', {
                    method: 'POST',
                    body: JSON.stringify({ sourceKey, csv })
                  })
                )
              })
            }
          >
            Gerar prévia
          </button>
        </div>
        <p>
          <strong>Regra de mapeamento:</strong> Área da plataforma = Pilar / Área da planilha →
          Disciplina = Área → Curso organizador = MATRIZ DE ENSINO 2026–2027 → Módulo original →
          Aula organizadora = Objetivos do módulo → Tópico original.
        </p>
        <p>
          Organizadores já importados não serão renomeados, movidos ou terão seus metadados
          sobrescritos. Alterações locais em tópicos serão preservadas, salvo autorização individual
          abaixo. Domínio numérico, frequência, recurso, evidência, revisão prevista e observações
          são preservados, sem criar evidências nem agendar revisões automaticamente.
        </p>
        {error && (
          <p className="error-banner" role="alert">
            {error}
          </p>
        )}
        {preview && (
          <>
            <h3>Prévia — confira antes de confirmar</h3>
            <p>
              <strong>Mapeamento desta prévia:</strong> {preview.mapping}
            </p>
            <p>
              {preview.rows.length} linhas · {preview.summary.modules} módulos nos registros válidos
              · {preview.summary.new} novas · {preview.summary.updated} atualizações ·{' '}
              {preview.summary.ignored} sem mudanças · {preview.summary.conflicts} conflitos locais
              · {preview.summary.invalid} inválidas
            </p>
            <div className="import-table-wrap" ref={tableRef}>
              <table>
                <caption>Linhas da MATRIZ DE ENSINO</caption>
                <thead>
                  <tr>
                    <th>Linha / ID externo</th>
                    <th>Pilar / Área / Módulo</th>
                    <th>Tópico</th>
                    <th>Ação e conferência</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(page * 50, (page + 1) * 50).map((row: any) => (
                    <tr key={row.line}>
                      <td>
                        {row.line}
                        <br />
                        {row.externalId}
                      </td>
                      <td>
                        {row.pillar}
                        <br />
                        {row.area}
                        <br />
                        {row.module}
                      </td>
                      <td>
                        {row.title}
                        {row.warnings?.map((w: string) => (
                          <p key={w}>{w}</p>
                        ))}
                      </td>
                      <td>
                        <strong>{labels[row.action]}</strong>
                        {row.error && <p>{row.error}</p>}
                        {row.action === 'conflict' && (
                          <label>
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={overwrite.includes(row.externalId)}
                              onChange={(e) =>
                                setOverwrite(
                                  e.target.checked
                                    ? [...overwrite, row.externalId]
                                    : overwrite.filter((id) => id !== row.externalId)
                                )
                              }
                            />
                            Autorizar explicitamente{' '}
                            {row.deleted ? 'recriar tópico excluído' : 'substituir campos locais'} —
                            ID {row.externalId}
                          </label>
                        )}
                        {row.incoming && (
                          <details>
                            <summary>
                              Comparar valores e campos de origem — {row.externalId}
                            </summary>
                            <h4>Atual na plataforma</h4>
                            {row.current ? (
                              values(row.current)
                            ) : (
                              <p>
                                {row.deleted
                                  ? 'Tópico excluído localmente.'
                                  : 'Tópico ainda não existe.'}
                              </p>
                            )}
                            <h4>Valores propostos pelo CSV</h4>
                            {values(row.incoming)}
                            <h4>Campos originais (preservados)</h4>
                            <dl>
                              {Object.entries(row.source).map(([h, v]) => (
                                <div key={h}>
                                  <dt>{h}</dt>
                                  <dd>{String(v)}</dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="curr-actions">
              <button
                className="btn secondary"
                disabled={busy || page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                Página anterior da prévia
              </button>
              <span>
                Página {page + 1} de {Math.max(1, Math.ceil(preview.rows.length / 50))} · 50 linhas
                por página
              </span>
              <button
                className="btn secondary"
                disabled={busy || (page + 1) * 50 >= preview.rows.length}
                onClick={() => setPage((p) => p + 1)}
              >
                Próxima página da prévia
              </button>
            </div>
            <div className="curr-form">
              <label>
                <span>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={busy}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />{' '}
                  Confirmo a regra de mapeamento e a importação dos novos tópicos e atualizações
                  apresentados.
                </span>
              </label>
              {preview.summary.invalid > 0 && (
                <label>
                  <span>
                    <input
                      type="checkbox"
                      checked={skip}
                      disabled={busy}
                      onChange={(e) => setSkip(e.target.checked)}
                    />{' '}
                    Ignorar explicitamente as linhas inválidas e importar somente as válidas.
                  </span>
                </label>
              )}
              <p>
                Conflitos sem autorização serão ignorados. A gravação das linhas aceitas ocorre em
                uma única transação.
              </p>
              <button
                className="btn primary"
                disabled={busy || !confirmed || (preview.summary.invalid > 0 && !skip)}
                onClick={() =>
                  void run(async () => {
                    const result = await api('/curriculum-import/commit', {
                      method: 'POST',
                      body: JSON.stringify({
                        sourceKey,
                        csv,
                        token: preview.token,
                        confirmMapping: confirmed,
                        skipInvalid: skip,
                        overwriteIds: overwrite
                      })
                    })
                    setReport(result)
                    setPreview(null)
                    await Promise.all([onImported(), loadSources()])
                  })
                }
              >
                {busy ? 'Processando…' : 'Confirmar importação'}
              </button>
            </div>
          </>
        )}
        {report && (
          <section aria-live="polite">
            <h3>Relatório da importação</h3>
            <p>
              {report.imported} importadas · {report.updated} atualizadas · {report.ignored}{' '}
              ignoradas · {report.invalid} inválidas
            </p>
            <details>
              <summary>Relatório por linha</summary>
              <ul>
                {report.rows.map((r: any) => (
                  <li key={r.line}>
                    Linha {r.line} · ID {r.externalId} ·{' '}
                    {
                      (
                        {
                          imported: 'Importada',
                          updated: 'Atualizada',
                          ignored: 'Ignorada',
                          invalid: 'Inválida'
                        } as any
                      )[r.result]
                    }{' '}
                    {r.reason ? `— ${r.reason}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          </section>
        )}
        <h3>Exportação portátil do currículo completo</h3>
        <p>
          Inclui a árvore atual e os campos de origem preservados. Imagens são referências; use o
          backup completo para levar os arquivos junto. O CSV exportado descreve a árvore e não é o
          mesmo formato da MATRIZ DE ENSINO.
        </p>
        <div className="curr-actions">
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await download('/curriculum-import/export.csv', 'curriculo.csv')
              })
            }
          >
            Exportar currículo CSV
          </button>
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await download('/curriculum-import/export.json', 'curriculo.json')
              })
            }
          >
            Exportar currículo JSON
          </button>
        </div>
      </details>
    </section>
  )
}
