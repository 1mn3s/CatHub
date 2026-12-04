import { useEffect, useRef, useState } from 'react'
import { Atom, Pause, Play, RotateCcw } from 'lucide-react'
import Matter from 'matter-js'
import type { PluginViewProps } from '../../sdk/types'
import { buildPhysicsScene, computeTotalKineticEnergy } from './service'
import type { PhysicsSceneId } from './service'

export default function CatPhysicsView({ config }: PluginViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const engineRef = useRef<Matter.Engine | null>(null)
  const [scene, setScene] = useState<PhysicsSceneId>('gravity')
  const [gravity, setGravity] = useState(Number(config.gravityY ?? 1))
  const [restitution, setRestitution] = useState(0.65)
  const [friction, setFriction] = useState(0.2)
  const [paused, setPaused] = useState(false)
  const [telemetry, setTelemetry] = useState({ bodies: 0, kineticEnergy: 0 })

  const W = 720
  const H = 360

  const resetScene = () => {
    if (!engineRef.current) return
    engineRef.current.gravity.y = gravity
    buildPhysicsScene(engineRef.current, scene, W, H, restitution, friction)
  }

  useEffect(() => {
    const engine = Matter.Engine.create({ gravity: { x: 0, y: gravity, scale: 0.001 } })
    engineRef.current = engine
    buildPhysicsScene(engine, scene, W, H, restitution, friction)

    let rafId = 0
    let frame = 0
    const renderLoop = () => {
      if (!paused) {
        Matter.Engine.update(engine, 1000 / 60)
      }
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (canvas && ctx) {
        ctx.clearRect(0, 0, W, H)
        ctx.fillStyle = '#0f172a'
        ctx.fillRect(0, 0, W, H)

        for (const c of Matter.Composite.allConstraints(engine.world)) {
          const pA = c.bodyA ? Matter.Vector.add(c.bodyA.position, c.pointA) : c.pointA
          const pB = c.bodyB ? Matter.Vector.add(c.bodyB.position, c.pointB) : c.pointB
          ctx.beginPath()
          ctx.moveTo(pA.x, pA.y)
          ctx.lineTo(pB.x, pB.y)
          ctx.strokeStyle = '#94a3b8'
          ctx.lineWidth = 2
          ctx.stroke()
        }

        for (const body of Matter.Composite.allBodies(engine.world)) {
          ctx.beginPath()
          const verts = body.vertices
          ctx.moveTo(verts[0].x, verts[0].y)
          for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y)
          ctx.closePath()
          ctx.fillStyle = body.isStatic ? '#334155' : '#10b981'
          ctx.fill()
          ctx.strokeStyle = '#e2e8f0'
          ctx.lineWidth = 1.2
          ctx.stroke()
        }
      }
      if (++frame % 15 === 0) {
        setTelemetry({
          bodies: Matter.Composite.allBodies(engine.world).filter((b) => !b.isStatic).length,
          kineticEnergy: computeTotalKineticEnergy(engine)
        })
      }
      rafId = requestAnimationFrame(renderLoop)
    }
    rafId = requestAnimationFrame(renderLoop)

    return () => {
      cancelAnimationFrame(rafId)
      Matter.World.clear(engine.world, false)
      Matter.Engine.clear(engine)
      engineRef.current = null
    }
  }, [scene, paused])

  useEffect(() => {
    if (engineRef.current) engineRef.current.gravity.y = gravity
  }, [gravity])

  const spawnAtClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!engineRef.current || !canvasRef.current) return
    const rect = canvasRef.current.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * W
    const y = ((e.clientY - rect.top) / rect.height) * H
    const body =
      Math.random() > 0.5
        ? Matter.Bodies.circle(x, y, 18, { restitution, friction })
        : Matter.Bodies.rectangle(x, y, 34, 34, { restitution, friction })
    Matter.Composite.add(engineRef.current.world, body)
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Atom size={16} /> Laboratório de Física 2D (Matter.js)</h3>
          <div className="hub-actions">
            <span className="hub-badge accent">Corpos: {telemetry.bodies}</span>
            <span className="hub-badge ok">Ec: {telemetry.kineticEnergy.toFixed(1)} J (sim.)</span>
            <button type="button" className="hub-btn sm" onClick={() => setPaused((p) => !p)}>
              {paused ? <Play size={14} /> : <Pause size={14} />} {paused ? 'Continuar' : 'Pausar'}
            </button>
            <button type="button" className="hub-btn primary sm" onClick={resetScene}>
              <RotateCcw size={14} /> Reiniciar
            </button>
          </div>
        </div>

        <div className="fin-filters">
          <select className="fin-select" value={scene} onChange={(e) => setScene(e.target.value as PhysicsSceneId)}>
            <option value="gravity">Queda Livre & Empilhamento</option>
            <option value="ramp">Plano Inclinado</option>
            <option value="cradle">Pêndulo de Newton</option>
            <option value="projectile">Lançamento de Projétil</option>
          </select>
          <select className="fin-select" value={gravity} onChange={(e) => setGravity(Number(e.target.value))}>
            <option value={1}>Gravidade: Terra (1.0 g)</option>
            <option value={0.165}>Gravidade: Lua (0.165 g)</option>
            <option value={0.38}>Gravidade: Marte (0.38 g)</option>
            <option value={0}>Microgravidade (0 g)</option>
          </select>
          <label className="hub-field">
            <span>Restituição ({restitution})</span>
            <input type="range" min="0" max="0.98" step="0.05" value={restitution} onChange={(e) => setRestitution(Number(e.target.value))} />
          </label>
          <label className="hub-field">
            <span>Atrito ({friction})</span>
            <input type="range" min="0" max="1" step="0.05" value={friction} onChange={(e) => setFriction(Number(e.target.value))} />
          </label>
        </div>

        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onClick={spawnAtClick}
          style={{ width: '100%', maxWidth: W, borderRadius: 12, cursor: 'crosshair', border: '1px solid var(--border)' }}
        />
        <p className="plugin-desc" style={{ fontSize: '0.82rem' }}>
          Clique em qualquer área do palco acima para soltar novos corpos rígidos em tempo real.
        </p>
      </section>
    </div>
  )
}
