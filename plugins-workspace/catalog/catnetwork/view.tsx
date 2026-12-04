import { useEffect, useState } from 'react'
import { Network, RefreshCw, Search } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { checkTcpPort, fetchLocalInterfaces, lookupDns } from './service'
import type { DnsResult, LocalIface, TcpResult } from './service'

export default function CatNetworkView({ config }: PluginViewProps) {
  const [hostname, setHostname] = useState('wikipedia.org')
  const [dnsType, setDnsType] = useState('A')
  const [dnsRes, setDnsRes] = useState<DnsResult | null>(null)
  const [tcpHost, setTcpHost] = useState('wikipedia.org')
  const [tcpPort, setTcpPort] = useState(443)
  const [tcpRes, setTcpRes] = useState<TcpResult | null>(null)
  const [interfaces, setInterfaces] = useState<LocalIface[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const loadIfaces = async () => {
    try {
      const res = await fetchLocalInterfaces()
      setInterfaces(res.interfaces)
    } catch {}
  }

  useEffect(() => {
    void loadIfaces()
  }, [])

  const runDns = async () => {
    setBusy(true)
    setError('')
    try {
      setDnsRes(await lookupDns(hostname, dnsType))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na consulta DNS.')
    } finally {
      setBusy(false)
    }
  }

  const runTcp = async () => {
    setBusy(true)
    setError('')
    try {
      setTcpRes(await checkTcpPort(tcpHost, tcpPort, Number(config.timeoutMs || 4000)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha no teste TCP.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="eco-stack">
      {error && <div className="hub-alert">{error}</div>}
      <div className="eco-split">
        <section className="hub-card eco-stack">
          <h3><Network size={16} /> Consulta DNS Local</h3>
          <div className="fin-filters">
            <input type="text" className="fin-input" style={{ flex: 1 }} value={hostname} onChange={(e) => setHostname(e.target.value)} />
            <select className="fin-select" value={dnsType} onChange={(e) => setDnsType(e.target.value)}>
              <option value="A">A</option>
              <option value="AAAA">AAAA</option>
              <option value="MX">MX</option>
              <option value="TXT">TXT</option>
              <option value="NS">NS</option>
              <option value="CNAME">CNAME</option>
            </select>
            <button type="button" className="hub-btn primary sm" disabled={busy} onClick={() => void runDns()}>
              <Search size={14} /> Resolver
            </button>
          </div>
          {dnsRes && (
            <>
              <span className="hub-badge ok">{dnsRes.type} · {dnsRes.durationMs} ms</span>
              <pre className="eco-pre">{JSON.stringify(dnsRes.records, null, 2)}</pre>
            </>
          )}
        </section>

        <section className="hub-card eco-stack">
          <h3>Teste de Conectividade TCP</h3>
          <div className="fin-filters">
            <input type="text" className="fin-input" style={{ flex: 1 }} value={tcpHost} onChange={(e) => setTcpHost(e.target.value)} />
            <input type="number" className="fin-input" style={{ width: 95 }} value={tcpPort} onChange={(e) => setTcpPort(Number(e.target.value))} />
            <button type="button" className="hub-btn primary sm" disabled={busy} onClick={() => void runTcp()}>
              Testar Porta
            </button>
          </div>
          {tcpRes && (
            <div className="hub-actions">
              <span className={`hub-badge ${tcpRes.reachable ? 'ok' : 'danger'}`}>
                {tcpRes.reachable ? 'Acessível' : 'Inacessível'}
              </span>
              <span className="hub-badge">{tcpRes.latencyMs} ms</span>
              {tcpRes.error && <span className="plugin-desc">{tcpRes.error}</span>}
            </div>
          )}
        </section>
      </div>

      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3>Interfaces de Rede Locais ({interfaces.length})</h3>
          <button type="button" className="hub-btn sm" onClick={() => void loadIfaces()}>
            <RefreshCw size={14} /> Atualizar
          </button>
        </div>
        <div className="eco-table-wrap">
          <table className="eco-table">
            <thead><tr><th>Interface</th><th>Endereço</th><th>Família</th><th>CIDR</th><th>Tipo</th></tr></thead>
            <tbody>
              {interfaces.map((iface, i) => (
                <tr key={i}>
                  <td>{iface.name}</td>
                  <td className="eco-mono">{iface.address}</td>
                  <td>{iface.family}</td>
                  <td className="eco-mono">{iface.cidr || '—'}</td>
                  <td><span className="hub-badge">{iface.internal ? 'Loopback' : 'Rede'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
