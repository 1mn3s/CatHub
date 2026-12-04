import Matter from 'matter-js'

export type PhysicsSceneId = 'gravity' | 'ramp' | 'cradle' | 'projectile'

export function buildPhysicsScene(
  engine: Matter.Engine,
  scene: PhysicsSceneId,
  width: number,
  height: number,
  restitution: number,
  friction: number
) {
  Matter.Composite.clear(engine.world, false)
  const wallOpts = { isStatic: true, friction, restitution }
  const floor = Matter.Bodies.rectangle(width / 2, height - 12, width, 24, wallOpts)
  const left = Matter.Bodies.rectangle(10, height / 2, 20, height, wallOpts)
  const right = Matter.Bodies.rectangle(width - 10, height / 2, 20, height, wallOpts)
  Matter.Composite.add(engine.world, [floor, left, right])

  if (scene === 'gravity') {
    const stack = Matter.Composites.stack(width / 2 - 90, 40, 4, 3, 8, 8, (x: number, y: number) =>
      Matter.Bodies.rectangle(x, y, 36, 36, { restitution, friction })
    )
    const ball = Matter.Bodies.circle(width / 2, 20, 22, { restitution: Math.min(0.98, restitution + 0.15), friction })
    Matter.Composite.add(engine.world, [stack, ball])
  } else if (scene === 'ramp') {
    const ramp = Matter.Bodies.rectangle(width * 0.36, height * 0.62, 320, 16, {
      isStatic: true,
      angle: 0.32,
      friction
    })
    const block = Matter.Bodies.rectangle(width * 0.2, height * 0.32, 42, 42, { restitution, friction })
    const sphere = Matter.Bodies.circle(width * 0.27, height * 0.26, 20, { restitution, friction })
    Matter.Composite.add(engine.world, [ramp, block, sphere])
  } else if (scene === 'cradle') {
    const cradle = Matter.Composites.newtonsCradle(width / 2 - 90, 40, 5, 22, 160)
    Matter.Body.translate(cradle.bodies[0], { x: -110, y: -50 })
    Matter.Composite.add(engine.world, cradle)
  } else if (scene === 'projectile') {
    const target = Matter.Bodies.rectangle(width - 110, height - 60, 40, 72, { restitution, friction })
    const proj = Matter.Bodies.circle(80, height - 60, 16, { restitution, friction, density: 0.008 })
    Matter.Body.setVelocity(proj, { x: 14, y: -12 })
    Matter.Composite.add(engine.world, [target, proj])
  }
}

export function computeTotalKineticEnergy(engine: Matter.Engine): number {
  let ke = 0
  for (const body of Matter.Composite.allBodies(engine.world)) {
    if (body.isStatic) continue
    const v2 = body.velocity.x ** 2 + body.velocity.y ** 2
    ke += 0.5 * body.mass * v2
  }
  return ke
}
