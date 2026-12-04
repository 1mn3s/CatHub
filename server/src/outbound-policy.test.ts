import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  assertOutboundUrlAllowed,
  classifyHost,
  normalizeHostname,
  safeOutboundFetch,
  validateOutboundUrlSync
} from './http/outbound-policy.js'
import { executeSafeProxy } from './modules/plugin-runtime/service.js'

test('IP normalization and classification handle IPv6 brackets, IPv4-mapped IPv6, loopback, private and metadata', () => {
  assert.equal(normalizeHostname('[::1]'), '::1')
  assert.equal(normalizeHostname('[fe80::1%eth0]'), 'fe80::1')
  assert.equal(normalizeHostname('LOCALHOST.'), 'localhost')

  // Loopback variants
  for (const host of ['localhost', 'api.localhost', '127.0.0.1', '127.0.0.2', '[::1]', '::1', '[0:0:0:0:0:0:0:1]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]']) {
    assert.equal(classifyHost(host), 'loopback', host)
  }

  // Metadata / link-local / unspecified (always blocked)
  for (const host of ['169.254.169.254', '[::ffff:169.254.169.254]', '[fe80::1]', '0.0.0.0', '[::]', 'metadata.google.internal']) {
    assert.equal(classifyHost(host), 'metadata', host)
  }

  // Private networks
  for (const host of ['10.0.0.1', '172.16.0.1', '192.168.1.10', '100.64.0.1', '[fc00::1]', '[fd12::1]', 'printer.local']) {
    assert.equal(classifyHost(host), 'private', host)
  }

  assert.equal(classifyHost('8.8.8.8'), 'public')
  assert.equal(classifyHost('example.com'), 'public')
})

test('validateOutboundUrlSync blocks [::1] by default and honors allowLocalhost / allowPrivateNetwork', () => {
  assert.throws(() => validateOutboundUrlSync('http://[::1]/secret'), /localhost/i)
  assert.throws(() => validateOutboundUrlSync('http://[::ffff:127.0.0.1]/secret'), /localhost/i)
  assert.throws(() => validateOutboundUrlSync('http://192.168.1.20/api'), /privada/i)

  // Metadata is NEVER allowed, even with both flags enabled
  assert.throws(
    () =>
      validateOutboundUrlSync('http://169.254.169.254/latest/meta-data', {
        allowLocalhost: true,
        allowPrivateNetwork: true
      }),
    /anti-SSRF/i
  )
  assert.throws(
    () =>
      validateOutboundUrlSync('http://[fe80::1]/', {
        allowLocalhost: true,
        allowPrivateNetwork: true
      }),
    /anti-SSRF/i
  )

  // Deliberate opt-in allows localhost / private network
  assert.equal(
    validateOutboundUrlSync('http://[::1]:11434/api/tags', { allowLocalhost: true }).hostname,
    '[::1]'
  )
  assert.equal(
    validateOutboundUrlSync('http://192.168.1.20/api', { allowPrivateNetwork: true }).hostname,
    '192.168.1.20'
  )
})

test('assertOutboundUrlAllowed blocks DNS rebinding to loopback, private or metadata IPs', async () => {
  await assert.rejects(
    () =>
      assertOutboundUrlAllowed('https://rebind.example/data', {
        lookupFn: async () => [{ address: '::1' }]
      }),
    /localhost/i
  )

  await assert.rejects(
    () =>
      assertOutboundUrlAllowed('https://meta.example/data', {
        allowLocalhost: true,
        allowPrivateNetwork: true,
        lookupFn: async () => [{ address: '169.254.169.254' }]
      }),
    /anti-SSRF/i
  )

  const ok = await assertOutboundUrlAllowed('https://public.example/data', {
    lookupFn: async () => [{ address: '93.184.216.34' }]
  })
  assert.equal(ok.hostname, 'public.example')
})

test('safeOutboundFetch and executeSafeProxy revalidate every redirect hop and strip cross-origin auth', async () => {
  let calledLocal = false
  const redirectToLoopback: typeof fetch = async (input) => {
    const url = String(input)
    if (url.includes('public.example')) {
      return new Response(null, { status: 302, headers: { location: 'http://[::1]:3000/internal' } })
    }
    calledLocal = true
    return new Response('leaked', { status: 200 })
  }

  await assert.rejects(
    () =>
      executeSafeProxy(
        { url: 'https://public.example/start' },
        {
          allowLocalhost: false,
          fetchFn: redirectToLoopback,
          lookupFn: async () => [{ address: '93.184.216.34' }]
        }
      ),
    /localhost/i
  )
  assert.equal(calledLocal, false)

  // Direct http://[::1] blocked in executeSafeProxy when allowLocalhost is false
  await assert.rejects(
    () =>
      executeSafeProxy(
        { url: 'http://[::1]:3000/secret' },
        { allowLocalhost: false, fetchFn: redirectToLoopback }
      ),
    /localhost/i
  )

  // Valid cross-origin redirect strips Authorization header
  let seenAuthOnSecondHop: string | null = 'not-called'
  const crossOriginFetch: typeof fetch = async (input, init) => {
    const url = String(input)
    if (url.includes('origin-a.example')) {
      return new Response(null, { status: 302, headers: { location: 'https://origin-b.example/final' } })
    }
    seenAuthOnSecondHop = new Headers(init?.headers).get('authorization')
    return new Response('ok', { status: 200 })
  }

  const { response } = await safeOutboundFetch(
    'https://origin-a.example/go',
    { headers: { Authorization: 'Bearer secret-token' } },
    {
      fetchFn: crossOriginFetch,
      lookupFn: async () => [{ address: '93.184.216.34' }]
    }
  )
  assert.equal(response.status, 200)
  assert.equal(seenAuthOnSecondHop, null)
})
