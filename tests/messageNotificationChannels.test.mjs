import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { channelTypes, channelProviders, channelMetadata, channelWireMetadata, extensionType, extensionProviders, extensionMetadata } from './messageNotificationChannelFixtures.mjs'
import { transformSync } from 'esbuild'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '../views/system/MessageNotification/Channels')
const moduleRoot = resolve(import.meta.dirname, '..')
const locale = JSON.parse(readFileSync(resolve(moduleRoot, 'locales/lang/zh.json'), 'utf8'))
let routeGuard
let pageContext
const builtinControl = name => vue.defineComponent({ name, props: ['value', 'disabled', 'placeholder'], setup: (_, { slots }) => () => vue.h('control', slots.default?.()) })
const coreInput = builtinControl('a-input')
coreInput.Password = builtinControl('a-input-password')
coreInput.TextArea = builtinControl('a-textarea')
const dependencies = {
  vue,
  '@jetlinks-web-core/components/DocumentHelp': { __esModule: true, default: vue.defineComponent({
    props: ['code', 'helpKey'], setup: props => () => vue.h('span', { 'data-help-code': props.code, 'data-help-key': props.helpKey }),
  }) },
  'ant-design-vue': { Input: coreInput, InputNumber: builtinControl('a-input-number'), Select: builtinControl('a-select'), Button: builtinControl('a-button') },
  'vue-i18n': { useI18n: () => ({ t: (key, args) => args ? `${key}:${JSON.stringify(args)}` : key, te: key => Object.hasOwn(locale, key) }) },
  'vue-router': { onBeforeRouteLeave: guard => { routeGuard = guard }, useRoute: () => pageContext.route, useRouter: () => pageContext.router },
  '@jetlinks-web/core': { request: {} },
  '@jetlinks-web/hooks': { usePermission: code => ({ hasPerm: pageContext.permissions.get(code) }) },
  '@vueuse/core': { useWindowSize: () => ({ width: pageContext.width }) },
  '@jetlinks-web/utils': { onlyMessage: (...args) => pageContext.messages.push(args), randomString: length => randomBytes(length).toString('hex').slice(0, length) },
  '@jetlinks-web-core/store/auth': { useAuthStore: () => ({ hasPermission: code => pageContext.permissions.get(code)?.value ?? false }) },
  '@jetlinks-web-core/store/menu': { useMenuStore: () => ({ jumpPage: (...args) => pageContext.jumps.push(args) }) },
  '@jetlinks-web-core/store/system': { useSystemStore: () => ({ layout: { title: 'Test platform' } }) },
}
const cache = new Map()

// Execute real workspace, schema, send/leave hooks and editor SFCs; HTTP remains injected test I/O.
function load(filename) {
  if (!/\.(ts|vue)$/.test(filename)) filename = existsSync(`${filename}.ts`) ? `${filename}.ts` : resolve(filename, 'index.ts')
  if (cache.has(filename)) return cache.get(filename)
  let source = readFileSync(filename, 'utf8')
  if (filename.endsWith('.vue')) source = compileScript(parse(source, { filename }).descriptor, { id: filename, inlineTemplate: true }).content
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' })
  const module = { exports: {} }
  const imports = name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name]
    if (name.startsWith('.')) return load(resolve(dirname(filename), name))
    if (name.startsWith('@notify-manager-ui/')) return load(resolve(moduleRoot, name.slice('@notify-manager-ui/'.length)))
    if (name.startsWith('@jetlinks-web-core/components/InlineEditForm')) return load(resolve(moduleRoot, '../../jetlinks-web-core/src/components/InlineEditForm', name.slice('@jetlinks-web-core/components/InlineEditForm'.length).replace(/^\//, '') || 'index.ts'))
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(imports, module, module.exports)
  cache.set(filename, module.exports)
  return module.exports
}

const { useChannelCatalog } = load(resolve(root, 'useChannelCatalog.ts'))
const { channelHelp, channelHelpSection } = load(resolve(root, 'configuration/channelHelp.ts'))
const { channelDefinition, channelDefaults } = load(resolve(root, 'configuration/channelMetadata.ts'))
const { emailEncryption, emailEncryptionProperties } = load(resolve(root, 'configuration/emailSettings.ts'))
const { emailSmtpEndpoints, emailBrandForHost } = load(resolve(root, 'configuration/emailSmtpCatalog.ts'))
const { useChannelConfiguration } = load(resolve(root, 'useChannelConfiguration.ts'))
const { useChannelWorkspace } = load(resolve(root, 'useChannelWorkspace.ts'))
const { ChannelDeletionError, deleteChannelConfiguration } = load(resolve(root, 'configuration/deleteChannelConfiguration.ts'))
const { useChannelConfigurations } = load(resolve(root, 'configuration/useChannelConfigurations.ts'))
const { configurationAddress, configurationBotToken } = load(resolve(root, 'configuration/configurationPresentation.ts'))
const { createChannelConfigDraft, channelConfigPayload, validateChannelDraft } = load(resolve(root, 'channelSchema.ts'))
const { useChannelLeaveGuard } = load(resolve(root, 'useChannelLeaveGuard.ts'))
const { useChannelsPage } = load(resolve(root, 'useChannelsPage.ts'))
const { readWechatAgentId, validWechatAgentId } = load(resolve(root, 'wechat/templateDefaults.ts'))
const { useConfigurationPairs } = load(resolve(root, 'useConfigurationPairs.ts'))
const { notificationChannels, notificationPermissions } = load(resolve(root, '../shared/index.ts'))
const ChannelConfiguration = load(resolve(root, 'ChannelConfiguration.vue')).default

const clone = value => JSON.parse(JSON.stringify(value))
const email = (id = 'smtp-real') => ({ id, name: id, type: 'email', provider: 'embedded', configuration: { host: 'smtp.example.org', port: 587, username: 'sender', password: 'saved-password', properties: [{ name: 'mail.smtp.auth', value: 'true' }], preservedExtension: { value: 1 } } })
const robot = (id = 'robot-real') => ({ id, name: '群机器人', type: 'dingTalk', provider: 'dingTalkRobotWebHook', configuration: { url: 'https://fixture.example.test/robot' } })
const sms = () => ({ id: 'sms-real', name: 'SMS', type: 'sms', provider: 'aliyunSms', configuration: { accessKeyId: 'key', secret: 'saved-secret' } })
const permissions = () => Object.fromEntries(['query', 'add', 'update', 'delete', 'action'].map(key => [key, vue.ref(true)]))

function testApi(initial = [email()]) {
  const records = new Map(initial.map(record => [record.id, clone(record)]))
  const calls = []
  const api = {
    async queryTypes() { calls.push(['queryTypes']); return clone(channelTypes) },
    async queryProviders(type) { calls.push(['queryProviders', type]); return clone(channelProviders[type] || []) },
    async queryAllConfigs() { calls.push(['queryAllConfigs']); return [...records.values()].map(clone) },
    async getConfigMetadata(type, provider) { calls.push(['getConfigMetadata', `${type}:${provider}`]); return clone(channelMetadata[`${type}:${provider}`]) },
    async queryConfigs(query) { calls.push(['queryConfigs', clone(query)]); return { data: [...records.values()].map(clone) } },
    async getConfig(id) { calls.push(['getConfig', id]); return clone(records.get(id)) },
    async createConfig(payload) { calls.push(['createConfig', clone(payload)]); records.set(payload.id, clone(payload)); return undefined },
    async updateConfig(payload) { calls.push(['updateConfig', clone(payload)]); records.set(payload.id, clone(payload)); return undefined },
    async deleteConfig(id) { calls.push(['deleteConfig', id]); records.delete(id) },
    async queryTemplates(query) { calls.push(['queryTemplates', clone(query)]); return { data: [] } },
    async getTemplate(id) { calls.push(['getTemplate', id]); return undefined },
    async getSendTemplate(id) { calls.push(['getSendTemplate', id]); return undefined },
    async createTemplate() {}, async updateTemplate() {}, async deleteTemplate() {},
    async send(...args) { calls.push(['send', ...clone(args)]) },
  }
  return { api, calls, records }
}

const cleanupWrites = calls => calls.filter(([method]) => ['deleteBusinessChannel', 'deleteTemplate', 'deleteConfig'].includes(method))
const telegram = id => ({ id, name: id, type: 'telegram', provider: 'bot', configuration: {
  botToken: '123456:fixture_token', messageTemplateDefaults: { chatId: '-1001234567890123456' },
} })

function deletionFixture(target, sibling) {
  const io = testApi([target, sibling])
  const templates = new Map([
    ['stpl_binding-target', { id: 'stpl_binding-target', configId: target.id }],
    ['standalone', { id: 'standalone', configId: target.id }],
    ['stpl_binding-sibling', { id: 'stpl_binding-sibling', configId: sibling.id }],
    ['common', { id: 'common' }],
  ])
  const channelProvider = `notifier-${target.type}`
  const channels = new Map([
    ['binding-target', { id: 'binding-target', channelProvider, channelConfiguration: { templateId: 'stpl_binding-target' } }],
    ['binding-sibling', { id: 'binding-sibling', channelProvider, channelConfiguration: { templateId: 'stpl_binding-sibling', notifierId: sibling.id } }],
  ])
  const deleteConfig = io.api.deleteConfig
  Object.assign(io.api, {
    async queryTemplates(query) { io.calls.push(['queryTemplates', query]); return { data: [...templates.values()] } },
    async queryTemplateDirectory() { return [{ id: 'business', channels: [...channels.values()] }] },
    async getTemplate(id) { return templates.get(id) },
    async deleteBusinessChannel(id) { io.calls.push(['deleteBusinessChannel', id]); channels.delete(id) },
    async deleteTemplate(id) { io.calls.push(['deleteTemplate', id]); templates.delete(id) },
    async deleteConfig(id) {
      if ([...templates.values()].some(template => template.configId === id)) throw new Error('Configuration still referenced')
      return deleteConfig(id)
    },
  })
  return { ...io, templates, channels, channelProvider }
}

test('Webhook, DingTalk robot and Telegram deletion clean only the selected configuration before the server guard', async () => {
  const webhook = id => ({ id, name: id, type: 'webhook', provider: 'http', configuration: { url: 'https://example.test' } })
  for (const create of [webhook, robot, telegram]) {
    const target = create('target')
    const sibling = create('sibling')
    const io = deletionFixture(target, sibling)
    const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), canDeleteTemplates: vue.ref(true) })
    await workspace.activate(`${target.type}:${target.provider}`, target.id)
    assert.equal(await workspace.deleteConfig(), true)
    assert.deepEqual(io.calls.find(([method]) => method === 'queryTemplates'), ['queryTemplates', {
      paging: false, terms: [{ column: 'configId', termType: 'eq', value: target.id }],
    }])
    assert.deepEqual(cleanupWrites(io.calls), [
      ['deleteBusinessChannel', 'binding-target'], ['deleteTemplate', 'stpl_binding-target'],
      ['deleteTemplate', 'standalone'], ['deleteConfig', target.id],
    ])
    assert.deepEqual([...io.templates.keys()], ['stpl_binding-sibling', 'common'])
    assert.deepEqual([...io.channels.keys()], ['binding-sibling'])
    assert.deepEqual([...io.records.keys()], [sibling.id])
  }
})

test('managed template without a confirmed delivery binding stops before any writes', async () => {
  for (const create of [robot, telegram]) {
    const target = create('target')
    const io = deletionFixture(target, create('sibling'))
    io.channels.delete('binding-target')
    await assert.rejects(deleteChannelConfiguration(io.api, 'target', io.channelProvider, new Set(), () => true),
      error => error instanceof ChannelDeletionError && error.step === 'inspect')
    assert.deepEqual(cleanupWrites(io.calls), [])
  }
})

test('template moved to another configuration after discovery leaves its binding untouched', async () => {
  for (const create of [robot, telegram]) {
    const target = create('target')
    const io = deletionFixture(target, create('sibling'))
    io.api.getTemplate = async id => ({ id, configId: 'sibling' })
    await assert.rejects(deleteChannelConfiguration(io.api, 'target', io.channelProvider, new Set(), () => true),
      error => error instanceof ChannelDeletionError && error.step === 'bindings')
    assert.deepEqual(cleanupWrites(io.calls), [])
  }
})

test('failure after removing a binding preserves the configuration and a fresh retry resumes cleanup', async () => {
  for (const create of [robot, telegram]) {
    const target = create('target')
    const io = deletionFixture(target, create('sibling'))
    const errors = []
    const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), canDeleteTemplates: vue.ref(true), onMutationError: error => errors.push(error) })
    await workspace.activate(`${target.type}:${target.provider}`, target.id)
    const deleteTemplate = io.api.deleteTemplate
    io.api.deleteTemplate = async () => { throw new Error('Template deletion failed') }
    assert.equal(await workspace.deleteConfig(), false)
    assert.equal(errors[0].step, 'templates')
    assert.equal(io.records.has('target'), true)
    assert.deepEqual(cleanupWrites(io.calls), [['deleteBusinessChannel', 'binding-target']])
    io.api.deleteTemplate = deleteTemplate
    assert.equal(await workspace.deleteConfig(), true)
    assert.equal(io.calls.filter(([method]) => method === 'queryTemplates').length, 2)
    assert.deepEqual(cleanupWrites(io.calls), [
      ['deleteBusinessChannel', 'binding-target'], ['deleteTemplate', 'stpl_binding-target'],
      ['deleteTemplate', 'standalone'], ['deleteConfig', 'target'],
    ])
  }
})

test('missing template permission leaves configuration deletion under the existing server guard', async () => {
  for (const create of [robot, telegram]) {
    const target = create('target')
    const io = deletionFixture(target, create('sibling'))
    const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), canDeleteTemplates: vue.ref(false) })
    await workspace.activate(`${target.type}:${target.provider}`, target.id)
    assert.equal(await workspace.deleteConfig(), false)
    assert.equal(io.records.has('target'), true)
    assert.equal(io.calls.some(([method]) => method === 'queryTemplates'), false)
    assert.deepEqual(cleanupWrites(io.calls), [])
  }
})

// Real pages unmount the form during activation; hook-only tests retain its last mounted entry.
function configurationProps(workspace) {
  let mountedEntry = workspace.entry.value
  return { get entry() { return mountedEntry = workspace.entry.value ?? mountedEntry }, disabled: false }
}

test('saved channels remain editable before and after a single whole-form save', async () => {
  const io = testApi()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  const editor = useChannelConfiguration(configurationProps(workspace), workspace.changeField)
  assert.equal(workspace.editing.value, true)
  assert.ok(editor.formGroups.value.flatMap(group => group.fields).every(field => !field.readonly && !field.hint))
  const app = mount(ChannelConfiguration, { entry: workspace.entry.value, disabled: false })
  assert.equal([...walk(app._instance.subTree)].some(node => node.props?.class === 'inline-edit-field__trigger'), false)
  app.unmount()
  workspace.startEditing()
  assert.ok(editor.formGroups.value.flatMap(group => group.fields).every(field => !field.readonly))
  assert.equal(await workspace.save(), false, 'an unchanged draft does not write')
  editor.changeValue('config:host', 'batch.example.test')
  editor.changeValue('config:port', 2525)
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
  assert.equal(await workspace.save(), true)
  assert.equal(workspace.editing.value, true)
  assert.equal(workspace.dirty.value, false)
  const writes = io.calls.filter(([method]) => method === 'updateConfig')
  assert.equal(writes.length, 1)
  assert.equal(writes[0][1].configuration.host, 'batch.example.test')
  assert.equal(writes[0][1].configuration.port, 2525)
  assert.equal(writes[0][1].configuration.password, 'saved-password')
  assert.deepEqual(writes[0][1].configuration.preservedExtension, { value: 1 })
})

test('reset restores nested values and errors only for the current cached configuration', async () => {
  const io = testApi([email(), sms()])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  workspace.startEditing()
  workspace.changeField('host', 'email-draft.example.test')
  await workspace.activate('sms:aliyunSms')
  assert.equal(workspace.editing.value, true)
  workspace.startEditing()
  const snapshot = workspace.entry.value.snapshot
  workspace.changeField('secret', 'replacement')
  workspace.changeField('testTemplate', { code: 'SMS_DRAFT', signName: 'Draft', parameters: [{ name: 'code', value: '123' }] })
  workspace.entry.value.issues = [{ path: 'secret', key: 'secretRequired' }]
  workspace.entry.value.fieldFailures = { secret: 'error' }
  await workspace.activate('email:embedded')
  assert.equal(workspace.editing.value, true)
  assert.equal(workspace.entry.value.draft.configuration.host, 'email-draft.example.test')
  await workspace.activate('sms:aliyunSms')
  assert.equal(workspace.editing.value, true)
  workspace.resetDraft()
  assert.deepEqual(workspace.entry.value.draft, JSON.parse(snapshot))
  assert.equal(workspace.entry.value.draft.configuration.secret, 'saved-secret')
  assert.deepEqual(workspace.entry.value.issues, [])
  assert.deepEqual(workspace.entry.value.fieldFailures, {})
  assert.equal(workspace.editing.value, true)
  assert.equal(workspace.hasUnsavedChanges.value, true, 'other channel drafts remain')
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
})

test('whole-form editing obeys permissions and pending locks and preserves failed drafts', async () => {
  const io = testApi()
  const perms = permissions()
  const blocked = vue.ref(false)
  const workspace = useChannelWorkspace({ api: io.api, permissions: perms, blocked })
  await workspace.activate('email:embedded')
  perms.update.value = false
  const snapshot = workspace.entry.value.snapshot
  assert.equal(workspace.canEdit.value, false)
  workspace.changeField('host', 'forbidden.example.test')
  assert.equal(JSON.stringify(workspace.entry.value.draft), snapshot)
  perms.update.value = true
  blocked.value = true
  workspace.changeField('host', 'locked.example.test')
  assert.equal(JSON.stringify(workspace.entry.value.draft), snapshot)
  blocked.value = false
  workspace.startEditing()
  workspace.changeField('host', '')
  assert.equal(await workspace.save(), false)
  assert.equal(workspace.editing.value, true)
  assert.ok(workspace.entry.value.issues.length)
  workspace.changeField('host', 'retry.example.test')
  const update = io.api.updateConfig
  io.api.updateConfig = async () => { throw new Error('offline') }
  assert.equal(await workspace.save(), false)
  assert.equal(workspace.editing.value, true)
  assert.equal(workspace.entry.value.draft.configuration.host, 'retry.example.test')
  let release
  io.api.updateConfig = payload => new Promise(resolve => { release = async () => { await update(payload); resolve() } })
  const pending = workspace.save()
  workspace.resetDraft()
  assert.equal(workspace.editing.value, true)
  assert.equal(workspace.entry.value.draft.configuration.host, 'retry.example.test')
  assert.equal(await workspace.save(), false)
  await release()
  assert.equal(await pending, true)
  assert.equal(workspace.editing.value, true)
  assert.equal(io.calls.filter(([method]) => method === 'updateConfig').length, 1)
})

test('legacy configuration IDs remain addressable without rewriting existing data', async () => {
  const second = email('two')
  second.configuration.password = 'second-password'
  const io = testApi([email('one'), second, sms()])
  const navigations = []
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), navigate: value => navigations.push(value) })
  await workspace.activate('email:embedded')
  assert.equal(workspace.state.value, 'ready')
  assert.equal(workspace.entry.value.draft.id, 'one')
  assert.equal(workspace.selectedConfigId.value, 'one')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.example.org')
  assert.equal(workspace.entry.value.draft.configuration.password, 'saved-password')
  assert.equal(workspace.dirty.value, false)
  assert.deepEqual(navigations.at(-1), { channel: 'email:embedded', configId: 'one' })
  await workspace.selectConfig('two')
  assert.equal(workspace.entry.value.draft.configuration.password, 'second-password')
  workspace.changeField('name', 'edited two', true)
  workspace.changeField('password', 'new-secret')
  await workspace.selectConfig('one')
  assert.equal(workspace.entry.value.draft.configuration.password, 'saved-password')
  workspace.changeField('name', 'edited one', true)
  await workspace.activate('sms:aliyunSms')
  assert.equal(workspace.entry.value.draft.id, 'sms-real')
  await workspace.activate('email:embedded')
  assert.equal(workspace.entry.value.draft.name, 'edited one')
  await workspace.activate('email:embedded', 'two')
  assert.equal(workspace.entry.value.draft.name, 'edited two')
  assert.equal(workspace.entry.value.draft.configuration.password, 'new-secret')
  assert.equal(workspace.hasUnsavedChanges.value, true)
  assert.deepEqual(navigations.at(-1), { channel: 'email:embedded', configId: 'two' })
  assert.equal(JSON.stringify(navigations).includes('new-secret'), false)
  assert.equal(io.calls.some(([method]) => ['createConfig', 'updateConfig', 'deleteConfig', 'send'].includes(method)), false)
})

test('default selection preserves new drafts and explicit links, and recovers a removed remembered record', async () => {
  const io = testApi([robot('one'), robot('two'), sms()])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('dingTalk:dingTalkRobotWebHook', 'two')
  assert.equal(workspace.selectedConfigId.value, 'two')
  workspace.createConfig()
  const draftId = workspace.entry.value.draft.id
  workspace.changeField('url', 'https://fixture.example.test/unsaved')
  await workspace.activate('sms:aliyunSms')
  await workspace.activate('dingTalk:dingTalkRobotWebHook')
  assert.equal(workspace.entry.value.draft.id, draftId)
  assert.equal(workspace.entry.value.draft.configuration.url, 'https://fixture.example.test/unsaved')
  await workspace.activate('dingTalk:dingTalkRobotWebHook', 'two')
  assert.equal(workspace.selectedConfigId.value, 'two')
  for (const invalidId of ['missing-config', 'sms-real']) {
    await workspace.activate('dingTalk:dingTalkRobotWebHook', invalidId)
    assert.equal(workspace.entry.value, undefined)
    assert.equal(workspace.selectedConfigId.value, undefined)
  }
  io.records.delete('two')
  io.records.set('three', robot('three'))
  await workspace.activate('dingTalk:dingTalkRobotWebHook')
  assert.equal(workspace.selectedConfigId.value, 'one')
  assert.equal(workspace.hasUnsavedChanges.value, true)
  assert.equal(io.calls.some(([method]) => ['createConfig', 'updateConfig', 'deleteConfig', 'send'].includes(method)), false)
})

test('denied, unavailable, empty and request failure states cannot become successful empty results', async () => {
  const io = testApi([])
  const perms = permissions()
  perms.query.value = false
  const workspace = useChannelWorkspace({ api: io.api, permissions: perms })
  await workspace.activate('email:embedded')
  assert.equal(workspace.state.value, 'forbidden')
  assert.equal(io.calls.length, 0)
  await workspace.activate('inbox:embedded')
  assert.equal(workspace.state.value, 'unavailable')
  assert.equal(io.calls.length, 0)
  perms.query.value = true
  await workspace.activate('email:embedded')
  assert.equal(workspace.state.value, 'empty')
  io.api.queryConfigs = async () => { throw new Error('offline') }
  await workspace.activate('email:embedded')
  assert.equal(workspace.state.value, 'error')
  io.api.queryConfigs = async () => { throw { response: { status: 403 } } }
  await workspace.activate('email:embedded')
  assert.equal(workspace.state.value, 'forbidden')
})

test('late list responses cannot replace the newly selected provider', async () => {
  const io = testApi([email(), sms()])
  let releaseList
  io.api.queryConfigs = query => query.terms.some(term => term.value === 'email') ? new Promise(resolve => { releaseList = resolve }) : Promise.resolve({ data: [sms()] })
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  const pending = workspace.activate('email:embedded')
  await workspace.activate('sms:aliyunSms')
  releaseList({ data: [email()] })
  await pending
  assert.equal(workspace.channelId.value, 'sms:aliyunSms')
  assert.equal(workspace.entry.value.draft.id, 'sms-real')
})

test('late detail responses cannot expose another provider after navigation', async () => {
  const io = testApi([email(), sms()])
  let release
  const getConfig = io.api.getConfig
  io.api.getConfig = id => id === 'smtp-real' ? new Promise(resolve => { release = resolve }) : getConfig(id)
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  const pending = workspace.activate('email:embedded')
  for (let index = 0; index < 12 && !release; index++) await Promise.resolve()
  await workspace.activate('sms:aliyunSms')
  release(email())
  await pending
  assert.equal(workspace.entry.value.draft.id, 'sms-real')
  assert.equal(workspace.selectedConfigId.value, 'sms-real')
})

test('failed saves preserve every input; a later success retains the known secret and extension fields', async () => {
  const io = testApi()
  const errors = []
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), onMutationError: error => errors.push(error) })
  await workspace.activate('email:embedded')
  workspace.changeField('host', 'smtp.updated.example.org')
  workspace.changeField('password', 'typed-secret')
  const update = io.api.updateConfig
  io.api.updateConfig = async () => { throw new Error('offline') }
  assert.equal(await workspace.save(), false)
  assert.equal(workspace.entry.value.draft.configuration.password, 'typed-secret')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.updated.example.org')
  assert.equal(workspace.dirty.value, true)
  assert.equal(errors[0].message, 'offline')
  io.api.updateConfig = update
  assert.equal(await workspace.save(), true)
  assert.equal(workspace.dirty.value, false)
  assert.equal(workspace.entry.value.draft.configuration.password, 'typed-secret')
  assert.equal(io.records.get('smtp-real').configuration.password, 'typed-secret')
  assert.deepEqual(io.records.get('smtp-real').configuration.preservedExtension, { value: 1 })
  workspace.changeField('name', 'Rename only', true)
  assert.equal(await workspace.save(), true)
  assert.equal(io.records.get('smtp-real').configuration.password, 'typed-secret')
})

test('masked saved credentials block unsafe update and permission checks protect mutations', async () => {
  const record = email()
  record.configuration.password = '******'
  const io = testApi([record])
  const perms = permissions()
  const workspace = useChannelWorkspace({ api: io.api, permissions: perms })
  await workspace.activate('email:embedded')
  assert.equal(workspace.entry.value.draft.configuration.password, '')
  workspace.changeField('name', 'Renamed', true)
  assert.equal(await workspace.save(), false)
  assert.deepEqual(workspace.entry.value.issues, [{ path: 'password', key: 'secretRequired' }])
  workspace.changeField('password', 're-entered')
  perms.update.value = false
  assert.equal(await workspace.save(), false)
  assert.equal(workspace.entry.value.draft.configuration.password, 're-entered')
  perms.update.value = true
  assert.equal(await workspace.save(), true)
  perms.delete.value = false
  assert.equal(await workspace.deleteConfig(), false)
  assert.equal(io.calls.some(([method]) => method === 'deleteConfig'), false)
})

test('first config generates stable identity and name before validation without dirtying the draft', async () => {
  const io = testApi([])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  const generatedId = workspace.entry.value.draft.id
  assert.match(generatedId, /^[a-zA-Z0-9]{32}$/)
  assert.ok(workspace.entry.value.draft.name)
  assert.equal(workspace.dirty.value, false)
  assert.equal(workspace.hasUnsavedChanges.value, false)
  assert.equal(await workspace.save(), false)
  assert.equal(io.calls.some(([method]) => method === 'createConfig'), false)
  workspace.changeField('host', 'smtp.example.org')
  assert.equal(await workspace.save(), true)
  assert.equal(io.calls.find(([method]) => method === 'createConfig')[1].id, generatedId)
  assert.equal(workspace.selectedConfigId.value, generatedId)
  workspace.changeField('name', 'Updated actual', true)
  assert.equal(await workspace.save(), true)
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 1)
  assert.equal(io.calls.filter(([method]) => method === 'updateConfig').length, 1)
})

test('known write success survives refresh failure without repeating a create', async () => {
  const io = testApi([])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  workspace.createConfig()
  workspace.changeField('id', 'real-id', true)
  workspace.changeField('name', 'SMTP', true)
  workspace.changeField('host', 'smtp.example.org')
  io.api.queryConfigs = async () => { throw new Error('refresh failed') }
  assert.equal(await workspace.save(), true)
  assert.equal(workspace.state.value, 'error')
  assert.equal(workspace.hasUnsavedChanges.value, false)
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 1)
  io.api.queryConfigs = async () => ({ data: [...io.records.values()] })
  await workspace.activate('email:embedded', 'real-id')
  assert.equal(workspace.entry.value.isNew, false)
})

test('reset and deletion affect only the current actual configuration', async () => {
  const io = testApi([email('one'), email('two')])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded', 'one')
  workspace.changeField('name', 'Preserved other draft', true)
  await workspace.selectConfig('two')
  workspace.changeField('host', 'wrong')
  workspace.resetDraft()
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.example.org')
  assert.equal(await workspace.deleteConfig(), true)
  assert.equal(io.records.has('two'), false)
  assert.equal(io.records.has('one'), true)
  assert.equal(workspace.entry.value.draft.name, 'Preserved other draft')
})

test('SMTP fields and confidential HTTP header rows follow actual schema and safe empty semantics', () => {
  const invalid = { id: 'one', name: 'Name', type: 'email', provider: 'embedded', configuration: { host: '', port: 65536, properties: [{ name: '', value: 'x' }] } }
  assert.deepEqual(validateChannelDraft(invalid).map(issue => issue.path), ['host', 'port', 'properties'])
  const record = { id: 'hook', name: 'Hook', type: 'webhook', provider: 'http', configuration: { url: 'https://example.org', headers: [{ key: 'Authorization', value: 'Bearer stored' }], extension: 'keep' } }
  const draft = createChannelConfigDraft(record)
  assert.equal(draft.configuration.headers[0].value, 'Bearer stored')
  assert.deepEqual(validateChannelDraft(draft, record), [])
  draft.configuration.headers[0].value = ''
  assert.equal(channelConfigPayload(draft, record).configuration.headers[0].value, 'Bearer stored')
  draft.configuration.headers[0].value = '******'
  assert.equal(channelConfigPayload(draft, record).configuration.headers[0].value, 'Bearer stored')
  record.configuration.headers[0].value = '******'
  assert.equal(createChannelConfigDraft(record).configuration.headers[0].value, '')
  assert.equal(validateChannelDraft(draft, record).some(issue => issue.path === 'headers' && issue.key === 'secretRequired'), true)
  draft.configuration.headers[0].value = 'Bearer replacement'
  assert.equal(channelConfigPayload(draft, record).configuration.headers[0].value, 'Bearer replacement')
  draft.configuration.headers = []
  assert.deepEqual(channelConfigPayload(draft, record).configuration.headers, [])
})

const template = () => ({ id: 'template-real', name: 'Actual template', type: 'email', provider: 'embedded', template: { subject: 'Hello', text: 'Body', sendTo: [], attachments: [{ name: 'Log', location: '' }] }, variableDefinitions: [{ id: 'code', required: true, type: 'string' }] })




const renderer = vue.createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}), insert() {}, remove() {},
  setText() {}, setElementText() {}, patchProp() {}, parentNode: () => null, nextSibling: () => null,
})
const control = name => vue.defineComponent({ name, props: ['value', 'disabled', 'placeholder'], setup: (_, { slots }) => () => vue.h('control', slots.default?.()) })
function mount(component, props = {}) {
  const app = renderer.createApp({ setup: () => () => vue.h(component, props) })
  for (const name of ['a-form', 'a-form-item', 'a-input', 'a-input-password', 'a-input-number', 'a-typography-text', 'Editable', 'a-modal', 'a-alert', 'a-button', 'a-select', 'a-segmented', 'a-auto-complete', 'a-collapse', 'a-collapse-panel', 'a-textarea', 'AIcon']) app.component(name, control(name))
  app.mount({})
  return app
}
function* walk(node) {
  if (!node) return
  yield node
  if (node.component) yield* walk(node.component.subTree)
  if (Array.isArray(node.children)) for (const child of node.children) if (typeof child === 'object') yield* walk(child)
}

test('saved credentials populate a password input for channel editors', async () => {
  const original = email()
  const draft = createChannelConfigDraft(original)
  const entry = { key: 'record', draft, baseline: original, isNew: false, snapshot: JSON.stringify(draft), issues: [] }
  const app = mount(ChannelConfiguration, { entry, disabled: true })
  const nodes = [...walk(app._instance.subTree)]
  const lockedPassword = nodes.find(node => node.type?.name === 'a-input-password')
  assert.equal(lockedPassword.props.value, '')
  assert.equal(lockedPassword.props.disabled, true)
  assert.equal(lockedPassword.props['visibility-toggle'], false)
  assert.equal(nodes.some(node => node.type === 'button' && node.props?.['aria-label'] === 'messageNotification.channels.fields.password'), false)
  assert.equal(nodes.some(node => node.children === 'saved-password'), false)
  assert.equal(nodes.some(node => node.props?.class === 'inline-edit-field__hint'), false)
  app.unmount()
  entry.editing = true
  const editable = mount(ChannelConfiguration, { entry })
  await vue.nextTick()
  const password = [...walk(editable._instance.subTree)].find(node => node.type?.name === 'a-input-password')
  assert.equal(password.props.value, 'saved-password')
  assert.equal(password.props['aria-label'], 'messageNotification.channels.fields.password')
  editable.unmount()
})

test('actual leave hook keeps navigation pending, supports stay/leave and cleans up unload protection', async () => {
  const originalWindow = globalThis.window
  const listeners = new Map()
  globalThis.window = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) }
  const dirty = vue.ref(true)
  const busy = vue.ref(false)
  let guard
  const app = mount(vue.defineComponent({ setup() { guard = useChannelLeaveGuard(dirty, busy); return () => null } }))
  try {
    const stay = routeGuard()
    assert.equal(guard.leaveOpen.value, true)
    guard.decideLeave(false)
    assert.equal(await stay, false)
    const leave = routeGuard()
    guard.decideLeave(true)
    assert.equal(await leave, true)
    let prevented = false
    const unload = { preventDefault: () => { prevented = true } }
    listeners.get('beforeunload')(unload)
    assert.equal(prevented, true)
    assert.equal(unload.returnValue, '')
    dirty.value = false
    assert.equal(routeGuard(), true)
    busy.value = true
    assert.equal(routeGuard(), false)
  } finally {
    app.unmount()
    globalThis.window = originalWindow
  }
  assert.equal(listeners.size, 0)
})

test('extracted page orchestration preserves route filters, send-only trial permission and failed save recovery', async () => {
  const io = testApi([email(), email('smtp-backup')])
  io.api.queryProviders = async type => clone(type === 'weixin' ? [...channelProviders.weixin, { id: 'officialMessage', name: '微信服务号' }] : channelProviders[type] || [])
  const queryAllConfigs = io.api.queryAllConfigs
  io.api.queryAllConfigs = async () => { throw new Error('offline') }
  const originalWindow = globalThis.window
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  const request = dependencies['@jetlinks-web/core'].request
  const permissionRefs = new Map(Object.values(notificationPermissions).flatMap(actions => Object.values(actions).map(code => [code, vue.ref(true)])))
  permissionRefs.get(notificationPermissions.templates.query).value = false
  pageContext = {
    route: vue.reactive({ query: { configId: 'smtp-real', q: 'kept-filter' } }),
    permissions: permissionRefs, width: vue.ref(1100), messages: [], jumps: [],
  }
  pageContext.router = { replace: ({ query }) => { pageContext.route.query = query } }
  Object.assign(request, {
    post: async (url, body) => ({ success: true, result: await (url === '/notifier/config/_query/no-paging' ? io.api.queryAllConfigs() : url === '/notifier/config/_query' ? io.api.queryConfigs(body) : io.api.queryTemplates(body)) }),
    get: async url => {
      const segments = url.split('/').map(decodeURIComponent)
      const result = url.endsWith('/types') ? await io.api.queryTypes()
        : url.endsWith('/providers') ? await io.api.queryProviders(segments.at(-2))
        : url.endsWith('/webhook/http/metadata') ? undefined
        : url.endsWith('/metadata') ? clone(channelWireMetadata[`${segments.at(-3)}:${segments.at(-2)}`])
        : await io.api.getConfig(segments.at(-1))
      return { success: true, result }
    },
    patch: async (_url, payload) => ({ success: true, result: await io.api.updateConfig(payload) }),
  })
  let page
  const app = mount(vue.defineComponent({ setup() { page = useChannelsPage(); return () => null } }))
  try {
    for (let index = 0; index < 24; index += 1) { await Promise.resolve(); await vue.nextTick() }
    assert.equal(page.state.value, 'error')
    assert.equal(page.configurationVisible.value, false)
    assert.equal(io.calls.some(([method]) => method === 'getConfig'), false)
    io.api.queryAllConfigs = queryAllConfigs
    await page.refresh()
    for (let index = 0; index < 24; index += 1) { await Promise.resolve(); await vue.nextTick() }
    assert.equal(page.entry.value.baseline.id, 'smtp-real')
    assert.equal(page.configurationVisible.value, true)
    permissionRefs.get(notificationPermissions.channels.update).value = false
    await vue.nextTick()
    assert.equal(page.canEdit.value, false, 'open forms immediately follow update permission revocation')
    const savedDraft = JSON.stringify(page.entry.value.draft)
    page.workspace.changeField('host', 'unauthorized.example.test')
    assert.equal(JSON.stringify(page.entry.value.draft), savedDraft)
    permissionRefs.get(notificationPermissions.channels.update).value = true
    await vue.nextTick()
    assert.equal(page.canEdit.value, true)
    assert.equal(page.configs.value.length, 2)
    assert.equal(page.multipleConfigurations.value, false)
    assert.equal(pageContext.route.query.configId, 'smtp-real')
    assert.equal(pageContext.route.query.q, 'kept-filter')
    assert.equal(io.calls.filter(([method]) => method === 'getConfig').length, 1)
    assert.equal(page.canTrial.value, true)
    page.showSend()
    assert.equal(page.trial.open.value, true)
    permissionRefs.get(notificationPermissions.channels.action).value = false
    await vue.nextTick()
    assert.equal(page.trial.open.value, false, 'permission revocation closes a trial immediately')
    permissionRefs.get(notificationPermissions.channels.action).value = true
    await vue.nextTick()
    page.showSend()
    assert.equal(io.calls.some(([method]) => method === 'queryTemplates'), false)
    assert.equal(page.editing.value, true)
    page.fixTestConfiguration()
    assert.equal(page.trial.open.value, false)
    assert.equal(page.editing.value, true, 'form remains available after the test dialog closes')
    await page.afterTestClosed()
    assert.equal(page.editing.value, true)
    assert.equal(page.activeHelpSection.value, 'host')
    page.workspace.changeField('password', 'replacement-secret')
    page.workspace.changeField('host', 'smtp.updated.example.org')
    const update = io.api.updateConfig
    io.api.updateConfig = async () => { throw new Error('offline') }
    await page.save()
    assert.equal(page.entry.value.draft.configuration.password, 'replacement-secret')
    assert.equal(page.dirty.value, true)
    assert.deepEqual(pageContext.messages, [['messageNotification.state.error', 'error']])
    io.api.updateConfig = update
    await page.save()
    assert.equal(page.entry.value.draft.configuration.password, 'replacement-secret')
    assert.equal(pageContext.messages.length, 2)
    permissionRefs.get(notificationPermissions.templates.query).value = true
    assert.equal(page.canTrial.value, true)
    assert.equal(page.goTemplates, undefined)
    assert.deepEqual(pageContext.jumps, [])
    assert.equal(io.calls.some(([method]) => method === 'send'), false)
    pageContext.route.query = { configId: 'not-visible' }
    for (let index = 0; index < 24; index++) { await Promise.resolve(); await vue.nextTick() }
    assert.equal(page.state.value, 'unavailable')
    assert.equal(page.entry.value, undefined)
    page.selectChannel([], { node: { key: 'dingTalk:dingTalkMessage' } })
    for (let index = 0; index < 24; index++) { await Promise.resolve(); await vue.nextTick() }
    assert.equal(page.channelId.value, 'dingTalk:dingTalkMessage')
    assert.equal(pageContext.route.query.channel, 'dingTalk:dingTalkMessage')
    assert.equal(page.entry.value.isNew, true)
    const wechatNode = page.filteredChannelTree.value.find(node => node.type === 'weixin')
    assert.equal(wechatNode.key, 'weixin:corpMessage')
    assert.equal(wechatNode.title, 'messageNotification.channels.wechat')
    assert.deepEqual(wechatNode.children, [])
    assert.equal(page.channelOptions.value.some(item => item.value === 'weixin:officialMessage'), false)
    page.selectChannel([], { node: wechatNode })
    for (let index = 0; index < 24; index++) { await Promise.resolve(); await vue.nextTick() }
    assert.equal(page.channelId.value, 'weixin:corpMessage')
    for (const channel of ['weixin:officialMessage', ['weixin:officialMessage']]) {
      pageContext.route.query = { channel, configId: 'official-real', q: 'kept-filter' }
      for (let index = 0; index < 24; index++) { await Promise.resolve(); await vue.nextTick() }
      assert.equal(pageContext.route.query.channel, 'weixin:corpMessage')
      assert.equal(pageContext.route.query.configId, undefined)
      assert.equal(pageContext.route.query.q, 'kept-filter')
      assert.equal(page.entry.value.draft.provider, 'corpMessage')
    }
    assert.equal(io.calls.some(([method, id]) => method === 'getConfig' && id === 'official-real'), false)
    await page.workspace.activate('email:embedded', 'smtp-real')
    for (const [channelId, fields] of [['sms:aliyunSms', ['regionId', 'accessKeyId', 'secret', 'testTemplate']], ['webhook:http', ['url', 'headers']]]) {
      await page.workspace.activate(channelId)
      assert.equal(page.state.value, 'empty')
      if (channelId === 'webhook:http') {
        assert.equal(page.entry.value, undefined)
        page.configurationList.add()
        assert.equal(page.configurationModal.value.open, true)
      }
      assert.equal(page.entry.value.isNew, true)
      assert.deepEqual(page.entry.value.definition.fields.map(field => field.key), fields)
      assert.equal(page.dirty.value, false)
    }
  } finally {
    app.unmount()
    for (const key of Object.keys(request)) delete request[key]
    pageContext = undefined
    globalThis.window = originalWindow
  }
})

test('pair editing emits replacements and rejects malformed saved rows without mutating the baseline', () => {
  const original = [{ key: 'Authorization', value: '' }]
  const model = vue.reactive({ value: original, kind: 'headers', disabled: false, savedKeys: ['authorization'] })
  const editor = useConfigurationPairs(() => model, value => { model.value = value })
  editor.update(0, 'value', 'new-secret')
  assert.equal(original[0].value, '')
  assert.equal(model.value[0].value, 'new-secret')
  editor.add()
  assert.equal(model.value.length, 2)
  editor.remove(1)
  assert.equal(model.value.length, 1)
  model.value = [null]
  assert.equal(editor.validShape.value, false)
  assert.deepEqual(editor.rows.value, [])
})


test('all channel SFCs compile through Vue script/template without auto-named script extensions', () => {
  for (const filename of ['index.vue', 'ChannelConfiguration.vue', 'ConfigurationPairs.vue', 'testing/ChannelTestModal.vue', 'testing/ChannelTestSettings.vue', 'configuration/ChannelHelp.vue', 'configuration/ChannelConfigurationList.vue', 'configuration/ChannelConfigurationModal.vue', 'templateSetup/ChannelTemplateSetup.vue']) {
    const source = readFileSync(resolve(root, filename), 'utf8')
    const { descriptor, errors } = parse(source, { filename })
    assert.deepEqual(errors, [])
    const compiled = compileScript(descriptor, { id: filename, inlineTemplate: true })
    assert.doesNotThrow(() => transformSync(compiled.content, { loader: 'ts', format: 'cjs' }))
  }
})

test('backend catalog hides official accounts and retains extension providers, new types and removals', async () => {
  const io = testApi([])
  const allowed = vue.ref(true)
  const returnedTypes = [...clone(channelTypes), extensionType]
  io.api.queryTypes = async () => returnedTypes
  io.api.queryProviders = async type => clone(type === 'extension' ? extensionProviders
    : type === 'weixin' ? [...channelProviders.weixin, { id: 'officialMessage', name: '微信服务号' }] : channelProviders[type])
  const catalog = useChannelCatalog(allowed, io.api)
  await catalog.reload()
  assert.equal(catalog.channels.value.length, 9)
  assert.deepEqual(catalog.channels.value.filter(item => item.type === 'weixin').map(item => item.id), ['weixin:corpMessage'])
  assert.equal(catalog.channels.value.find(item => item.id === 'extension:custom').providerName, '自定义服务')
  assert.equal(catalog.count(catalog.channels.value[0]), undefined)
  await catalog.loadConfigs()
  assert.equal(catalog.count(catalog.channels.value[0]), 0)
  assert.equal(io.calls.filter(([method]) => method === 'queryAllConfigs').length, 1)
  await catalog.loadConfigs()
  assert.equal(io.calls.filter(([method]) => method === 'queryAllConfigs').length, 1)
  returnedTypes.splice(0, returnedTypes.length, extensionType)
  await catalog.reload()
  assert.deepEqual(catalog.channels.value.map(item => item.id), ['extension:custom', 'extension:second'])
  returnedTypes.length = 0
  await catalog.reload()
  assert.equal(catalog.state.value, 'empty')
  assert.deepEqual(catalog.channels.value, [])
})

test('a failing provider type keeps siblings usable and retries without turning failures into empty configs', async () => {
  const io = testApi([])
  const original = io.api.queryProviders
  io.api.queryProviders = async type => { if (type === 'dingTalk') throw new Error('offline'); return original(type) }
  const catalog = useChannelCatalog(vue.ref(true), io.api)
  await catalog.reload()
  assert.equal(catalog.state.value, 'ready')
  assert.equal(catalog.providerStates.get('dingTalk'), 'error')
  assert.equal(catalog.channels.value.some(item => item.type === 'email'), true)
  assert.equal(catalog.channels.value.some(item => item.type === 'dingTalk'), false)
  io.api.queryProviders = original
  await catalog.loadProviders('dingTalk')
  assert.equal(catalog.providerStates.get('dingTalk'), 'ready')
  assert.equal(catalog.channels.value.filter(item => item.type === 'dingTalk').length, 2)
  io.api.queryAllConfigs = async () => { throw { response: { status: 403 } } }
  await assert.rejects(catalog.loadConfigs())
  assert.equal(catalog.configState.value, 'forbidden')
  assert.equal(catalog.count(catalog.channels.value[0]), undefined)
})

test('catalog permission loss and stale metadata cannot retain data across a directory reset', async () => {
  const io = testApi([])
  const allowed = vue.ref(false)
  const catalog = useChannelCatalog(allowed, io.api)
  await catalog.reload()
  assert.equal(catalog.state.value, 'forbidden')
  assert.equal(io.calls.length, 0)
  allowed.value = true
  await catalog.reload()
  let release
  io.api.getConfigMetadata = () => new Promise(resolve => { release = resolve })
  const channel = catalog.channels.value[0]
  const pending = catalog.loadDefinition(channel)
  assert.equal(catalog.loadDefinition(channel), pending)
  allowed.value = false
  await catalog.reload()
  release(channelMetadata[channel.id])
  await assert.rejects(pending, /stale-metadata/)
  assert.deepEqual(catalog.channels.value, [])
})

const customChannel = { id: 'extension:custom', type: 'extension', provider: 'custom', name: '扩展通知 · 自定义服务', labelKey: '', group: 'integration', secretFields: [] }
const customDefinition = () => channelDefinition(customChannel, clone(extensionMetadata))

test('metadata preserves unknown fields, false/zero defaults, constraints and secret protection', () => {
  const definition = customDefinition()
  assert.equal(definition.fields.length, extensionMetadata.properties.length)
  assert.deepEqual(definition.secretFields, ['token'])
  assert.deepEqual(channelDefaults(definition), { enabled: false, priority: 0, retries: 0 })
  const draft = { id: 'generated', name: 'Generated', type: 'extension', provider: 'custom', configuration: { ...channelDefaults(definition), endpoint: 'https://example.test', token: 'actual-token', options: { nested: true } } }
  assert.deepEqual(validateChannelDraft(draft, undefined, definition), [])
  for (const [field, value] of [['enabled', 'false'], ['priority', 12], ['retries', 4], ['options', 'invalid-json']]) {
    const invalid = clone(draft)
    invalid.configuration[field] = value
    assert.equal(validateChannelDraft(invalid, undefined, definition).some(issue => issue.path === field && issue.key === 'invalidValue'), true)
  }
  const baseline = clone(draft)
  const editable = createChannelConfigDraft(baseline, definition)
  assert.equal(editable.configuration.token, 'actual-token')
  editable.configuration.endpoint = 'https://changed.example.test'
  assert.equal(channelConfigPayload(editable, baseline, definition).configuration.token, 'actual-token')
  const tokenType = definition.fields.find(field => field.key === 'token').property.valueType
  tokenType.expands = { ...tokenType.expands, maxLength: 6 }
  assert.deepEqual(validateChannelDraft(editable, baseline, definition), [])
  editable.configuration.token = 'replacement-token'
  assert.deepEqual(validateChannelDraft(editable, baseline, definition), [{ path: 'token', key: 'invalidValue' }])
  baseline.configuration.token = '******'
  const maskedDraft = createChannelConfigDraft(baseline, definition)
  assert.equal(maskedDraft.configuration.token, '')
  assert.equal(validateChannelDraft(maskedDraft, baseline, definition).some(issue => issue.path === 'token' && issue.key === 'secretRequired'), true)
  assert.throws(() => channelConfigPayload(maskedDraft, baseline, definition))
  const redactedRecord = { ...baseline, configuration: undefined }
  assert.equal(createChannelConfigDraft(redactedRecord, definition).configuration.token, '')
  const replacement = { ...draft, configuration: { ...draft.configuration, token: 'short' } }
  assert.deepEqual(validateChannelDraft(replacement, redactedRecord, definition), [])
})

test('WeChat keeps the original two credentials with old or extended metadata and preserves saved values', () => {
  const channel = notificationChannels.find(item => item.id === 'weixin:corpMessage')
  const originalMetadata = clone(channelMetadata[channel.id])
  originalMetadata.properties = originalMetadata.properties.filter(property => property.id !== 'agentId')
  const extendedMetadata = clone(originalMetadata)
  extendedMetadata.properties.push({ id: 'agentId', name: 'AgentId', description: 'Application ID', valueType: { type: 'string', expands: { required: true } } })
  for (const metadata of [originalMetadata, extendedMetadata]) {
    const definition = channelDefinition(channel, metadata)
    assert.deepEqual(definition.fields.map(field => field.key), ['corpId', 'corpSecret'])
    const help = channelHelp(channel, definition, key => locale[key] || key)
    assert.deepEqual(help.sections.map(section => section.id), ['corpId', 'corpSecret', 'weixinAgentId'])
    const fresh = { id: 'new-corp', name: 'WeChat', type: 'weixin', provider: 'corpMessage', configuration: { corpId: 'corp', corpSecret: 'new-secret' } }
    assert.deepEqual(validateChannelDraft(fresh, undefined, definition), [])
    assert.deepEqual(channelConfigPayload(fresh, undefined, definition).configuration, fresh.configuration)
    for (const legacy of [{}, { agentId: 'saved-agent', extension: { preserved: true } }]) {
      const baseline = { ...fresh, configuration: { ...fresh.configuration, ...legacy } }
      const draft = createChannelConfigDraft(baseline, definition)
      assert.equal(draft.configuration.corpSecret, 'new-secret')
      draft.configuration.corpId = 'updated-corp'
      assert.deepEqual(validateChannelDraft(draft, baseline, definition), [])
      assert.deepEqual(channelConfigPayload(draft, baseline, definition).configuration, { ...baseline.configuration, corpId: 'updated-corp' })
      draft.configuration.corpSecret = 'replacement-secret'
      assert.equal(channelConfigPayload(draft, baseline, definition).configuration.corpSecret, 'replacement-secret')
    }
  }
})

test('WeCom AgentId reads previous configurations and respects an explicitly cleared draft', () => {
  assert.equal(readWechatAgentId({ agentId: 1000002 }), '1000002')
  assert.equal(readWechatAgentId({ agentId: 1000002, alarmTemplateDefaults: { agentId: ' 8000001 ' } }), '8000001')
  assert.equal(readWechatAgentId({ agentId: 1000002, alarmTemplateDefaults: { agentId: '' } }), '')
  assert.equal(validWechatAgentId('8000001'), true)
  for (const invalid of ['', '0', '-1', '3.5', 'not-an-id']) assert.equal(validWechatAgentId(invalid), false)
})

test('backend additions remain visible alongside explicit channel test settings', () => {
  const known = notificationChannels.find(item => item.id === 'dingTalk:dingTalkMessage')
  const metadata = clone(channelMetadata[known.id])
  metadata.properties.push({ id: 'newSetting', name: '服务商新增字段', valueType: { type: 'string', expands: { required: true } } })
  const definition = channelDefinition(known, metadata)
  assert.deepEqual(definition.fields.map(item => item.key), ['appKey', 'appSecret', 'newSetting', 'agentId'])
  assert.deepEqual(definition.secretFields, ['appSecret'])
  assert.equal(definition.fields.some(item => item.key === 'agentId'), true)
  const fields = validateChannelDraft({ id: 'generated', name: 'Generated', type: known.type, provider: known.provider, configuration: { appKey: 'key', appSecret: 'secret', agentId: '1000002' } }, undefined, definition)
  assert.deepEqual(fields, [{ path: 'newSetting', key: 'required' }])
  const unknownProvider = { ...customChannel, id: 'sms:custom', type: 'sms' }
  assert.equal(channelDefinition(unknownProvider, extensionMetadata).fields.every(field => field.group === 'configuration'), true)
  const official = channelDefinition({ ...customChannel, id: 'weixin:officialMessage', type: 'weixin', provider: 'officialMessage' }, {
    properties: [{ id: 'secret', name: '开发者密码(AppSecret)', valueType: { type: 'string', expands: { required: true } } }],
  })
  assert.deepEqual(official.secretFields, ['secret'])
  const baseline = { id: 'official', name: 'Official', type: 'weixin', provider: 'officialMessage', configuration: { secret: 'saved-secret' } }
  const draft = createChannelConfigDraft(baseline, official)
  assert.equal(draft.configuration.secret, 'saved-secret')
  assert.equal(channelConfigPayload(draft, baseline, official).configuration.secret, 'saved-secret')
})

test('dynamic workspace supports first save, stable identity, drafts and safe metadata failure', async () => {
  const io = testApi([])
  const channels = vue.ref([customChannel, notificationChannels[0]])
  const perms = permissions()
  const options = { api: io.api, permissions: perms, channels, loadConfigs: io.api.queryAllConfigs,
    loadDefinition: async channel => channel.id === customChannel.id ? customDefinition() : channelDefinition(channel, channelMetadata[channel.id]) }
  const workspace = useChannelWorkspace(options)
  await workspace.activate(customChannel.id)
  const identity = workspace.entry.value.draft.id
  assert.equal(workspace.entry.value.draft.name, customChannel.name)
  assert.deepEqual(workspace.entry.value.draft.configuration, { enabled: false, priority: 0, retries: 0 })
  assert.equal(workspace.dirty.value, false)
  assert.equal(await workspace.save(), false)
  assert.deepEqual(workspace.entry.value.issues.map(item => item.path), ['endpoint', 'token'])
  workspace.changeField('endpoint', 'https://receiver.example.test')
  workspace.changeField('token', 'typed-secret')
  await workspace.activate('email:embedded')
  await workspace.activate(customChannel.id)
  assert.equal(workspace.entry.value.draft.id, identity)
  assert.equal(workspace.entry.value.draft.configuration.token, 'typed-secret')
  const create = io.api.createConfig
  io.api.createConfig = async () => { throw new Error('offline') }
  assert.equal(await workspace.save(), false)
  assert.equal(workspace.entry.value.draft.id, identity)
  io.api.createConfig = create
  assert.equal(await workspace.save(), true)
  assert.equal(io.records.get(identity).configuration.enabled, false)
  assert.equal(workspace.entry.value.draft.configuration.token, 'typed-secret')
  assert.equal(workspace.entry.value.isNew, false)
  workspace.createConfig()
  assert.equal(workspace.entry.value.draft.name, customChannel.name)
  assert.equal(workspace.entry.value.isNew, false)
  const secondId = workspace.entry.value.draft.id
  assert.equal(secondId, identity)
  workspace.changeField('endpoint', 'changed')
  workspace.resetDraft()
  assert.equal(workspace.entry.value.draft.id, secondId)
  assert.equal(workspace.dirty.value, false)
  perms.add.value = false
  assert.equal(await workspace.save(), false)
  workspace.clear()
  assert.equal(workspace.entry.value, undefined)
  options.loadDefinition = async () => { throw new Error('metadata unavailable') }
  await workspace.activate(customChannel.id)
  assert.equal(workspace.state.value, 'error')
  assert.equal(workspace.entry.value, undefined)
})

test('zero-field providers show a read-only draft until add permission is granted', async () => {
  const io = testApi([])
  const permissionsRef = permissions()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissionsRef, channels: vue.ref([customChannel]), loadDefinition: async () => channelDefinition(customChannel, { properties: [] }) })
  permissionsRef.add.value = false
  await workspace.activate(customChannel.id)
  assert.equal(workspace.state.value, 'empty')
  assert.equal(workspace.entry.value.isNew, true)
  assert.deepEqual(workspace.entry.value.draft.configuration, {})
  assert.equal(workspace.canEdit.value, false)
  assert.equal(await workspace.save(), false)
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 0)

  permissionsRef.add.value = true
  assert.equal(workspace.canEdit.value, true)
  assert.equal(workspace.dirty.value, false)
  assert.equal(await workspace.save(), true)
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 1)
})

test('dynamic navigation retains new provider IDs only when returned by the current backend', () => {
  const { normalizeNotificationNavigation, notificationQuery } = load(resolve(root, '../shared/navigation.ts'))
  const channels = [customChannel]
  const query = { channel: customChannel.id, configId: 'real-config', q: 'unrelated-filter' }
  assert.deepEqual(normalizeNotificationNavigation(query, channels), { channel: customChannel.id, configId: 'real-config' })
  assert.deepEqual(notificationQuery({ channel: customChannel.id }, query, channels), { channel: customChannel.id, q: 'unrelated-filter' })
  assert.equal(normalizeNotificationNavigation(query, []).channel, undefined)
  assert.equal(notificationQuery({ channel: customChannel.id }).channel, undefined)
})

test('SMTP presets and encryption retain custom properties and do not rewrite the legacy ssl flag', () => {
  const configuration = { ssl: true, properties: [{ name: 'mail.smtp.auth', value: 'true' }, { name: 'custom', value: 'keep', description: 'keep this' }] }
  const starttls = emailEncryptionProperties(configuration, 'starttls')
  assert.equal(emailEncryption({ ...configuration, properties: starttls }), 'starttls')
  assert.equal(starttls.find(item => item.name === 'mail.smtp.ssl.enable').value, 'false')
  assert.equal(starttls.find(item => item.name === 'mail.smtp.starttls.required').value, 'true')
  assert.deepEqual(starttls.find(item => item.name === 'custom'), configuration.properties[1])
  assert.equal(configuration.properties.length, 2)
  const none = emailEncryptionProperties({ ...configuration, properties: starttls }, 'none')
  assert.equal(emailEncryption({ ...configuration, properties: none }), 'none')
  const draft = { id: 'new', name: '邮件', type: 'email', provider: 'embedded', configuration: clone(configuration) }
  const entry = vue.reactive({ key: 'new', draft, isNew: true, snapshot: JSON.stringify(draft), issues: [], definition: channelDefinition(notificationChannels[0], channelMetadata['email:embedded']) })
  const editor = useChannelConfiguration({ entry, disabled: false }, (key, value) => { entry.draft.configuration[key] = value })
  assert.equal(editor.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:properties'), false)
  assert.equal(editor.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'email:encryption'), true)
  editor.setPreset('exchange')
  assert.equal(entry.draft.configuration.host, 'smtp.office365.com')
  assert.equal(entry.draft.configuration.port, 587)
  assert.equal(emailEncryption(entry.draft.configuration), 'starttls')
  editor.setPreset('other')
  assert.equal(editor.preset.value, 'other')
  assert.equal(entry.draft.configuration.host, 'smtp.office365.com')
})

test('SMTP brands combine personal, enterprise and regional delivery endpoints with localized labels', () => {
  const expected = {
    'smtp.qq.com': 'tencent', 'smtp.exmail.qq.com': 'tencent', 'gz-smtp.qcloudmail.com': 'tencent',
    'smtp.aliyun.com': 'aliyun', 'smtp.xc.aliyun.com': 'aliyun', 'smtpdm-eu-central-1.aliyuncs.com': 'aliyun',
    'smtp.163.com': 'netease', 'smtp.126.com': 'netease', 'smtp.yeah.net': 'netease', 'smtp.qiye.163.com': 'netease',
    'smtp.office365.com': 'exchange', 'smtp.partner.outlook.cn': 'exchange', 'smtp-mail.outlook.com': 'exchange', 'smtp.azurecomm.net': 'exchange',
    'smtp.gmail.com': 'other', 'smtp.mail.yahoo.com': 'other', 'smtp.mail.me.com': 'other', 'smtp.feishu.cn': 'other',
  }
  for (const [host, brand] of Object.entries(expected)) assert.equal(emailBrandForHost(host), brand, host)
  assert.equal(emailBrandForHost(' SMTP.QQ.COM '), 'tencent')
  assert.equal(emailBrandForHost('smtp.private.example.test'), 'other')
  assert.equal(new Set(emailSmtpEndpoints.map(item => item.host)).size, emailSmtpEndpoints.length)
  for (const lang of ['zh', 'en', 'ja']) {
    const messages = JSON.parse(readFileSync(resolve(moduleRoot, `locales/lang/${lang}.json`), 'utf8'))
    for (const endpoint of emailSmtpEndpoints) {
      assert.ok(messages[endpoint.labelKey], `${lang}: ${endpoint.host}`)
      assert.ok(!/^(pop|imap|mx)[.-]/.test(endpoint.host), endpoint.host)
    }
  }
})

test('opening and reselecting a known SMTP brand preserve exact saved values and cancellation restores them', async () => {
  const record = email()
  record.configuration.host = ' SMTP.QQ.COM '
  record.configuration.port = 2525
  const io = testApi([record])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition: async channel => channelDefinition(channel, channelMetadata[channel.id]) })
  await workspace.activate('email:embedded')
  const model = useChannelConfiguration(configurationProps(workspace), workspace.changeField)
  const initial = clone(workspace.entry.value.draft.configuration)
  assert.equal(model.preset.value, 'tencent')
  assert.equal(model.formGroups.value[0].fields[0].displayValue, 'messageNotification.channels.email.presets.tencent')
  workspace.startEditing()
  model.setPreset('tencent')
  assert.deepEqual(workspace.entry.value.draft.configuration, initial)
  model.setPreset('aliyun')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.qiye.aliyun.com')
  model.changeValue('config:host', 'smtpdm-eu-central-1.aliyuncs.com')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtpdm-eu-central-1.aliyuncs.com')
  assert.equal(workspace.entry.value.draft.configuration.port, 465)
  assert.equal(emailEncryption(workspace.entry.value.draft.configuration), 'ssl')
  workspace.resetDraft()
  assert.equal(model.preset.value, 'tencent')
  assert.equal(workspace.dirty.value, false)
  assert.equal(workspace.entry.value.draft.configuration.host, record.configuration.host)
  assert.equal(workspace.entry.value.draft.configuration.port, 2525)
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
})

test('Other filters branded endpoints, keeps the current address and never applies defaults while typing', async () => {
  const record = email()
  record.configuration.host = 'smtp.office365.com'
  record.configuration.port = 2525
  const io = testApi([record])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition: async channel => channelDefinition(channel, channelMetadata[channel.id]) })
  await workspace.activate('email:embedded')
  workspace.startEditing()
  const model = useChannelConfiguration(configurationProps(workspace), workspace.changeField)
  model.setPreset('other')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.office365.com')
  assert.deepEqual(model.smtpOptions.value.map(item => item.value), ['smtp.gmail.com', 'smtp.mail.yahoo.com', 'smtp.mail.me.com', 'smtp.feishu.cn'])
  const properties = clone(workspace.entry.value.draft.configuration.properties)
  model.changeValue('config:host', 'smtp.qq.com')
  assert.equal(model.preset.value, 'other')
  assert.equal(workspace.entry.value.draft.configuration.port, 2525)
  assert.deepEqual(workspace.entry.value.draft.configuration.properties, properties)
  model.changeValue('config:host', 'smtp.private.example.test')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.private.example.test')
  model.selectSmtpHost('smtp.mail.me.com')
  assert.equal(workspace.entry.value.draft.configuration.port, 587)
  assert.equal(emailEncryption(workspace.entry.value.draft.configuration), 'starttls')
  assert.equal(workspace.entry.value.draft.configuration.properties.find(item => item.name === 'mail.smtp.auth').value, 'true')
  model.selectSmtpHost('smtp.qq.com')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.mail.me.com')
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
  workspace.resetDraft()
  assert.equal(model.preset.value, 'exchange')
})

test('an initially unknown SMTP host remains in Other when a known brand address is typed', async () => {
  const io = testApi()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition: async channel => channelDefinition(channel, channelMetadata[channel.id]) })
  await workspace.activate('email:embedded')
  workspace.startEditing()
  const model = useChannelConfiguration(configurationProps(workspace), workspace.changeField)
  const port = workspace.entry.value.draft.configuration.port
  model.changeValue('config:host', 'smtp.qq.com')
  assert.equal(model.preset.value, 'other')
  assert.equal(workspace.entry.value.draft.configuration.port, port)
  assert.equal(await workspace.save(), true)
  assert.equal(model.preset.value, 'tencent')
  assert.equal(io.records.get('smtp-real').configuration.password, 'saved-password')
  assert.equal(Object.hasOwn(io.records.get('smtp-real').configuration, 'brand'), false)
})

test('SMTP selections obey busy and disabled locks and move provider hints to the document', async () => {
  const io = testApi()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition: async channel => channelDefinition(channel, channelMetadata[channel.id]) })
  await workspace.activate('email:embedded')
  const props = vue.reactive({ ...configurationProps(workspace), busy: false })
  const model = useChannelConfiguration(props, workspace.changeField)
  const initial = clone(workspace.entry.value.draft.configuration)

  for (const flag of ['busy', 'disabled']) {
    props[flag] = true
    model.setPreset('exchange')
    model.changeValue('config:host', 'smtp.custom.test')
    model.selectSmtpHost('smtp.gmail.com')
    model.changeValue('email:encryption', 'ssl')
    assert.deepEqual(workspace.entry.value.draft.configuration, initial)
    props[flag] = false
  }
  model.setPreset('exchange')
  model.changeValue('config:host', 'smtp.qq.com')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.office365.com')
  model.changeValue('config:host', 'smtp-mail.outlook.com')
  const hostField = model.formGroups.value.flatMap(group => group.fields).find(field => field.key === 'config:host')
  assert.equal(hostField.hint, undefined)
  const help = channelHelp(workspace.channel.value, workspace.entry.value.definition, key => key, {
    configuration: workspace.entry.value.draft.configuration,
  })
  assert.ok(help.sections.find(section => section.id === 'host').blocks.some(block => block.text === 'messageNotification.channels.email.outlookAuthentication'))
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
})

test('first configuration renders business fields without identity inputs and preserves typed select values', () => {
  const definition = customDefinition()
  const draft = { id: 'generated', name: 'Generated', type: customChannel.type, provider: customChannel.provider, configuration: channelDefaults(definition) }
  const entry = vue.reactive({ key: 'new', draft, isNew: true, snapshot: JSON.stringify(draft), issues: [], definition })
  const editor = useChannelConfiguration({ entry, disabled: false }, (key, value) => { entry.draft.configuration[key] = value })
  const enabled = definition.fields.find(field => field.key === 'enabled')
  assert.deepEqual(editor.numberBounds({ key: 'port', property: { valueType: { type: 'int', min: 0, max: 100000 } } }), { min: 0, max: 100000 })
  assert.equal(editor.selectedValue(enabled), 1)
  editor.setSelectedValue(enabled, 0)
  assert.equal(entry.draft.configuration.enabled, true)
  editor.setSelectedValue(enabled, 1)
  assert.equal(entry.draft.configuration.enabled, false)
  const app = mount(ChannelConfiguration, { entry, disabled: true })
  const nodes = [...walk(app._instance.subTree)]
  assert.equal(nodes.some(node => node.props?.['aria-label'] === 'messageNotification.channels.fields.id'), false)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === 'messageNotification.channels.fields.name'), false)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '服务地址'), true)
  assert.equal(nodes.some(node => node.type?.name === 'a-input-password' && node.props['aria-label'] === '访问凭据'), true)
  app.unmount()
})

test('inline saves merge only their fields and preserve unrelated drafts, extensions and credentials', async () => {
  const io = testApi()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  workspace.changeField('name', 'unsaved name', true)
  workspace.changeField('sender', 'unsaved@example.test')
  workspace.changeField('host', 'inline.example.test')
  assert.equal(await workspace.saveFields([{ key: 'host', value: 'inline.example.test' }], 'host'), true)
  const saved = io.records.get('smtp-real')
  assert.equal(saved.configuration.host, 'inline.example.test')
  assert.equal(saved.name, 'smtp-real')
  assert.equal(saved.configuration.sender, undefined)
  assert.equal(saved.configuration.password, 'saved-password')
  assert.deepEqual(saved.configuration.preservedExtension, { value: 1 })
  assert.equal(workspace.entry.value.draft.name, 'unsaved name')
  assert.equal(workspace.entry.value.draft.configuration.sender, 'unsaved@example.test')
  assert.equal(workspace.dirty.value, true)
  assert.equal(JSON.parse(workspace.entry.value.snapshot).configuration.host, 'inline.example.test')
  assert.equal(workspace.entry.value.draft.configuration.password, 'saved-password')
})

test('inline validation and failed writes retain input; refresh retry after a successful write is read-only', async () => {
  const io = testApi()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  workspace.changeField('host', '')
  assert.equal(await workspace.saveFields([{ key: 'host', value: '' }], 'host'), false)
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
  workspace.changeField('host', 'changed.example.test')
  const update = io.api.updateConfig
  io.api.updateConfig = async () => { throw new Error('offline') }
  assert.equal(await workspace.saveFields([{ key: 'host', value: 'changed.example.test' }], 'host'), false)
  assert.equal(workspace.entry.value.draft.configuration.host, 'changed.example.test')
  assert.equal(workspace.entry.value.baseline.configuration.host, 'smtp.example.org')
  assert.equal(workspace.entry.value.fieldFailures.host, 'error')
  io.api.updateConfig = update
  const query = io.api.queryConfigs
  io.api.queryConfigs = async () => { throw new Error('read failure') }
  assert.equal(await workspace.saveFields([{ key: 'host', value: 'changed.example.test' }], 'host'), true)
  assert.equal(workspace.entry.value.refreshFailure, 'error')
  assert.equal(workspace.dirty.value, false)
  io.api.queryConfigs = query
  await workspace.refreshSaved()
  assert.equal(workspace.entry.value.refreshFailure, undefined)
  assert.equal(io.calls.filter(([method]) => method === 'updateConfig').length, 1)
})

test('inline pending writes lock selection and duplicates, and permission loss prevents late data restoration', async () => {
  const io = testApi([email('one'), email('two')])
  const perms = permissions()
  const workspace = useChannelWorkspace({ api: io.api, permissions: perms })
  await workspace.activate('email:embedded')
  let resolveWrite
  let count = 0
  io.api.updateConfig = () => { count++; return new Promise(resolve => { resolveWrite = resolve }) }
  workspace.changeField('host', 'changed.example.test')
  const pending = workspace.saveFields([{ key: 'host', value: 'changed.example.test' }], 'host')
  await workspace.selectConfig('two')
  assert.equal(workspace.selectedConfigId.value, 'one')
  assert.equal(await workspace.saveFields([{ key: 'host', value: 'duplicate' }], 'host'), false)
  perms.query.value = false
  workspace.clear()
  resolveWrite()
  await pending
  assert.equal(count, 1)
  assert.equal(workspace.entry.value, undefined)
  assert.equal(workspace.state.value, 'forbidden')
})

test('whole-form email edits keep coupled draft values, custom ports and extra SMTP properties until save or cancel', async () => {
  const record = email()
  record.configuration.port = 465
  record.configuration.properties.push({ name: 'mail.smtp.ssl.enable', value: 'true' }, { name: 'mail.smtp.timeout', value: '9000' })
  const io = testApi([record])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition: async channel => channelDefinition(channel, channelMetadata[channel.id]) })
  await workspace.activate('email:embedded')
  const props = configurationProps(workspace)
  const model = useChannelConfiguration(props, workspace.changeField)
  assert.equal(model.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:properties'), false)
  workspace.startEditing()
  assert.equal(model.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:properties'), false)
  model.changeValue('email:encryption', 'starttls')
  assert.equal(workspace.entry.value.draft.configuration.port, 587)
  workspace.changeField('port', 2525)
  model.changeValue('email:encryption', 'ssl')
  assert.equal(workspace.entry.value.draft.configuration.port, 2525)
  assert.equal(io.calls.filter(([method]) => method === 'updateConfig').length, 0)
  assert.equal(await workspace.save(), true)
  assert.equal(io.records.get(record.id).configuration.port, 2525)
  assert.equal(io.records.get(record.id).configuration.properties.find(item => item.name === 'mail.smtp.timeout').value, '9000')
  workspace.startEditing()
  model.changeValue('email:preset', 'exchange')
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.office365.com')
  assert.equal(workspace.entry.value.draft.configuration.port, 587)
  assert.equal(emailEncryption(workspace.entry.value.draft.configuration), 'starttls')
  workspace.resetDraft()
  assert.equal(workspace.entry.value.draft.configuration.host, 'smtp.example.org')
  assert.equal(workspace.entry.value.draft.configuration.port, 2525)
  assert.equal(workspace.dirty.value, false)
  assert.equal(io.calls.filter(([method]) => method === 'updateConfig').length, 1)
})

test('creation and deletion responses do not restore workspace data after permission loss', async () => {
  for (const operation of ['createConfig', 'deleteConfig']) {
    const io = testApi(operation === 'createConfig' ? [] : [email()])
    const perms = permissions()
    const workspace = useChannelWorkspace({ api: io.api, permissions: perms })
    await workspace.activate('email:embedded')
    if (operation === 'createConfig') {
      workspace.changeField('host', 'fixture.example.test')
      workspace.changeField('port', 465)
    }
    let finish
    io.api[operation] = () => new Promise(resolve => { finish = resolve })
    const pending = operation === 'createConfig' ? workspace.save() : workspace.deleteConfig()
    assert.equal(workspace.busy.value, true)
    perms.query.value = false
    workspace.clear()
    finish()
    assert.equal(await pending, true)
    assert.equal(workspace.entry.value, undefined)
    assert.equal(workspace.selectedConfigId.value, undefined)
    assert.equal(workspace.state.value, 'forbidden')
    assert.deepEqual(workspace.configs.value, [])
  }
})

test('inline password updates show the saved replacement and unknown metadata false/zero values retain their meaning', async () => {
  const io = testApi()
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  workspace.changeField('password', 'replacement')
  assert.equal(await workspace.saveFields([{ key: 'password', value: 'replacement' }], 'password'), true)
  assert.equal(io.records.get('smtp-real').configuration.password, 'replacement')
  assert.equal(workspace.entry.value.draft.configuration.password, 'replacement')
  const custom = { id: 'custom', name: 'Custom', type: 'extension', provider: 'custom', configuration: { endpoint: 'https://receiver.example.test', token: 'saved-token', enabled: true, priority: 2, retries: 1 } }
  const customIO = testApi([custom])
  const extension = useChannelWorkspace({ api: customIO.api, permissions: permissions(), channels: vue.ref([customChannel]), loadDefinition: async () => customDefinition() })
  await extension.activate(customChannel.id)
  extension.startEditing()
  const props = configurationProps(extension)
  const model = useChannelConfiguration(props, extension.changeField)
  for (const [key, value] of [['config:enabled', 1], ['config:priority', 0]]) {
    model.changeValue(key, value)
  }
  assert.equal(await extension.save(), true)
  assert.equal(customIO.calls.filter(([method]) => method === 'updateConfig').length, 1)
  assert.equal(customIO.records.get('custom').configuration.enabled, false)
  assert.equal(customIO.records.get('custom').configuration.priority, 0)
  assert.equal(customIO.records.get('custom').configuration.token, 'saved-token')
})


test('legacy SMS can correct defaults without a region until credentials change', async () => {
  const record = sms()
  record.configuration.messageTemplateDefaults = { code: 'SMS_TYPO', signName: 'Saved' }
  const io = testApi([record])
  const loadDefinition = async channel => channelDefinition(channel, channelMetadata[channel.id])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition })
  await workspace.activate('sms:aliyunSms')
  const editor = useChannelConfiguration(configurationProps(workspace), workspace.changeField)
  const region = () => editor.formGroups.value.flatMap(group => group.fields).find(field => field.key === 'config:regionId')
  assert.equal(region().required, false)
  workspace.changeField('messageTemplateDefaults', { code: 'SMS_CORRECT', signName: 'Saved' })
  assert.equal(await workspace.save(), true)
  const saved = io.records.get(record.id).configuration
  assert.deepEqual(saved, { ...record.configuration, messageTemplateDefaults: { code: 'SMS_CORRECT', signName: 'Saved' } })
  workspace.changeField('secret', 'replacement')
  assert.equal(region().required, true)
  assert.equal(await workspace.save(), false)
  assert.deepEqual(workspace.entry.value.issues.map(issue => issue.path), ['regionId'])
})

for (const [channelId, testTemplate] of [
  ['sms:aliyunSms', { signName: 'Saved', code: 'SMS_SAVED', parameters: [{ name: 'code', value: '123456' }] }],
  ['voice:aliyun', { templateType: 'tts', templateCode: 'TTS_SAVED', parameters: [{ name: 'name', value: '测试' }] }],
]) test(`${channelId} hides test settings in every form mode and preserves them when saving credentials`, async () => {
  const [type, provider] = channelId.split(':')
  const record = { ...sms(), id: `${type}-real`, type, provider }
  record.configuration.testTemplate = testTemplate
  const loadDefinition = async channel => channelDefinition(channel, { ...channelMetadata[channel.id], properties: [
    ...channelMetadata[channel.id].properties, { id: 'testTemplate', name: 'testTemplate', valueType: { type: 'object' } },
  ] })
  const io = testApi([record])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), loadDefinition })
  await workspace.activate(channelId)
  const editor = useChannelConfiguration(configurationProps(workspace), workspace.changeField)
  for (const edit of [false, true]) {
    if (edit) workspace.startEditing()
    assert.equal(editor.formGroups.value.some(group => group.key === 'test'), false)
    assert.equal(editor.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:testTemplate'), false)
  }
  editor.changeValue('config:accessKeyId', 'updated-key')
  if (type === 'sms') {
    assert.equal(await workspace.save(), false)
    assert.deepEqual(workspace.entry.value.issues.map(issue => issue.path), ['regionId'])
    editor.changeValue('config:regionId', 0)
  }
  assert.equal(await workspace.save(), true)
  assert.deepEqual(io.records.get(record.id).configuration.testTemplate, record.configuration.testTemplate)
  assert.equal(io.records.get(record.id).configuration.secret, 'saved-secret')
  assert.equal(io.calls.filter(([method]) => method === 'updateConfig').length, 1)
  const fresh = useChannelWorkspace({ api: testApi([]).api, permissions: permissions(), loadDefinition })
  await fresh.activate(channelId)
  const newForm = useChannelConfiguration(configurationProps(fresh), fresh.changeField)
  assert.equal(newForm.formGroups.value.some(group => group.key === 'test'), false)
  assert.equal(newForm.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:testTemplate'), false)
})

test('empty robots require Add, retain explicit drafts across channels and return to empty after deletion', async () => {
  const io = testApi([email()])
  const perms = permissions()
  const workspace = useChannelWorkspace({ api: io.api, permissions: perms })
  await workspace.activate('dingTalk:dingTalkRobotWebHook')
  assert.equal(workspace.state.value, 'empty')
  assert.equal(workspace.entry.value, undefined)
  assert.equal(workspace.hasUnsavedChanges.value, false)
  perms.add.value = false
  workspace.createConfig()
  assert.equal(workspace.entry.value, undefined)
  perms.add.value = true
  workspace.createConfig()
  const id = workspace.entry.value.draft.id
  assert.equal(workspace.entry.value.isNew, true)
  workspace.changeField('url', 'https://fixture.example.test/new-robot')
  await workspace.activate('email:embedded')
  await workspace.activate('dingTalk:dingTalkRobotWebHook')
  assert.equal(workspace.entry.value.draft.id, id)
  assert.equal(workspace.entry.value.draft.configuration.url, 'https://fixture.example.test/new-robot')
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 0)
  assert.equal(await workspace.save(), true)
  assert.equal(workspace.selectedConfigId.value, id)
  assert.equal(await workspace.deleteConfig(), true)
  assert.equal(workspace.state.value, 'empty')
  assert.equal(workspace.entry.value, undefined)
  assert.equal(workspace.hasUnsavedChanges.value, false)
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 1)
})

test('robots allow a second configuration and single-config providers retain their limit', async () => {
  const io = testApi([email(), robot()])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), channelName: () => '群机器人' })
  await workspace.activate('email:embedded')
  assert.equal(workspace.multipleConfigurations.value, false)
  workspace.createConfig()
  assert.equal(workspace.entry.value.draft.id, 'smtp-real')
  assert.equal(workspace.entry.value.isNew, false)
  await workspace.activate('dingTalk:dingTalkRobotWebHook')
  assert.equal(workspace.multipleConfigurations.value, true)
  workspace.createConfig()
  assert.equal(workspace.entry.value.isNew, true)
  assert.equal(workspace.entry.value.draft.name, '群机器人 (2)')
  const id = workspace.entry.value.draft.id
  workspace.changeField('url', 'https://fixture.example.test/second-robot')
  workspace.resetDraft()
  assert.equal(workspace.entry.value.draft.id, id)
  workspace.changeField('url', 'https://fixture.example.test/second-robot')
  assert.equal(await workspace.save(), true)
  assert.equal(workspace.configs.value.length, 2)
  await workspace.selectConfig('robot-real')
  assert.equal(workspace.selectedConfigId.value, 'robot-real')
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 1)
})

test('Webhook waits for explicit creation and stores a second config under its own ID', async () => {
  const io = testApi([])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions(), channelName: () => 'Webhook' })
  await workspace.activate('webhook:http')
  assert.equal(workspace.multipleConfigurations.value, true)
  assert.equal(workspace.entry.value, undefined)
  workspace.createConfig()
  assert.equal(workspace.entry.value.isNew, true)
  workspace.changeField('url', 'https://fixture.example.test/alarms')
  assert.equal(await workspace.save(), true)
  const firstId = workspace.selectedConfigId.value
  workspace.createConfig()
  assert.equal(workspace.entry.value.draft.name, 'Webhook (2)')
  workspace.changeField('url', 'https://fixture.example.test/scenes')
  assert.equal(await workspace.save(), true)
  const secondId = workspace.selectedConfigId.value
  assert.notEqual(firstId, secondId)
  await workspace.selectConfig(firstId)
  assert.equal(workspace.entry.value.draft.configuration.url, 'https://fixture.example.test/alarms')
  await workspace.selectConfig(secondId)
  assert.equal(workspace.entry.value.draft.configuration.url, 'https://fixture.example.test/scenes')
  assert.equal(io.calls.filter(([method]) => method === 'createConfig').length, 2)
})

const { builtinEmailTemplates, builtinEmailContext } = load(resolve(root, '../shared/builtinEmailTemplates.ts'))
const { previewTemplateText, createTemplateDraft, buildTemplatePayload } = load(resolve(root, '../Templates/model.ts'))
const { useTemplateEditor } = load(resolve(root, '../Templates/hooks/useTemplateEditor.ts'))
const translateBuiltin = (key, args) => args ? `${key}:${JSON.stringify(args)}` : key
const flushEmail = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
const emailContext = () => ({ configId: 'smtp-real', permitted: () => true, clean: () => true })
function emailApi() {
  const calls = []
  return { calls, getCurrentEmail: async () => 'me@example.test', sendInline: async (...args) => { calls.push(clone(args)) } }
}


test('template editor consumes the same built-in definitions without persisting samples or changing recipients', () => {
  const definition = builtinEmailTemplates(translateBuiltin).find(item => item.key === 'scene')
  const draft = vue.reactive(createTemplateDraft({ id: '', name: '', type: 'email', provider: 'embedded', configId: 'smtp-real', template: { sendTo: ['business@example.test'] } }))
  const props = { draft, configs: [], configState: 'ready', existing: false }
  const scope = vue.effectScope()
  const editor = scope.run(() => useTemplateEditor(props, () => {}))
  editor.selectBuiltin('scene')
  const payload = buildTemplatePayload(draft)
  assert.equal(draft.builtinKey, 'scene')
  assert.equal(draft.text, definition.payload.template.text)
  assert.equal(payload.template.subject, definition.payload.template.subject)
  assert.equal(payload.template.text, definition.payload.template.text.replaceAll('\n', '<br>'))
  assert.deepEqual(payload.template.sendTo, ['business@example.test'])
  assert.equal(payload.configId, 'smtp-real')
  assert.equal(payload.context, undefined)
  assert.equal(payload.builtinKey, undefined)
  assert.equal(payload.variableDefinitions.some(item => item.defaultValue !== undefined), false)
  props.existing = true
  editor.selectBuiltin('alarm-device')
  assert.equal(draft.builtinKey, 'scene')
  scope.stop()
})



const robotChannelId = 'dingTalk:dingTalkRobotWebHook'
const robotWithSecret = (id, secret) => ({ ...robot(id), configuration: { ...robot(id).configuration, secret, extension: 'keep' } })
function signingWorkspace(io, perms = permissions()) {
  return useChannelWorkspace({ api: io.api, permissions: perms,
    loadDefinition: async channel => channelDefinition(channel, await io.api.getConfigMetadata(channel.type, channel.provider)) })
}
function robotEditor(workspace, perms = permissions()) {
  // The page unmounts its editor while no record is selected; keep the last mounted props in this hook test.
  let mountedEntry = workspace.entry.value
  const props = vue.reactive({
    get entry() { return mountedEntry = workspace.entry.value ?? mountedEntry },
    get disabled() { return !perms.update.value },
    get busy() { return workspace.busy.value },
    submit: workspace.saveFields,
  })
  return useChannelConfiguration(props, workspace.changeField)
}

test('robot signing controls stay hidden with both current and legacy backend metadata', async () => {
  const channel = notificationChannels.find(channel => channel.id === robotChannelId)
  const definition = channelDefinition(channel, channelMetadata[robotChannelId])
  assert.equal(definition.fields.find(field => field.key === 'secret').kind, 'secret')
  assert.deepEqual(definition.optionalSecretFields, ['secret'])
  for (const legacy of [false, true]) {
    const io = testApi([robotWithSecret('one', 'SECone')])
    if (legacy) io.api.getConfigMetadata = async () => ({ properties: channelMetadata[robotChannelId].properties.filter(field => field.id !== 'secret') })
    const workspace = signingWorkspace(io)
    await workspace.activate(robotChannelId)
    const editor = robotEditor(workspace)
    assert.equal(editor.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:secret'), false)
    assert.equal(editor.canClearSigningSecret.value, false)
    const hiddenSecret = workspace.entry.value.draft.configuration.secret
    editor.changeValue('config:secret', 'replacement')
    assert.equal(workspace.entry.value.draft.configuration.secret, hiddenSecret)
    editor.requestClearSigningSecret()
    await editor.clearSigningSecret()
    assert.equal(editor.clearSecretOpen.value, false)
    assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
    workspace.startEditing()
    editor.changeValue('config:url', 'https://fixture.example.test/changed')
    assert.equal(await workspace.save(), true)
    assert.equal(io.records.get('one').configuration.secret, 'SECone')
  }
})


test('new robots can omit the optional signing key and old robots can edit or add one', async () => {
  const io = testApi([])
  const workspace = signingWorkspace(io)
  await workspace.activate(robotChannelId)
  workspace.createConfig()
  workspace.changeField('url', 'https://fixture.example.test/new')
  assert.equal(await workspace.save(), true)
  const id = workspace.selectedConfigId.value
  assert.equal(Object.hasOwn(io.records.get(id).configuration, 'secret'), false)
  assert.equal(await workspace.saveFields([{ key: 'url', value: 'https://fixture.example.test/edited' }], 'url'), true)
  assert.equal(await workspace.saveFields([{ key: 'secret', value: 'SECadded' }], 'secret'), true)
  assert.equal(io.records.get(id).configuration.secret, 'SECadded')
  assert.equal(await workspace.saveFields([{ key: 'secret', value: 'SECreplaced' }], 'secret'), true)
  assert.equal(io.records.get(id).configuration.secret, 'SECreplaced')
  assert.equal(await workspace.saveFields([{ key: 'secret', value: '' }], 'secret'), true)
  assert.equal(io.records.get(id).configuration.secret, 'SECreplaced')
  assert.equal(await workspace.saveFields([{ key: 'url', value: 'https://fixture.example.test/retained' }], 'url'), true)
  assert.equal(io.records.get(id).configuration.secret, 'SECreplaced')
  assert.equal(workspace.entry.value.draft.configuration.secret, '')
})

test('explicit signing-key clear preserves saved state on failure, unrelated drafts and other robot credentials', async () => {
  const io = testApi([robotWithSecret('one', 'SECone'), robotWithSecret('two', 'SECtwo')])
  const workspace = signingWorkspace(io)
  await workspace.activate(robotChannelId, 'one')
  workspace.changeField('name', 'unsaved name', true)
  const snapshot = workspace.entry.value.snapshot
  const update = io.api.updateConfig
  io.api.updateConfig = async () => { throw new Error('offline') }
  const clear = [{ key: 'secret', value: '', clearSecret: true }]
  assert.equal(await workspace.saveFields(clear, 'secret'), false)
  assert.equal(workspace.entry.value.baseline.configuration.secret, 'SECone')
  assert.equal(workspace.entry.value.snapshot, snapshot)
  assert.equal(io.records.get('one').configuration.secret, 'SECone')
  io.api.updateConfig = update
  assert.equal(await workspace.saveFields(clear, 'secret'), true)
  assert.deepEqual(io.records.get('one').configuration, { url: robot().configuration.url, secret: '', extension: 'keep' })
  assert.equal(io.records.get('one').name, '群机器人')
  assert.equal(workspace.entry.value.draft.name, 'unsaved name')
  assert.equal(workspace.entry.value.baseline.configuration.secret, '')
  const payload = io.calls.filter(([method]) => method === 'updateConfig').at(-1)[1]
  assert.equal(JSON.stringify(payload).includes('clearSecret'), false)
  await workspace.selectConfig('two')
  assert.equal(workspace.entry.value.draft.configuration.secret, '')
  assert.equal(await workspace.saveFields([{ key: 'url', value: 'https://fixture.example.test/two' }], 'url'), true)
  assert.equal(io.records.get('two').configuration.secret, 'SECtwo')
  assert.equal(io.records.get('one').configuration.secret, '')
  await workspace.selectConfig('one')
  assert.equal(robotEditor(workspace).canClearSigningSecret.value, false)
})

test('masked signing key blocks ordinary updates until replacement or explicit clearing', async () => {
  for (const mode of ['replace', 'clear']) {
    const io = testApi([robotWithSecret('one', '********')])
    const workspace = signingWorkspace(io)
    await workspace.activate(robotChannelId)
    assert.equal(await workspace.saveFields([{ key: 'url', value: 'https://fixture.example.test/changed' }], 'url'), false)
    assert.equal(workspace.entry.value.issues.some(issue => issue.path === 'secret' && issue.key === 'secretRequired'), true)
    assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
    assert.equal(robotEditor(workspace).canClearSigningSecret.value, false)
    assert.equal(await workspace.saveFields([{ key: 'secret', value: mode === 'clear' ? '' : 'SECreentered', clearSecret: mode === 'clear' }], 'secret'), true)
    assert.equal(io.records.get('one').configuration.secret, mode === 'clear' ? '' : 'SECreentered')
  }
})

test('hidden signing clear cannot write after switching configurations or permissions', async () => {
  const io = testApi([robotWithSecret('one', 'SECone'), robotWithSecret('two', 'SECtwo')])
  const perms = permissions()
  const workspace = signingWorkspace(io, perms)
  await workspace.activate(robotChannelId, 'one')
  const editor = robotEditor(workspace, perms)
  for (const id of ['one', 'two']) {
    await workspace.selectConfig(id)
    for (const allowed of [true, false]) {
      perms.update.value = allowed
      await vue.nextTick()
      editor.requestClearSigningSecret()
      await editor.clearSigningSecret()
      assert.equal(editor.canClearSigningSecret.value, false)
      assert.equal(editor.clearSecretOpen.value, false)
    }
  }
  assert.equal(io.calls.some(([method]) => method === 'updateConfig'), false)
  assert.equal(io.records.get('one').configuration.secret, 'SECone')
  assert.equal(io.records.get('two').configuration.secret, 'SECtwo')
})


test('new robots hide signing while email and SMS retain their credential editors', async () => {
  const io = testApi([])
  const workspace = signingWorkspace(io)
  await workspace.activate(robotChannelId)
  workspace.createConfig()
  const editor = robotEditor(workspace)
  assert.equal(editor.formGroups.value.flatMap(group => group.fields).some(field => field.key === 'config:secret'), false)
  assert.equal(editor.canClearSigningSecret.value, false)
  workspace.changeField('url', 'https://fixture.example.test/new')
  assert.equal(await workspace.save(), true)
  assert.equal(Object.hasOwn(io.records.get(workspace.selectedConfigId.value).configuration, 'secret'), false)
  for (const [record, key] of [[email(), 'password'], [sms(), 'secret']]) {
    const other = signingWorkspace(testApi([record]))
    await other.activate(`${record.type}:${record.provider}`)
    assert.equal(robotEditor(other).formGroups.value.flatMap(group => group.fields).some(field => field.key === `config:${key}`), true)
  }
})


function robotDialogFixture(records, navigate) {
  const io = testApi(records)
  const perms = permissions()
  const pending = vue.ref(false)
  const workspace = useChannelWorkspace({ api: io.api, permissions: perms, navigate })
  const blocked = vue.computed(() => pending.value || workspace.busy.value)
  const actions = []
  pageContext = { messages: [] }
  let dialog
  const app = mount(vue.defineComponent({ setup() {
    dialog = useChannelConfigurations({ workspace, permissions: perms, blocked, pending,
      test: () => actions.push(['test', workspace.entry.value.baseline.id]),
      fillTemplates: async id => { actions.push(['fill', id, workspace.entry.value.baseline.id]) },
    })
    return () => null
  } }))
  return { io, workspace, dialog, perms, pending, actions, dispose() { app.unmount(); pageContext = undefined } }
}

test('configuration rows show the full Webhook address and redact robot credentials', () => {
  assert.equal(configurationAddress('https://user:password@oapi.dingtalk.com/robot/send?access_token=secret-1234&sign=signature#private', true),
    'https://oapi.dingtalk.com/robot/send?access_token=…1234&sign=…')
  assert.equal(configurationAddress('https://oapi.dingtalk.com/robot/send?access_token=1234', true), 'https://oapi.dingtalk.com/robot/send?access_token=…')
  assert.equal(configurationAddress('https://oapi.dingtalk.com/robot/send?access_token=********1234', true), 'https://oapi.dingtalk.com/robot/send?access_token=…')
  const webhook = 'https://user:password@fixture.example.test:8080/private-path?key=token%2Fvalue#fragment'
  assert.equal(configurationAddress(` ${webhook} `, false), webhook)
  assert.equal(configurationAddress('invalid secret URL', true), '••••••••')
  assert.equal(configurationAddress('javascript:secret', false), '••••••••')
  assert.equal(configurationAddress(undefined, true), '')
})

test('Telegram configuration rows identify the Bot token without exposing the secret or template Chat ID', async () => {
  assert.equal(configurationBotToken(' 123456:fixture_token '), '123456:••••••••oken')
  assert.equal(configurationBotToken('123456:1234'), '123456:••••••••')
  assert.equal(configurationBotToken('********1234'), '••••••••')
  assert.equal(configurationBotToken('123456:********1234'), '••••••••')
  assert.equal(configurationBotToken('invalid-token'), '••••••••')
  assert.equal(configurationBotToken(undefined), '')
  assert.equal(configurationBotToken(' '), '')
  const saved = telegram('telegram-one')
  const withoutDefaults = { ...telegram('telegram-two'), configuration: { botToken: '654321:another_fixture' } }
  const f = robotDialogFixture([saved, withoutDefaults])
  try {
    await f.workspace.activate('telegram:bot')
    assert.deepEqual(f.dialog.rows.value.map(row => row.address), ['123456:••••••••oken', '654321:••••••••ture'])
    const rendered = JSON.stringify(f.dialog.rows.value)
    assert.equal(rendered.includes(saved.configuration.botToken), false)
    assert.equal(rendered.includes(saved.configuration.messageTemplateDefaults.chatId), false)
    assert.equal(f.io.records.get(saved.id).configuration.botToken, saved.configuration.botToken)
    assert.equal(f.io.calls.some(([method]) => ['createConfig', 'updateConfig'].includes(method)), false)
  } finally {
    f.dispose()
  }
})

test('canceling a new robot dialog removes its draft and reopening creates a fresh identity', async () => {
  const f = robotDialogFixture([])
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook')
    f.dialog.add()
    const id = f.workspace.entry.value.draft.id
    assert.equal(f.dialog.modal.value.open, true)
    f.dialog.change('name', 'Unsaved group')
    f.dialog.change('url', 'https://oapi.dingtalk.com/robot/send?access_token=cancelled')
    f.dialog.close()
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.workspace.entry.value, undefined)
    assert.equal(f.workspace.hasUnsavedChanges.value, false)
    f.dialog.add()
    assert.notEqual(f.workspace.entry.value.draft.id, id)
    assert.notEqual(f.dialog.modal.value.name, 'Unsaved group')
    assert.equal(f.dialog.modal.value.url, '')
    assert.equal(f.io.calls.some(([method]) => method === 'createConfig'), false)
  } finally { f.dispose() }
})

test('robot editing loads the selected URL and preserves the hidden signing key', async () => {
  const first = robot('first'), second = robot('second')
  first.configuration.url = 'https://fixture.example.test/robot?access_token=first-token'
  second.configuration.url = 'https://fixture.example.test/robot?access_token=second-token'
  first.configuration.secret = 'SEC-first'
  second.configuration.secret = 'SEC-second'
  const f = robotDialogFixture([first, second])
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', 'first')
    await f.dialog.act('second', 'test')
    await f.dialog.act('first', 'fill')
    assert.deepEqual(f.actions, [['test', 'second'], ['fill', 'first', 'first']])
    await f.dialog.act('second', 'edit')
    assert.equal(f.dialog.modal.value.url, second.configuration.url)
    assert.equal(f.dialog.modal.value.canSave, false)
    f.dialog.change('name', 'Second group')
    const replacement = 'https://oapi.dingtalk.com/robot/send?access_token=replacement'
    f.dialog.change('url', replacement)
    await f.dialog.save()
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.io.records.get('second').name, 'Second group')
    assert.equal(f.io.records.get('second').configuration.url, replacement)
    assert.equal(f.io.records.get('second').configuration.secret, 'SEC-second')
    assert.equal(f.io.records.get('first').configuration.secret, 'SEC-first')
    assert.equal(f.io.calls.filter(([method]) => method === 'updateConfig').length, 1)
    await f.dialog.act('first', 'edit')
    assert.equal(f.dialog.modal.value.url, first.configuration.url)
    f.dialog.change('name', 'Cancel this edit')
    f.dialog.close()
    assert.equal(f.workspace.dirty.value, false)
    assert.equal(f.workspace.entry.value.draft.name, first.name)
  } finally { f.dispose() }
})

test('robot dialog retains failed input and blocks masked-key updates with a visible error', async () => {
  const original = robot('masked')
  original.configuration.secret = '********'
  const redacted = robot('masked-url')
  redacted.configuration.url = 'https://oapi.dingtalk.com/robot/send?access_token=********'
  const unsigned = robot('unsigned')
  const f = robotDialogFixture([original, redacted, unsigned])
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook')
    await f.dialog.act('masked', 'edit')
    f.dialog.change('name', 'Masked name')
    await f.dialog.save()
    assert.equal(f.dialog.modal.value.open, true)
    assert.equal(f.dialog.modal.value.error, 'messageNotification.channels.robot.protectedCredential')
    assert.equal(f.io.calls.some(([method]) => method === 'updateConfig'), false)
    f.dialog.close()
    await f.dialog.act('masked-url', 'edit')
    assert.equal(f.dialog.modal.value.url, '')
    f.dialog.change('name', 'Masked URL')
    await f.dialog.save()
    assert.equal(f.dialog.modal.value.urlError, 'messageNotification.channels.validation.secretRequired')
    assert.equal(f.io.calls.some(([method]) => method === 'updateConfig'), false)
    f.dialog.close()
    await f.dialog.act('unsigned', 'edit')
    f.dialog.change('name', 'Retry name')
    f.dialog.change('url', '')
    const update = f.io.api.updateConfig
    f.io.api.updateConfig = async () => { throw new Error('offline') }
    await f.dialog.save()
    assert.equal(f.dialog.modal.value.open, true)
    assert.equal(f.dialog.modal.value.name, 'Retry name')
    f.io.api.updateConfig = update
    await f.dialog.save()
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.io.records.get('unsigned').configuration.url, unsigned.configuration.url)
    assert.equal(f.io.records.get('unsigned').configuration.secret, undefined)
  } finally { f.dispose() }
})

test('robot dialog permissions and pending selection prevent wrong-row actions and late reopening', async () => {
  const f = robotDialogFixture([robot('first'), robot('second'), email()])
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', 'first')
    f.perms.action.value = false
    await f.dialog.act('second', 'test')
    assert.deepEqual(f.actions, [])
    f.perms.add.value = false
    f.dialog.add()
    assert.equal(f.dialog.modal.value.open, false)
    let resolveDetail
    const get = f.io.api.getConfig
    f.io.api.getConfig = id => id === 'second' ? new Promise(resolve => { resolveDetail = resolve }) : get(id)
    const selecting = f.dialog.act('second', 'edit')
    assert.equal(f.pending.value, true)
    await f.dialog.act('first', 'fill')
    assert.deepEqual(f.actions, [])
    await f.workspace.activate('email:embedded')
    resolveDetail(robot('second'))
    await selecting
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.pending.value, false)
    assert.equal(f.workspace.entry.value.baseline.id, 'smtp-real')
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', 'first')
    await f.dialog.act('first', 'edit')
    f.dialog.change('name', 'Discard after permission loss')
    f.perms.update.value = false
    await vue.nextTick()
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.workspace.hasUnsavedChanges.value, false)
  } finally { f.dispose() }
})

test('robot save refresh failure does not replay the confirmed write', async () => {
  const f = robotDialogFixture([])
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook')
    f.dialog.add()
    f.dialog.change('name', 'Saved robot')
    f.dialog.change('url', 'https://oapi.dingtalk.com/robot/send?access_token=saved-token')
    const query = f.io.api.queryConfigs
    f.io.api.queryConfigs = async () => { throw new Error('offline') }
    await f.dialog.save()
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.workspace.state.value, 'error')
    assert.equal(f.io.calls.filter(([method]) => method === 'createConfig').length, 1)
    f.io.api.queryConfigs = query
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', undefined, true)
    assert.equal(f.dialog.rows.value.length, 1)
    assert.equal(f.dialog.rows.value[0].name, 'Saved robot')
    assert.equal(f.io.calls.filter(([method]) => method === 'createConfig').length, 1)
  } finally { f.dispose() }
})


test('robot actions wait for asynchronous navigation before opening the trial', async () => {
  let pause = false
  let navigated
  const f = robotDialogFixture([robot('first'), robot('second')], () => pause ? new Promise(resolve => { navigated = resolve }) : undefined)
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', 'first')
    pause = true
    const action = f.dialog.act('second', 'test')
    for (let index = 0; index < 4; index++) await Promise.resolve()
    assert.equal(typeof navigated, 'function')
    assert.deepEqual(f.actions, [], 'the route-change watcher must run before opening a new trial')
    assert.equal(f.pending.value, true)
    navigated()
    await action
    assert.deepEqual(f.actions, [['test', 'second']])
  } finally { f.dispose() }
})

test('external robot deep links discard the replaced modal draft without changing another robot', async () => {
  const f = robotDialogFixture([robot('first'), robot('second')])
  try {
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', 'first')
    await f.dialog.act('first', 'edit')
    f.dialog.change('name', 'Discard replaced dialog')
    await f.workspace.activate('dingTalk:dingTalkRobotWebHook', 'second')
    await vue.nextTick()
    assert.equal(f.dialog.modal.value.open, false)
    assert.equal(f.workspace.hasUnsavedChanges.value, false)
    assert.equal(f.workspace.entry.value.baseline.id, 'second')
    await f.dialog.act('first', 'edit')
    assert.equal(f.dialog.modal.value.name, '群机器人')
  } finally { f.dispose() }
})

test('document anchors follow actual credential IDs, extensions and SMTP controls', () => {
  const translate = key => locale[key] || key
  const corp = notificationChannels.find(channel => channel.id === 'weixin:corpMessage')
  const help = channelHelp(corp, channelDefinition(corp, channelMetadata[corp.id]), translate)
  assert.deepEqual(help.sections.map(section => section.id), ['corpId', 'corpSecret', 'weixinAgentId'])
  assert.equal(channelHelpSection(help, 'config:corpId'), 'corpId')
  assert.equal(channelHelpSection(help, 'agentId'), 'weixinAgentId')
  assert.equal(channelHelpSection(help, 'config:corpSecret'), 'corpSecret')
  assert.equal(channelHelpSection(help, 'config:missing'), undefined)
  assert.equal(channelHelpSection(help, ''), undefined)
  assert.ok(help.sections.every(section => section.blocks.some(block => block.type === 'image')))
  const emailChannel = notificationChannels.find(channel => channel.type === 'email')
  const emailHelp = channelHelp(emailChannel, channelDefinition(emailChannel, channelMetadata[emailChannel.id]), translate)
  assert.equal(channelHelpSection(emailHelp, 'email:preset'), 'emailPreset')
  assert.equal(channelHelpSection(emailHelp, 'email:encryption'), 'encryption')
  assert.equal(channelHelpSection(emailHelp, 'config:password'), 'password')
  const custom = { id: 'extension:custom', type: 'extension', provider: 'custom', secretFields: [] }
  const extensionHelp = channelHelp(custom, { metadata: { description: 'Provider overview' }, fields: [{ key: 'endpoint', property: { name: 'Endpoint', description: 'Provider instructions' } }] }, translate)
  assert.equal(extensionHelp.overview, 'Provider overview')
  assert.equal(channelHelpSection(extensionHelp, 'config:endpoint'), 'field-endpoint')
  assert.equal(extensionHelp.sections[0].blocks[0].text, 'Provider instructions')
  const official = channelHelp({ ...custom, id: 'weixin:officialMessage' }, undefined, translate)
  assert.equal(channelHelpSection(official, 'config:secret'), 'officialSecret')
  assert.equal(channelHelpSection(official, 'config:appId'), 'appId')
  for (const lang of ['zh', 'en', 'ja']) {
    const messages = JSON.parse(readFileSync(resolve(moduleRoot, `locales/lang/${lang}.json`), 'utf8'))
    for (const channel of [...notificationChannels, { ...custom, id: 'weixin:officialMessage' }]) {
      const model = channelHelp(channel, undefined, key => {
        assert.equal(typeof messages[key], 'string', `${lang}: ${key}`)
        return messages[key]
      })
      assert.ok(model.sections.length)
    }
  }
})

test('resetting a fresh form restores defaults without leaving form mode or making a request', async () => {
  const io = testApi([])
  const workspace = useChannelWorkspace({ api: io.api, permissions: permissions() })
  await workspace.activate('email:embedded')
  const initial = workspace.entry.value.snapshot
  workspace.changeField('host', 'draft.example.test')
  workspace.resetDraft()
  assert.equal(JSON.stringify(workspace.entry.value.draft), initial)
  assert.equal(workspace.editing.value, true)
  assert.equal(workspace.dirty.value, false)
  assert.equal(io.calls.some(([method]) => ['createConfig', 'updateConfig'].includes(method)), false)
})

test('Telegram configuration validates Bot tokens and retains only its own credential and target defaults', () => {
  const channel = notificationChannels.find(item => item.id === 'telegram:bot')
  const definition = channelDefinition(channel, { properties: [{ id: 'botToken', valueType: { type: 'password', expands: { required: true } } }] })
  const baseline = { id: 'telegram-one', name: 'Telegram', type: 'telegram', provider: 'bot',
    configuration: { botToken: '123456:fixture_token', messageTemplateDefaults: { chatId: '-100123', messageThreadId: '17' } } }
  const draft = createChannelConfigDraft(baseline, definition)
  draft.configuration.botToken = ''
  assert.deepEqual(validateChannelDraft(draft, baseline, definition), [])
  assert.deepEqual(channelConfigPayload(draft, baseline, definition).configuration, baseline.configuration)
  draft.configuration.botToken = 'not-a-bot-token'
  assert.ok(validateChannelDraft(draft, baseline, definition).some(issue => issue.path === 'botToken'))
  draft.configuration.botToken = '654321:new_fixture'
  assert.equal(channelConfigPayload(draft, baseline, definition).configuration.botToken, '654321:new_fixture')
  assert.equal(baseline.configuration.botToken, '123456:fixture_token')
})

test('Telegram template defaults are required on creation and hidden without rewriting saved defaults during editing', () => {
  const { useChannelTemplateSetup } = load(resolve(root, 'templateSetup/useChannelTemplateSetup.ts'))
  const channel = notificationChannels.find(item => item.id === 'telegram:bot')
  const entry = vue.ref({ isNew: false, draft: telegram('saved'), baseline: telegram('saved') })
  const changes = []
  const scope = vue.effectScope()
  const setup = scope.run(() => useChannelTemplateSetup({
    entry, canEdit: vue.ref(true), dirty: vue.ref(false),
    changeField(key, value) { changes.push([key, value]); entry.value.draft.configuration[key] = value },
  }, {
    channel: vue.ref(channel), permitted: vue.ref(true), blocked: vue.ref(false), generating: vue.ref(false), translate: key => key,
  }))
  try {
    const saved = clone(entry.value.draft.configuration)
    assert.deepEqual(setup.model.value.fields, [])
    assert.equal(setup.prepareForSave(), true)
    assert.deepEqual(entry.value.draft.configuration, saved)
    delete entry.value.draft.configuration.messageTemplateDefaults
    assert.equal(setup.prepareForSave(), true, 'missing legacy defaults must not block editing credentials')
    assert.deepEqual(changes, [])

    entry.value = { isNew: true, draft: telegram('new') }
    delete entry.value.draft.configuration.messageTemplateDefaults
    assert.deepEqual(setup.model.value.fields.map(field => field.key), ['chatId', 'messageThreadId'])
    assert.equal(setup.prepareForSave(), false)
    setup.change('chatId', ' -100123 ')
    setup.change('messageThreadId', '17')
    assert.equal(setup.prepareForSave(), true)
    assert.deepEqual(entry.value.draft.configuration.messageTemplateDefaults, { chatId: '-100123', messageThreadId: '17' })
  } finally {
    scope.stop()
  }
})
