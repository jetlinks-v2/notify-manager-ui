import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { test } from 'node:test'

const { buildSync } = createRequire(import.meta.url)('esbuild')
const root = resolve(import.meta.dirname, '..')
const { outputFiles } = buildSync({
  entryPoints: [resolve(root, 'views/system/MessageNotification/shared/pageFields.ts')],
  bundle: true, format: 'esm', write: false,
})
const { notificationPageFields } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

for (const locale of ['zh', 'en', 'ja']) {
  test(`notification field help uses only localized metadata for visible controls (${locale})`, () => {
    const messages = JSON.parse(readFileSync(resolve(root, 'locales/lang', locale + '.json'), 'utf8'))
    const t = key => {
      assert.ok(messages[key]?.trim(), key)
      return messages[key]
    }
    const fields = (page, visible) => notificationPageFields(page, t, visible)
    assert.deepEqual(fields('channels').map(field => field.name), [t('messageNotification.channels.navigation')])
    assert.equal(fields('channels', { members: true })[1].name, t('messageNotification.members.section'))

    const preview = fields('templates', { preview: true })
    assert.deepEqual(preview.map(field => field.name), [
      t('messageNotification.templates.templatePicker'), t('messageNotification.templates.preview'),
    ])
    assert.equal(fields('templates', { preview: true, variables: true })[2].name, t('messageNotification.templates.visual.availableVariables'))

    const [receiver, state] = fields('records')
    assert.deepEqual(receiver, {
      section: t('messageNotification.records.title'),
      name: t('messageNotification.records.field.receiver'),
      description: t('messageNotification.help.receiver'),
    })
    assert.deepEqual(state.options, ['success', 'error', 'retrying', 'cancel'].map(code => t(`messageNotification.records.state.${code}`)))
    assert.equal(state.description, t('messageNotification.help.state'))
  })
}
