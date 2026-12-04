import { useState } from 'react'
import { Copy, RefreshCw, Wrench } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  calculateIpv4Subnet,
  explainCronExpression,
  generateSecurePassword,
  hexToRgbHsl,
  jsonArrayToCsv
} from './service'

export default function CatITView({ config, host }: PluginViewProps) {
  const [uuid, setUuid] = useState(() => crypto.randomUUID())
  const [pwdLen, setPwdLen] = useState(Number(config.defaultPasswordLength || 20))
  const [pwd, setPwd] = useState(() => generateSecurePassword(Number(config.defaultPasswordLength || 20)))
  const [cidr, setCidr] = useState('192.168.10.42/24')
  const [cron, setCron] = useState('0 9 * * 1-5')
  const [epoch, setEpoch] = useState(() => Math.floor(Date.now() / 1000))
  const [colorHex, setColorHex] = useState('#277966')
  const [jsonInput, setJsonInput] = useState('[{"nome":"CatHub","licenca":"MIT"},{"nome":"SQLite","licenca":"Public Domain"}]')

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text)
    host.notify('Copiado para a área de transferência!', 'ok')
  }

  let subnet: ReturnType<typeof calculateIpv4Subnet> | null = null
  let subnetErr = ''
  try { subnet = calculateIpv4Subnet(cidr) } catch (e) { subnetErr = e instanceof Error ? e.message : '' }

  let cronInfo = ''
  try { cronInfo = explainCronExpression(cron) } catch (e) { cronInfo = e instanceof Error ? e.message : '' }

  let colorInfo: { rgb: string; hsl: string } | null = null
  try { colorInfo = hexToRgbHsl(colorHex) } catch {}

  let csvOut = ''
  let csvErr = ''
  try { csvOut = jsonArrayToCsv(jsonInput) } catch (e) { csvErr = e instanceof Error ? e.message : '' }

  return (
    <div className="eco-split">
      <section className="hub-card eco-stack">
        <h3><Wrench size={16} /> UUID v4 & Gerador de Senhas</h3>
        <div className="fin-filters">
          <input type="text" className="fin-input eco-mono" style={{ flex: 1 }} value={uuid} readOnly />
          <button type="button" className="hub-btn sm" onClick={() => setUuid(crypto.randomUUID())}><RefreshCw size={14} /></button>
          <button type="button" className="hub-btn sm" onClick={() => void copy(uuid)}><Copy size={14} /></button>
        </div>
        <div className="fin-filters">
          <input type="number" min="8" max="64" className="fin-input" style={{ width: 80 }} value={pwdLen} onChange={(e) => setPwdLen(Number(e.target.value))} />
          <input type="text" className="fin-input eco-mono" style={{ flex: 1 }} value={pwd} readOnly />
          <button type="button" className="hub-btn sm" onClick={() => setPwd(generateSecurePassword(pwdLen))}><RefreshCw size={14} /></button>
          <button type="button" className="hub-btn sm" onClick={() => void copy(pwd)}><Copy size={14} /></button>
        </div>
      </section>

      <section className="hub-card eco-stack">
        <h3>Calculadora IPv4 / CIDR</h3>
        <input type="text" className="fin-input eco-mono" value={cidr} onChange={(e) => setCidr(e.target.value)} />
        {subnetErr && <div className="hub-alert">{subnetErr}</div>}
        {subnet && (
          <div className="eco-table-wrap">
            <table className="eco-table">
              <tbody>
                <tr><th>Rede / Máscara</th><td className="eco-mono">{subnet.network} / {subnet.netmask}</td></tr>
                <tr><th>Broadcast</th><td className="eco-mono">{subnet.broadcast}</td></tr>
                <tr><th>Hosts utilizáveis</th><td className="eco-mono">{subnet.firstHost} – {subnet.lastHost} ({subnet.usableHosts})</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="hub-card eco-stack">
        <h3>Cron, Timestamp & Cores</h3>
        <label className="hub-field">
          <span>Expressão Cron</span>
          <input type="text" className="eco-mono" value={cron} onChange={(e) => setCron(e.target.value)} />
        </label>
        <div className="plugin-desc">{cronInfo}</div>
        <div className="fin-filters">
          <input type="number" className="fin-input eco-mono" value={epoch} onChange={(e) => setEpoch(Number(e.target.value))} />
          <span className="hub-badge">{new Date(epoch * 1000).toISOString()}</span>
        </div>
        <div className="fin-filters">
          <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : '#277966'} onChange={(e) => setColorHex(e.target.value)} />
          <input type="text" className="fin-input eco-mono" style={{ width: 110 }} value={colorHex} onChange={(e) => setColorHex(e.target.value)} />
          {colorInfo && <span className="hub-badge eco-mono">{colorInfo.rgb} · {colorInfo.hsl}</span>}
        </div>
      </section>

      <section className="hub-card eco-stack">
        <h3>JSON → CSV</h3>
        <textarea rows={4} className="fin-input eco-mono" style={{ height: 'auto', padding: 8 }} value={jsonInput} onChange={(e) => setJsonInput(e.target.value)} />
        {csvErr ? <div className="hub-alert">{csvErr}</div> : <pre className="eco-pre">{csvOut}</pre>}
      </section>
    </div>
  )
}
