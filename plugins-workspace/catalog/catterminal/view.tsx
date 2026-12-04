import { useEffect, useRef, useState } from 'react'
import { Terminal as TermIcon } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import type { PluginViewProps } from '../../sdk/types'
import { execHostCommand, fetchAllowedHostCommands, runVirtualShellCommand } from './service'

export default function CatTerminalView({ config }: PluginViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const [allowed, setAllowed] = useState<Array<{ command: string; description: string }>>([])
  const [quickCmd, setQuickCmd] = useState('help')

  const hostEnabled = config.enableLocalHostCommands === true

  useEffect(() => {
    void fetchAllowedHostCommands()
      .then((res) => setAllowed(res.commands))
      .catch(() => {})
  }, [])

  const runLine = async (line: string) => {
    const term = termRef.current
    if (!term) return
    const trimmed = line.trim()
    if (!trimmed) {
      term.write('\r\ncathub$ ')
      return
    }
    if (trimmed.toLowerCase().startsWith('host ')) {
      const cmd = trimmed.slice(5).trim()
      term.writeln(`\r\n[host] executando: ${cmd}`)
      try {
        const res = await execHostCommand(cmd)
        if (res.stdout) term.writeln(res.stdout.replace(/\n/g, '\r\n'))
        if (res.stderr) term.writeln(res.stderr.replace(/\n/g, '\r\n'))
      } catch (err) {
        term.writeln(`Erro: ${err instanceof Error ? err.message : 'Bloqueado'}`)
      }
      term.write('cathub$ ')
      return
    }
    const res = runVirtualShellCommand(trimmed)
    if (res.clear) {
      term.clear()
      term.write('cathub$ ')
      return
    }
    term.writeln('\r\n' + res.output)
    term.write('cathub$ ')
  }

  useEffect(() => {
    if (!containerRef.current) return
    const term = new Terminal({
      cursorBlink: true,
      fontSize: Number(config.fontSize || 13),
      theme: { background: '#0b1220', foreground: '#e2e8f0', cursor: '#10b981' }
    })
    term.open(containerRef.current)
    termRef.current = term
    term.writeln('CatTerminal (Xterm.js) — Shell Virtual Seguro pronto. Digite "help".')
    term.write('cathub$ ')

    let buffer = ''
    const disp = term.onData((data) => {
      if (data === '\r') {
        const toRun = buffer
        buffer = ''
        void runLine(toRun)
      } else if (data === '\u007f') {
        if (buffer.length > 0) {
          buffer = buffer.slice(0, -1)
          term.write('\b \b')
        }
      } else if (data >= ' ') {
        buffer += data
        term.write(data)
      }
    })
    return () => {
      disp.dispose()
      term.dispose()
      termRef.current = null
    }
  }, [])

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><TermIcon size={16} /> Terminal Integrado (Xterm.js)</h3>
          <span className={`hub-badge ${hostEnabled ? 'ok' : 'warn'}`}>
            Comandos locais do host: {hostEnabled ? 'Opt-in Ativo (Allowlist)' : 'Desativado por segurança (ative em Config)'}
          </span>
        </div>
        <div className="fin-filters">
          <input
            type="text"
            className="fin-input eco-mono"
            style={{ flex: 1 }}
            value={quickCmd}
            onChange={(e) => setQuickCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                termRef.current?.write(quickCmd)
                void runLine(quickCmd)
              }
            }}
          />
          <button
            type="button"
            className="hub-btn primary sm"
            onClick={() => {
              termRef.current?.write(quickCmd)
              void runLine(quickCmd)
            }}
          >
            Executar
          </button>
        </div>
        <div className="hub-actions">
          {allowed.map((c) => (
            <button
              key={c.command}
              type="button"
              className="hub-btn sm eco-mono"
              title={c.description}
              onClick={() => {
                const full = `host ${c.command}`
                termRef.current?.write(full)
                void runLine(full)
              }}
            >
              host {c.command}
            </button>
          ))}
        </div>
        <div ref={containerRef} style={{ height: 340, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }} />
      </section>
    </div>
  )
}
