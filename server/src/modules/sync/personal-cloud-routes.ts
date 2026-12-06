import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { connectPersonalCloud, disconnectPersonalCloud, getPersonalCloudStatus, syncPersonalCloud } from './personal-cloud.js'

export function personalCloudRoutes() {
  const routes = new Hono<AppEnv>()
  routes.use('/personal-cloud/*', bodyLimit({ maxSize: 16000 }))
  routes.get('/personal-cloud/status', async c => c.json(await getPersonalCloudStatus(c.get('userId'))))
  routes.post('/personal-cloud/connect', async c => {
    const body = await c.req.json().catch(() => ({}))
    return c.json(await connectPersonalCloud(c.get('userId'), body || {}))
  })
  routes.post('/personal-cloud/disconnect', async c => c.json(await disconnectPersonalCloud(c.get('userId'))))
  routes.post('/personal-cloud/now', async c => c.json(await syncPersonalCloud(c.get('userId'))))
  return routes
}
