import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { channelField, editButton, saveChannelDraft } from './channelEditing.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.SMOKE_PLAYWRIGHT_MODULE || '@playwright/test')
const baseURL = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:9201'
const output = process.env.SMOKE_OUTPUT || '/tmp/telegram-notification-browser'
const entry = new URL(`/@fs${fileURLToPath(new URL('./index.html', import.meta.url))}`, baseURL)
const browser = await chromium.launch({ headless: true, channel: process.env.SMOKE_CHROMIUM_CHANNEL || 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
page.setDefaultTimeout(8000)
const report = { assertions: [], errors: [], blockedRequests: [], screenshots: [] }
await mkdir(output, { recursive: true })
page.on('pageerror', error => report.errors.push(error.message))
await page.routeWebSocket('**/*', () => {})
await page.route('**/*', route => {
  const request = route.request()
  if (['fetch', 'xhr'].includes(request.resourceType()) || new URL(request.url()).origin !== entry.origin) {
    report.blockedRequests.push(request.url())
    return route.abort()
  }
  return route.continue()
})
const t = key => page.evaluate(key => window.__notificationSmoke.i18n.global.t(key), key)
const snapshot = () => page.evaluate(() => {
  const { configs, templates, businessTypes, calls } = window.__notificationSmoke
  return { configs, templates, businessTypes, calls }
})
const pass = name => report.assertions.push(name)
async function screenshot(name) {
  await page.waitForFunction(() => !document.querySelector('.ant-spin-spinning'))
  const path = join(output, `${name}.png`)
  await page.screenshot({ path, fullPage: true })
  report.screenshots.push(path)
}
async function navigate(path, query = {}) {
  await page.evaluate(({ path, query }) => window.__notificationSmoke.router.push({ path, query }), { path, query })
}
try {
  await page.goto(`${entry.href}?telegram&fresh#/channels?channel=telegram%3Abot`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => document.documentElement.dataset.notificationSmoke === 'ready', undefined, { timeout: 30000 })
  await editButton(page, await t('messageNotification.channels.add')).click()
  const modal = page.locator('.channel-configuration-modal:visible')
  await modal.waitFor()
  await channelField(page, await t('messageNotification.channels.fields.botToken')).locator('input').fill('invalid-token')
  await channelField(page, await t('messageNotification.telegram.chatId')).locator('input').fill('-1001234567890123456')
  await saveChannelDraft(page)
  await page.getByText(await t('messageNotification.channels.validation.invalidValue'), { exact: true }).first().waitFor()
  await channelField(page, await t('messageNotification.channels.fields.botToken')).locator('input').fill('123456:browser_fixture')
  await channelField(page, await t('messageNotification.telegram.messageThreadId')).locator('input').fill('17')
  await saveChannelDraft(page)
  await modal.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => window.__notificationSmoke.templates.filter(item => item.type === 'telegram').length === 4)
  let saved = await snapshot()
  const config = saved.configs.find(item => item.type === 'telegram')
  const templates = saved.templates.filter(item => item.type === 'telegram')
  assert.equal(config.configuration.messageTemplateDefaults.chatId, '-1001234567890123456')
  assert.equal(templates.length, 4)
  assert.ok(templates.every(item => item.configId === config.id && item.provider === 'bot'
    && item.template.chatId === '-1001234567890123456' && item.template.messageThreadId === 17 && item.template.text))
  assert.ok(saved.businessTypes.every(business => business.channels.some(item => item.channelProvider === 'notifier-telegram')))
  pass('Bot token validation, fixed Chat ID, topic and four business templates')
  await screenshot('telegram-channel')

  const row = page.locator(`.channel-configurations__row[data-config-id="${config.id}"]`)
  await editButton(row, await t('messageNotification.channels.testConfiguration')).click()
  const trial = page.locator('.notification-channel-test:visible')
  await trial.waitFor()
  const target = trial.getByRole('textbox', { name: await t('messageNotification.telegram.chatId'), exact: true })
  assert.equal(await target.inputValue(), '-1001234567890123456')
  await target.fill('@public_channel')
  await editButton(trial, await t('messageNotification.channelTest.send')).click()
  await page.waitForFunction(() => window.__notificationSmoke.calls.some(([method]) => method === 'sendInline'))
  const send = (await snapshot()).calls.find(([method]) => method === 'sendInline')[1]
  assert.equal(send.configId, config.id)
  assert.equal(send.template.type, 'telegram')
  assert.equal(send.template.template.chatId, '@public_channel')
  assert.equal(send.template.template.messageThreadId, 17)
  assert.equal(JSON.stringify(send).includes('botToken'), false)
  pass('Channel trial submits only Telegram template and explicit target')
  await screenshot('telegram-trial')
  await editButton(trial, await t('messageNotification.common.close')).click()

  const template = templates.find(item => item.template.text.includes('${detail.targetName}')) || templates[0]
  await navigate('/templates', { channel: 'telegram:bot', configId: config.id, templateId: template.id })
  await page.locator('.telegram-preview').waitFor()
  assert.ok((await page.locator('.telegram-preview').innerText()).includes('-1001234567890123456'))
  await editButton(page, await t('messageNotification.common.edit')).click()
  await page.locator('.telegram-editor').waitFor()
  assert.equal(await page.locator('.telegram-editor .ant-form-item').count(), 3)
  pass('Telegram template opens its editor and plain text preview')
  await screenshot('telegram-template')
  await editButton(page, await t('messageNotification.templates.cancelEdit')).click()

  await navigate('/records')
  await page.getByText('Telegram 设备告警通知', { exact: true }).waitFor()
  assert.ok(await page.locator('img[src*="telegram"]').count())
  pass('Notification history displays Telegram channel and provided image')
  await screenshot('telegram-records')

  await navigate('/templates', { channel: 'telegram:bot', configId: config.id, templateId: template.id })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.telegram-preview').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true)
  pass('390px template has no page overflow')
  await screenshot('telegram-mobile')
  assert.deepEqual(report.errors, [])
  assert.deepEqual(report.blockedRequests, [])
} catch (error) {
  report.failure = error.stack
  report.pageText = (await page.locator('body').innerText()).slice(-5000)
  await screenshot('telegram-failure')
  throw error
} finally {
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2))
  await browser.close()
}
console.log(JSON.stringify(report))
