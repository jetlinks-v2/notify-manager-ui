import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)(process.env.SMOKE_PLAYWRIGHT_MODULE || 'playwright')
const base = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:9200'
const entry = new URL(`/@fs${fileURLToPath(new URL('./index.html', import.meta.url))}`, base)
const codecUrl = new URL(`/@fs${fileURLToPath(new URL('../../../../jetlinks-web-core/src/components/ConditionFilter/utils.ts', import.meta.url))}`, base).href
const browser = await chromium.launch({ headless: true, channel: process.env.SMOKE_CHROMIUM_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${entry.href}#/records`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.documentElement.dataset.notificationSmoke === 'ready')
  const result = await page.evaluate(async codecUrl => {
    const { router, calls } = window.__notificationSmoke
    const { decodeConditionFilterQuery, buildQueryFilter } = await import(codecUrl)
    const component = document.querySelector('.condition-filter').__vueParentComponent
    const fields = component.props.fields
    const routes = []
    // Bound a regression before exponential escaping can freeze the browser.
    router.beforeEach(() => routes.length < 6)
    router.afterEach((to, from, failure) => { if (!failure) routes.push(to.fullPath) })
    const settle = () => new Promise(resolve => setTimeout(resolve, 300))
    const count = name => calls.filter(([method]) => method === name).length
    const observations = []
    for (const termType of ['like', 'nlike']) {
      const raw = [{ column: 'notifyMessage', termType, value: String.raw`测试 50% C:\logs` }]
      const before = count('queryHistory')
      const routeCount = routes.length
      component.exposed.setTerms(raw)
      await settle()
      const q = router.currentRoute.value.query.q
      const decoded = decodeConditionFilterQuery(q, fields).map(({ key, ...term }) => term)
      observations.push({ termType, decoded, raw, requests: count('queryHistory') - before,
        routes: routes.length - routeCount,
        filter: calls.filter(([method]) => method === 'queryHistory').at(-1)[1].terms[0].terms,
        expected: buildQueryFilter(raw, fields).terms })
      await settle()
      observations.at(-1).stable = router.currentRoute.value.query.q === q
    }
    const saved = { ...router.currentRoute.value.query }
    await router.push({ query: { state: 'all' } })
    await settle()
    await router.push({ query: saved })
    await settle()
    const restored = component.props.modelValue.map(({ key, ...term }) => term)
    const restoreQ = router.currentRoute.value.query.q
    await settle()
    const restoreStable = restoreQ === router.currentRoute.value.query.q
    component.exposed.clear()
    await settle()
    return { observations, restored, restoreStable, cleared: router.currentRoute.value.query.q,
      emptyTerms: calls.filter(([method]) => method === 'queryHistory').at(-1)[1].terms }
  }, codecUrl)
  for (const observation of result.observations) {
    assert.deepEqual(observation.decoded, observation.raw)
    assert.deepEqual(observation.filter, observation.expected)
    assert.equal(observation.requests, 1)
    assert.equal(observation.routes, 1)
    assert.equal(observation.stable, true)
  }
  assert.deepEqual(result.restored, result.observations.at(-1).raw)
  assert.equal(result.restoreStable, true)
  assert.equal(result.cleared, undefined)
  assert.deepEqual(result.emptyTerms, [])
  assert.deepEqual(errors, [])
  console.log('PASS: real records search preserves raw like/nlike values, commits once, restores and clears without a route loop')
} finally {
  await browser.close()
}
