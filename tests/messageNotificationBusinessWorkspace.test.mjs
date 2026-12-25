import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { transformSync } from 'esbuild'
import * as vue from 'vue'
import { createI18n } from 'vue-i18n'
import { channelProviders, channelTypes } from './messageNotificationChannelFixtures.mjs'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '..')
const cache = new Map()
const clone = value => JSON.parse(JSON.stringify(value))
const httpCalls = []
let httpResult
let httpFailure
const request = Object.fromEntries(['get', 'put', 'post', 'patch', 'remove'].map(method => [method, async (url, body) => {
  httpCalls.push([method, url, body])
  if (httpFailure) throw httpFailure
  return { success: true, result: httpResult }
}]))

// Execute the actual reactive workspace and HTTP adapters; only replace platform I/O.
function load(filename) {
  if (!filename.endsWith('.ts')) filename = existsSync(`${filename}.ts`) ? `${filename}.ts` : resolve(filename, 'index.ts')
  if (cache.has(filename)) return cache.get(filename)
  const { code } = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' })
  const module = { exports: {} }
  const imports = name => {
    if (name === 'vue') return vue
    if (name === '@jetlinks-web/core') return { request }
    if (name.startsWith('.')) return load(resolve(dirname(filename), name))
    if (name.startsWith('@notify-manager-ui/')) return load(resolve(root, name.slice('@notify-manager-ui/'.length)))
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(imports, module, module.exports)
  cache.set(filename, module.exports)
  return module.exports
}

const { useTemplateWorkspace } = load(resolve(root, 'views/system/MessageNotification/Templates/useTemplateWorkspace.ts'))
const { fillMessageTemplates } = load(resolve(root, 'views/system/MessageNotification/Channels/templateSetup/fillMessageTemplates.ts'))
const { useSmsTemplateOptions } = load(resolve(root, 'views/system/MessageNotification/Channels/templateSetup/useSmsTemplateOptions.ts'))
const { readTemplateSetup, templateSetupIssues } = load(resolve(root, 'views/system/MessageNotification/Channels/templateSetup/templateDefaults.ts'))
const { notificationChannels } = load(resolve(root, 'views/system/MessageNotification/shared/catalog.ts'))
const { useTemplateCatalog } = load(resolve(root, 'views/system/MessageNotification/Templates/hooks/useTemplateCatalog.ts'))
const { messageNotificationApi } = load(resolve(root, 'api/notice/messageNotification.ts'))
const { NotificationRequestError } = load(resolve(root, 'api/notice/messageNotificationState.ts'))
const permissions = () => ({ query: vue.ref(true), add: vue.ref(true), update: vue.ref(true) })
const config = (id = 'smtp', type = 'email', provider = 'embedded') => ({ id, name: id, type, provider, configuration: {} })
const business = (id = 'actual-topic', provider = 'alarm-device') => ({ id: id ?? undefined, provider, name: '设备告警', state: 'disabled', channels: [] })
const template = (overrides = {}) => ({
  id: 'stored-template', name: '真实邮件', configId: 'smtp', type: 'email', provider: 'embedded',
  template: { subject: '真实标题', text: '真实正文 ${message}', providerExtra: 'keep', attachments: [] },
  variableDefinitions: [{ id: 'message', name: '消息', defaultValue: '真实保存值', expands: { businessType: 'string' } }],
  ...overrides,
})
const item = (providerId = 'actual-topic', record = template(), overrides = {}) => ({
  channel: { id: 'channel-real', providerId, name: '邮件', channelProvider: `notifier-${record.type}`,
    state: 'disabled', grant: { role: { idList: ['role-kept'] } },
    channelConfiguration: { templateId: record.id, variables: { message: { source: 'fixed', value: 'keep' } }, extra: 'kept' }, ...overrides },
  template: record,
})
const bindingKey = (id, channel, key) => [id, channel, ...(key ? [key] : [])].join('/')

function mockApi(initialConfigs = [config()]) {
  const calls = []
  const records = new Map()
  const api = {
    async queryTypes() { calls.push(['queryTypes']); return clone(channelTypes) },
    async queryProviders(type) { calls.push(['queryProviders', type]); return clone(channelProviders[type] || []) },
    async queryAllConfigs() { calls.push(['queryAllConfigs']); return clone(initialConfigs) },
    async getConfig(id) { const found = initialConfigs.find(config => config.id === id); return found && clone(found) },
    async getTemplateMetadata(type, provider) { calls.push(['getTemplateMetadata', type, provider]); return { properties: [] } },
    async queryBusinessVariables(id) { calls.push(['queryBusinessVariables', id]); return [{ id: 'message', name: '消息' }] },
    async queryInsideMailChannel() { return undefined },
    async getBusinessTemplate(id, channel, key) {
      calls.push(['getBusinessTemplate', id, channel, ...(key ? [key] : [])])
      return records.get(bindingKey(id, channel, key))
    },
    async saveBusinessTemplate(id, channel, value) {
      calls.push(['saveBusinessTemplate', id, channel, clone(value)])
      const saved = clone(value)
      const key = saved.channel.channelKey
      saved.channel.state ??= records.get(bindingKey(id, channel, key))?.channel.state ?? 'enabled'
      saved.channel.id ||= key ? `channel-${key}` : 'channel-saved'
      saved.channel.providerId = id
      saved.template.id ||= key ? `stpl_channel-${key}` : 'stored-template'
      saved.channel.channelConfiguration.templateId = saved.template.id
      records.set(bindingKey(id, channel, key), saved)
      return saved
    },
    async saveBusinessTemplates(provider, value) {
      calls.push(['saveBusinessTemplates', provider, clone(value)])
      const saved = clone(value)
      saved.provider.id = 'generated-topic-id'
      for (const { channel, template } of saved.channels) {
        channel.id = template ? 'generated-channel-id' : 'generated-inside-mail-id'
        channel.providerId = saved.provider.id
        if (template) {
          template.id = 'generated-template-id'
          channel.channelConfiguration.templateId = template.id
        }
      }
      for (const item of saved.channels) records.set(bindingKey(saved.provider.id, item.channel.channelProvider, item.channel.channelKey), item)
      return saved
    },
    async queryTemplates() { calls.push(['queryTemplates']); return { data: [] } },
    async getTemplate(id) { calls.push(['getTemplate', id]); return template({ id }) },
    async createTemplate(payload) { calls.push(['createTemplate', clone(payload)]) },
    async updateTemplate(payload) { calls.push(['updateTemplate', clone(payload)]) },
  }
  return { api, calls, records }
}

function wechatTemplateFixture(directory) {
  const saved = {
    ...config('wechat-config', 'weixin', 'corpMessage'),
    configuration: {
      corpId: 'fixture-corp', corpSecret: 'fixture-secret',
      alarmTemplateDefaults: { agentId: '8000001' },
    },
  }
  const channel = notificationChannels.find(value => value.id === 'weixin:corpMessage')
  const { api, calls, records } = mockApi([saved])
  api.getConfig = async () => clone(saved)
  api.queryTemplateDirectory = async () => { calls.push(['queryTemplateDirectory']); return clone(directory) }
  return { api, calls, records, saved, fill: (active = () => true) => fillMessageTemplates(api, saved, channel, active, key => key) }
}

test('WeCom fills every missing business template from the current directory using the saved AgentId', async () => {
  const device = business('device-topic')
  const occupied = business('security-topic', 'aiSecurityAlarm')
  occupied.channels.push({ id: 'legacy-channel', channelProvider: 'notifier-weixin', channelConfiguration: { notifierId: 'different-config' } })
  const io = wechatTemplateFixture([
    device, business(null, 'alarm-device-relieve'), occupied, business('scene-topic', 'scene'),
    business('bulletin-topic', 'SystemBulletin'), { ...business('extension-topic', 'extension-business'), name: '扩展业务' },
  ])
  const insideMail = { channelProvider: 'inside-mail', name: '站内信', state: 'enabled' }
  io.api.queryInsideMailChannel = async () => insideMail
  assert.deepEqual(await io.fill(), { created: 5, skipped: 1, failed: [], unknown: false })
  assert.deepEqual(io.calls.filter(([name]) => name === 'getBusinessTemplate').map(([, id]) => id), [
    'device-topic', 'scene-topic', 'bulletin-topic', 'extension-topic',
  ])
  const [, code, aggregate] = io.calls.find(([name]) => name === 'saveBusinessTemplates')
  assert.equal(code, 'alarm-device-relieve')
  assert.equal(aggregate.provider.state, 'enabled')
  assert.equal(aggregate.provider.defaultSubscribed, false)
  assert.deepEqual(aggregate.channels[1], { channel: insideMail })
  assert.equal(io.records.get('generated-topic-id/inside-mail').channel.state, 'enabled')
  const generated = [...io.records.values()].filter(item => item.template)
  assert.equal(generated.length, 5)
  for (const item of generated) {
    assert.equal(item.channel.state, 'enabled')
    assert.equal(item.channel.channelConfiguration.variables.toUser.relation.objectSource.upperKey, 'subscriber')
    assert.equal(item.template.configId, io.saved.id)
    assert.deepEqual(Object.keys(item.template.template).sort(), ['agentId', 'message'])
    assert.equal(item.template.template.agentId, '8000001')
  }
  assert.match(io.records.get('device-topic/notifier-weixin').template.template.message, /detail\.alarmConfigName/)
  assert.match(io.records.get('scene-topic/notifier-weixin').template.template.message, /detail\.sceneName/)
  assert.match(io.records.get('bulletin-topic/notifier-weixin').template.template.message, /detail\.title/)
  const fallback = io.records.get('extension-topic/notifier-weixin').template
  assert.match(fallback.name, /^扩展业务/)
  assert.equal(fallback.template.message, '${message}')
  assert.deepEqual(fallback.variableDefinitions.map(value => value.id), ['message'])
  assert.doesNotMatch(JSON.stringify(io.calls), /fixture-secret/)

  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(device, 'weixin:corpMessage')
  assert.equal(workspace.entry.value.channel.state, 'enabled')
  assert.equal(workspace.business.value.state, 'disabled')
})

test('WeCom stops provisioning when a saved channel still reports a disabled state', async () => {
  const io = wechatTemplateFixture([business(), business('relieve-topic', 'alarm-device-relieve')])
  const persist = io.api.saveBusinessTemplate
  io.api.saveBusinessTemplate = async (...args) => {
    const stored = await persist(...args)
    stored.channel.state = { value: 'disabled' }
    return stored
  }
  assert.deepEqual(await io.fill(), { created: 0, skipped: 0, failed: ['设备告警'], unknown: true })
  assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplate').length, 1)
})

test('an ambiguous WeCom save stops the batch and a manual retry rechecks the committed binding', async () => {
  const directory = [business(null), business('relieve-topic', 'alarm-device-relieve')]
  const io = wechatTemplateFixture(directory)
  const persist = io.api.saveBusinessTemplates
  io.api.saveBusinessTemplates = async (...args) => {
    const saved = await persist(...args)
    directory[0] = { ...saved.provider, channels: saved.channels.map(item => item.channel) }
    throw new NotificationRequestError('error', { status: 504 })
  }
  const partial = await io.fill()
  assert.equal(partial.unknown, true)
  assert.deepEqual(partial.failed, ['设备告警'])
  assert.equal(io.calls.some(([name]) => name === 'saveBusinessTemplate'), false)
  assert.deepEqual(await io.fill(), { created: 1, skipped: 1, failed: [], unknown: false })
  assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplates').length, 1)
})

test('WeCom provisioning never treats unreadable bindings or unpersisted defaults as empty slots', async () => {
  const io = wechatTemplateFixture([business()])
  io.api.getBusinessTemplate = async () => { throw { status: 403 } }
  assert.deepEqual(await io.fill(), { created: 0, skipped: 0, failed: ['设备告警'], unknown: false })
  io.api.getConfig = async () => ({ ...io.saved, configuration: { corpId: 'fixture-corp' } })
  assert.equal((await io.fill()).loadFailure, 'error')
  assert.deepEqual(io.calls.map(([name]) => name), ['queryTemplateDirectory'])
})

test('new external channels fill four message types with their saved config ID, binding name and default content', async () => {
  const longRobotName = `${'运'.repeat(124)}🔔`
  const cases = [
    { id: 'email:embedded', configuration: { messageTemplateDefaults: { subject: '历史邮件主题', message: '历史邮件正文' } },
      verify: (item, provider) => {
        const { subject, text } = item.template.template
        if (provider === 'extension-business') {
          assert.equal(subject, '${topic}')
          assert.equal(text, '${message}')
          assert.deepEqual(item.template.variableDefinitions.map(({ id }) => id), ['topic', 'message'])
        } else {
          assert.match(subject, /\$\{detail\./)
          assert.match(text, /\$\{detail\./)
        }
        assert.equal(item.channel.channelConfiguration.variables.sendTo.relation.objectSource.upperKey, 'subscriber')
      } },
    { id: 'dingTalk:dingTalkMessage', configuration: { agentId: '1024', messageTemplateDefaults: { message: '历史钉钉正文' } },
      verify: (item, provider) => {
        const { agentId, message } = item.template.template
        assert.equal(agentId, '1024')
        if (provider === 'extension-business') assert.equal(message, '${message}')
        else assert.match(message, /\$\{detail\./)
        assert.equal(item.channel.channelConfiguration.variables.userIdList.relation.objectSource.upperKey, 'subscriber')
      } },
    { id: 'weixin:corpMessage', configuration: { corpId: 'fixture-corp', agentId: '42', workNotificationRecipients: {
      memberIds: ['member-2', 'member-1', 'member-2'],
      departments: [{ platformId: 'org-id', externalId: 'department-id' }],
      tags: [{ platformId: 'role-id', externalId: 'tag-id' }],
    } }, verify: item => {
      assert.ok(!item.template.template.toParty)
      assert.ok(!item.template.template.toTag)
      assert.ok(!item.template.template.toUser)
      assert.equal(item.channel.channelConfiguration.variables.toUser.relation.objectSource.upperKey, 'subscriber')
    } },
    { id: 'dingTalk:dingTalkRobotWebHook', name: '小黑', bindingName: '钉钉·小黑',
      configuration: { messageTemplateDefaults: { messageType: 'link', title: '旧标题', message: '旧正文', messageUrl: 'https://fixture.example.test/details' } },
      verify: item => {
        assert.deepEqual(item.template.template, { messageType: 'link', link: { title: '${topic}', text: '${message}', messageUrl: 'https://fixture.example.test/details' } })
        assert.deepEqual(item.channel.channelConfiguration.variables, {})
      } },
    { id: 'dingTalk:dingTalkRobotWebHook', name: `${longRobotName}额外`, bindingName: `钉钉·${longRobotName}`,
      configuration: { messageTemplateDefaults: { messageType: 'text' } },
      verify: item => {
        assert.deepEqual(item.template.template, { messageType: 'text', text: { content: '${message}' } })
      } },
    { id: 'webhook:http', name: '事件接收端', bindingName: 'Webhook·事件接收端',
      configuration: { url: 'https://fixture.example.test/webhook' },
      verify: (item, provider) => {
        assert.equal(item.template.template.contextAsBody, false)
        assert.equal(Object.hasOwn(item.template.template, 'url'), false)
        const body = JSON.parse(item.template.template.body)
        if (provider === 'extension-business') assert.deepEqual(body, { message: '${message}' })
        else assert.match(item.template.template.body, /\$\{detail\./)
      } },
    { id: 'sms:aliyunSms', configuration: {
      testTemplate: { signName: '试发签名', code: 'SMS_TEST_ONLY' },
      messageTemplateDefaults: { code: 'SMS_APPROVED', signName: '业务签名' },
    }, verify: item => {
      assert.deepEqual(item.template.template, { code: 'SMS_APPROVED', signName: '业务签名', message: '审核原文 ${message}' })
      assert.deepEqual(item.template.variableDefinitions.map(({ id }) => id), ['message'])
      assert.equal(item.channel.channelConfiguration.variables.phoneNumber.relation.objectSource.upperKey, 'subscriber')
    } },
    { id: 'voice:aliyun', configuration: { messageTemplateDefaults: { templateCode: 'TTS_APPROVED', message: '历史内容' } },
      verify: (item, provider) => {
        const { templateType, templateCode, ttsCode, message, playTimes } = item.template.template
        assert.equal(templateType, 'tts')
        assert.equal(templateCode, 'TTS_APPROVED')
        assert.equal(ttsCode, templateCode)
        assert.ok(playTimes >= 1)
        if (provider === 'extension-business') assert.equal(message, '${message}')
        else assert.match(message, /\$\{detail\./)
        assert.equal(item.channel.channelConfiguration.variables.calledNumber.relation.objectSource.upperKey, 'subscriber')
      } },
    { id: 'voice:aliyun', configuration: { messageTemplateDefaults: { templateType: 'voice', templateCode: 'recording.wav', message: '旧原文 ${unused}' } },
      verify: item => {
        assert.equal(item.template.template.templateType, 'voice')
        assert.equal(item.template.template.ttsCode, 'recording.wav')
        assert.equal(item.template.template.message, undefined)
        assert.deepEqual(item.template.variableDefinitions, [])
      } },
  ]
  for (const { id, name, bindingName, configuration, verify } of cases) {
    const definition = notificationChannels.find(value => value.id === id)
    const channel = { ...definition, typeName: channelTypes.find(type => type.id === definition.type)?.name }
    const saved = { ...config('current-config', channel.type, channel.provider), name: name ?? 'current-config', configuration }
    const io = mockApi([saved])
    io.api.getConfig = async () => clone(saved)
    io.api.getSmsTemplateContent = async (...args) => {
      io.calls.push(['getSmsTemplateContent', ...args])
      return '审核原文 ${message}'
    }
    const directory = [business(), business('relieve', 'alarm-device-relieve'), business(null, 'scene'), business('extension', 'extension-business')]
    io.api.queryTemplateDirectory = async () => clone(directory)
    const persist = io.api.saveBusinessTemplates
    io.api.saveBusinessTemplates = async (code, payload) => {
      const stored = await persist(code, payload)
      Object.assign(directory.find(item => item.provider === code), stored.provider, { channels: stored.channels.map(item => item.channel) })
      return stored
    }
    io.api.queryInsideMailChannel = async () => ({ name: '站内信', state: 'enabled', channelProvider: 'inside-mail' })
    const fill = () => fillMessageTemplates(io.api, saved, channel, () => true, key => key)
    assert.deepEqual(await fill(), { created: 4, skipped: 0, failed: [], unknown: false }, id)
    assert.deepEqual(await fill(), { created: 0, skipped: 4, failed: [], unknown: false }, id)
    assert.deepEqual(io.calls.filter(([method]) => method === 'getSmsTemplateContent'), id === 'sms:aliyunSms'
      ? [['getSmsTemplateContent', saved.id, 'SMS_APPROVED', '业务签名']] : [])
    const records = [...io.records.values()].filter(item => item.template)
    assert.equal(records.length, 4)
    for (const item of records) {
      assert.equal(item.template.configId, saved.id)
      assert.equal(item.template.provider, channel.provider)
      assert.equal(item.channel.name, bindingName ?? channel.labelKey, id)
      assert.equal(item.channel.state, 'enabled')
      verify(item, directory.find(business => business.id === item.channel.providerId)?.provider)
    }
    const [, , request] = io.calls.find(([method]) => method === 'saveBusinessTemplates')
    assert.equal(request.provider.defaultSubscribed, false)
    assert.deepEqual(request.channels[1], { channel: { name: '站内信', state: 'enabled', channelProvider: 'inside-mail' } })
  }
})

test('saving a multi-config channel updates only the matching named and legacy binding names', async () => {
  for (const [id, typeName] of [['dingTalk:dingTalkRobotWebHook', '钉钉'], ['webhook:http', 'WebHook']]) {
    const channel = { ...notificationChannels.find(value => value.id === id), typeName }
    const saved = { ...config('edited-config', channel.type, channel.provider), name: '新的名称' }
    const io = mockApi([saved])
    const currentTopic = business()
    const legacyTopic = business('scene-topic', 'scene')
    const channelProvider = `notifier-${channel.type}`
    function bind(topic, configId, channelKey) {
      const record = item(topic.id, template({
        id: `template-${topic.id}-${configId}`, name: '', configId, type: channel.type, provider: channel.provider,
      }), { id: `binding-${topic.id}-${configId}`, name: '旧名称', channelKey })
      record.channel.channelConfiguration.notifierId = configId
      topic.channels.push(record.channel)
      io.records.set(bindingKey(topic.id, channelProvider, channelKey), record)
      return record
    }
    const selected = bind(currentTopic, saved.id, 'custom-key')
    const sibling = bind(currentTopic, 'another-config', 'another-key')
    const legacy = bind(legacyTopic, saved.id, null)
    io.api.queryTemplateDirectory = async () => clone([currentTopic, legacyTopic])
    const fill = () => fillMessageTemplates(io.api, saved, channel, () => true, key => key)
    const writes = () => io.calls.filter(([method]) => method === 'saveBusinessTemplate' || method === 'saveBusinessTemplates')
    const expected = [selected, legacy].map(record => [
      'saveBusinessTemplate', record.channel.providerId, channelProvider,
      { ...record, channel: clone({ ...record.channel, name: `${typeName}·新的名称`, state: undefined }) },
    ])
    assert.deepEqual(await fill(), { created: 0, skipped: 2, failed: [], unknown: false })
    assert.deepEqual(writes(), expected)
    assert.equal(io.records.get(bindingKey(currentTopic.id, channelProvider, 'custom-key')).channel.state, 'disabled')
    assert.deepEqual(io.records.get(bindingKey(currentTopic.id, channelProvider, 'another-key')), sibling)
    assert.deepEqual(await fill(), { created: 0, skipped: 2, failed: [], unknown: false })
    assert.deepEqual(writes(), expected)
  }
})

test('Aliyun template fields require business defaults even when the channel already has trial settings', () => {
  const issues = (id, configuration) => templateSetupIssues(id, readTemplateSetup(id, configuration))
  assert.deepEqual(Object.keys(issues('sms:aliyunSms', { testTemplate: { code: 'SMS_TEST', signName: '签名' } })), ['code', 'signName'])
  assert.deepEqual(Object.keys(issues('voice:aliyun', { testTemplate: { templateType: 'tts', templateCode: 'TTS_TEST' } })), ['templateCode'])
  assert.deepEqual(Object.keys(issues('voice:aliyun', { messageTemplateDefaults: { templateType: 'other', templateCode: '123' } })), ['templateType'])
  assert.deepEqual(Object.keys(issues('sms:aliyunSms', { messageTemplateDefaults: { code: 'SMS_1', signName: '  ' } })), ['signName'])
})

test('unsaved SMS only sends credentials on request, discards stale options and accepts the identity callback', async t => {
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const input = { type: 'sms', provider: 'aliyunSms', configuration: { regionId: 'cn-test', accessKeyId: 'id', secret: 'fixture' } }
  const entry = vue.ref({ isNew: true, draft: { ...input, configuration: { ...input.configuration, testTemplate: { code: 'old' } } } })
  const calls = []
  let resolveSign
  const query = (command, data) => {
    calls.push([command, data])
    return command === 'getSmsSigns' ? new Promise(resolve => { resolveSign = resolve })
      : Promise.resolve([{ auditStatus: 'AUDIT_STATE_PASS', templateCode: 'SMS_TEST', templateContent: 'test' }])
  }
  const sms = scope.run(() => useSmsTemplateOptions(entry, vue.ref(true), query))
  assert.equal(calls.length, 0)
  const pending = sms.reload()
  assert.deepEqual(calls, [['getSmsTemplates', input], ['getSmsSigns', input]])
  entry.value.draft.configuration.secret = 'new'
  resolveSign([{ auditStatus: 'AUDIT_STATE_PASS', signName: 'stale' }])
  await pending
  assert.deepEqual(sms.choices.value, { code: [], signName: [] })
  const valid = sms.reload()
  resolveSign([{ auditStatus: 'AUDIT_STATE_PASS', signName: 'new' }, { auditStatus: 'AUDIT_STATE_INIT', signName: 'invalid' }])
  await valid
  assert.deepEqual(sms.choices.value.signName.map(x => x.value), ['new'])
  assert.equal(sms.choices.value.code[0].value, 'SMS_TEST')
  const standard = scope.run(() => useSmsTemplateOptions(entry, vue.ref(true)))
  const before = httpCalls.length
  httpResult = []
  await standard.reload()
  const draft = { ...input, configuration: { ...input.configuration, secret: 'new' } }
  assert.deepEqual(httpCalls.splice(before), [
    ['post', '/notifier/command/getSmsTemplates/_execute', draft],
    ['post', '/notifier/command/getSmsSigns/_execute', draft],
  ])
})

test('saved SMS defaults can be corrected by ID without re-entering credentials or changing existing templates', async t => {
  const { useChannelTemplateSetup } = load(resolve(root, 'views/system/MessageNotification/Channels/templateSetup/useChannelTemplateSetup.ts'))
  const channel = notificationChannels.find(value => value.id === 'sms:aliyunSms')
  const saved = { ...config('account', channel.type, channel.provider), configuration: {
    regionId: 'cn-test', accessKeyId: 'id', secret: '******',
    messageTemplateDefaults: { code: 'SMS_TYPO', signName: 'example' },
  } }
  const draft = clone(saved)
  draft.configuration.secret = ''
  const entry = vue.ref({ isNew: false, baseline: saved, draft })
  const requested = []
  t.mock.method(messageNotificationApi, 'getSmsTemplates', async id => { requested.push(id); return [{ templateCode: 'SMS_OK' }] })
  t.mock.method(messageNotificationApi, 'getSmsSigns', async id => { requested.push(id); return [{ signName: 'example' }] })
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const setup = scope.run(() => useChannelTemplateSetup({
    entry, canEdit: vue.ref(true), dirty: vue.ref(false),
    changeField: (key, value) => { entry.value.draft.configuration[key] = value },
  }, {
    channel: vue.ref(channel), permitted: vue.ref(true), blocked: vue.ref(false), generating: vue.ref(false), translate: key => key,
  }))
  assert.deepEqual(setup.model.value.fields.map(field => field.value), ['SMS_TYPO', 'example'])
  assert.deepEqual(requested, [])
  await setup.reloadSmsOptions()
  assert.deepEqual(requested, ['account', 'account'])
  setup.change('code', 'SMS_OK')
  assert.equal(setup.prepareForSave(), true)
  assert.deepEqual(draft.configuration.messageTemplateDefaults, { code: 'SMS_OK', signName: 'example' })
  assert.equal(saved.configuration.messageTemplateDefaults.code, 'SMS_TYPO')
  entry.value.draft.configuration.messageTemplateDefaults = {}
  assert.equal(setup.prepareForSave(), true)
  assert.equal(setup.model.value.canFill, false)
  assert.ok(setup.model.value.fields.every(field => field.optional && !field.error))
  setup.change('code', 'SMS_ONLY')
  assert.equal(setup.prepareForSave(), false)
  assert.ok(setup.model.value.fields.find(field => field.key === 'signName').error)
})

test('SMS choices load independently and discard stale account responses after a switch or credential edit', async t => {
  const source = id => ({ ...config(id, 'sms', 'aliyunSms'), configuration: { regionId: 'cn-test', accessKeyId: id, secret: 'fixture' } })
  const entry = vue.ref({ isNew: true, draft: source('new') })
  const canEdit = vue.ref(true)
  const templateRequests = []
  const signRequests = []
  t.mock.method(messageNotificationApi, 'getSmsTemplates', id => new Promise(resolve => templateRequests.push({ id, resolve })))
  t.mock.method(messageNotificationApi, 'getSmsSigns', id => new Promise((resolve, reject) => signRequests.push({ id, resolve, reject })))
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const { canQuery, choices, state, loading, reload } = scope.run(() => useSmsTemplateOptions(entry, canEdit))
  const settle = () => new Promise(resolve => setImmediate(resolve))
  assert.equal(canQuery.value, true)
  assert.equal(templateRequests.length + signRequests.length, 0)
  for (const id of ['one', 'two']) {
    entry.value = { isNew: false, draft: source(id), baseline: source(id) }
    void reload()
    await settle()
  }
  assert.deepEqual(templateRequests.map(request => request.id), ['one', 'two'])
  assert.deepEqual(signRequests.map(request => request.id), ['one', 'two'])
  templateRequests[1].resolve([{ templateCode: 'SMS_two' }])
  await settle()
  assert.deepEqual(state.value, { code: 'ready', signName: 'loading' })
  assert.equal(loading.value, true)
  signRequests[1].reject({ status: 403 })
  templateRequests[0].resolve([{ templateCode: 'SMS_one' }])
  signRequests[0].resolve([{ signName: 'one' }])
  await settle()
  assert.deepEqual(state.value, { code: 'ready', signName: 'forbidden' })
  assert.deepEqual(choices.value.code.map(option => option.value), ['SMS_two'])
  assert.deepEqual(choices.value.signName, [])
  entry.value.draft.configuration.accessKeyId = 'replacement'
  await settle()
  assert.equal(canQuery.value, true)
  assert.deepEqual(choices.value, { code: [], signName: [] })
  assert.deepEqual(state.value, { code: 'idle', signName: 'idle' })
  entry.value.baseline = clone(entry.value.draft)
  void reload()
  await settle()
  assert.equal(templateRequests[2].id, 'two')
  assert.equal(signRequests[2].id, 'two')
  canEdit.value = false
  await settle()
  templateRequests[2].resolve([{ templateCode: 'SMS_replacement' }])
  signRequests[2].resolve([{ signName: 'replacement' }])
  await settle()
  assert.deepEqual(state.value, { code: 'idle', signName: 'idle' })
  assert.deepEqual(choices.value.code, [])
  assert.deepEqual(choices.value.signName, [])
})

test('SMS approval failures preserve the saved channel and retry only missing templates after rechecking the account', async () => {
  const channel = notificationChannels.find(value => value.id === 'sms:aliyunSms')
  const saved = { ...config('sms-channel', channel.type, channel.provider), configuration: { messageTemplateDefaults: { code: 'SMS_1', signName: '签名' } } }
  const io = mockApi([saved])
  io.api.getConfig = async () => clone(saved)
  io.api.queryTemplateDirectory = async () => [business('occupied'), business('missing', 'scene')]
  const existing = item('occupied', { ...template(), type: 'sms', provider: 'aliyunSms', configId: saved.id })
  io.records.set('occupied/notifier-sms', existing)
  const fill = (active = () => true) => fillMessageTemplates(io.api, saved, channel, active, key => key)
  io.api.getSmsTemplateContent = async () => undefined
  assert.deepEqual(await fill(), { created: 0, skipped: 1, failed: [], unknown: false, loadFailure: 'smsDefaults' })
  io.api.getSmsTemplateContent = async () => { throw { status: 403 } }
  assert.equal((await fill()).loadFailure, 'forbidden')
  let active = true
  io.api.getSmsTemplateContent = async () => { active = false; return '短信 ${message}' }
  assert.equal((await fill(() => active)).created, 0)
  assert.equal(io.calls.some(([method]) => method === 'saveBusinessTemplate'), false)
  io.api.getSmsTemplateContent = async () => '短信 ${message}'
  assert.deepEqual(await fill(), { created: 1, skipped: 1, failed: [], unknown: false })
  assert.equal(io.records.get('occupied/notifier-sms'), existing)
})

test('template setup requires DingTalk AgentId and mode-specific robot fields without validating stored message content', () => {
  const issues = (id, configuration) => templateSetupIssues(id, readTemplateSetup(id, configuration))
  assert.deepEqual(issues('email:embedded', { messageTemplateDefaults: { subject: '', message: '<p><br></p>' } }), {})
  assert.deepEqual(Object.keys(issues('dingTalk:dingTalkMessage', { messageTemplateDefaults: { message: '   ' } })), ['agentId'])
  assert.deepEqual(issues('dingTalk:dingTalkMessage', { agentId: 1024, messageTemplateDefaults: { message: '   ' } }), {})
  assert.deepEqual(Object.keys(issues('dingTalk:dingTalkRobotWebHook', { messageTemplateDefaults: { messageType: 'link', title: '', message: '   ', messageUrl: 'invalid' } })), ['messageUrl'])
  assert.deepEqual(issues('dingTalk:dingTalkRobotWebHook', { messageTemplateDefaults: { messageType: 'text', title: '', messageUrl: '' } }), {})
  assert.deepEqual(issues('webhook:http', {}), {})
})

test('business variables reuse localized recommendation labels with absent metadata and incomplete saved declarations', async () => {
  const i18n = createI18n({ legacy: false, locale: 'zh', messages: Object.fromEntries(['zh', 'en'].map(locale => [
    locale, JSON.parse(readFileSync(resolve(root, `locales/lang/${locale}.json`), 'utf8')),
  ])) })
  const ids = ['targetType', 'sourceType', 'sourceName', 'productId', 'property', 'propertyName', 'event', 'eventText']
  const io = mockApi()
  io.api.queryBusinessVariables = async () => []
  const workspace = useTemplateWorkspace(permissions(), io.api, i18n.global.t)
  // 未持久化主题没有变量接口，也应能显示完整名称。
  await workspace.loadBusiness(business(null), 'email:embedded')
  const labels = () => new Map(workspace.availableVariables.value.map(value => [value.id, value.name]))
  for (const id of ids) assert.equal(labels().get(`detail.${id}`), i18n.global.t(`NoticeCenter.template.variable.recommend.${id}`))
  const definitions = ids.map((id, index) => ({
    id: `detail.${id}`,
    name: index % 3 === 0 ? `detail.${id}` : index % 3 === 1 ? '' : `NoticeCenter.template.variable.recommend.${id}`,
  }))
  definitions.push({ id: 'detail.targetName', name: '我的设备名称', type: 'string' })
  io.records.set('actual-topic/notifier-email', item('actual-topic', template({ variableDefinitions: definitions })))
  await workspace.loadBusiness(business(), 'email:embedded')
  const before = JSON.stringify(workspace.draft.value)
  for (const locale of ['zh', 'en']) {
    i18n.global.locale.value = locale
    for (const id of ids) assert.equal(labels().get(`detail.${id}`), i18n.global.t(`NoticeCenter.template.variable.recommend.${id}`))
    assert.equal(labels().get('detail.targetName'), '我的设备名称')
  }
  assert.equal(JSON.stringify(workspace.draft.value), before)
  assert.equal(workspace.dirty.value, false)
})

test('business drafts use the backend directory and reuse one exact-provider config snapshot', async () => {
  const io = mockApi([config(), config('other', 'email', 'otherVendor')])
  io.api.queryProviders = async type => type === 'email' ? [{ id: 'embedded' }, { id: 'otherVendor' }] : channelProviders[type]
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.equal(workspace.isDefault.value, true)
  assert.equal(workspace.dirty.value, false)
  assert.equal(workspace.draft.value.configId, 'smtp')
  assert.deepEqual(workspace.configs.value.map(value => value.id), ['smtp'])
  workspace.draft.value.text = '邮件草稿'
  await workspace.loadBusiness(business(null), 'email:otherVendor')
  assert.equal(workspace.currentChannel.value.provider, 'otherVendor')
  assert.equal(workspace.isDefault.value, false)
  assert.equal(workspace.hasContent.value, false)
  assert.equal(workspace.draft.value.text, '')
  workspace.draft.value.templateJson = '{"body":"另一个提供商"}'
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.equal(workspace.draft.value.text, '邮件草稿')
  assert.equal(io.calls.filter(([name]) => name === 'queryAllConfigs').length, 1)
  assert.equal(io.calls.some(([name]) => name === 'getBusinessTemplate'), false)
})

test('channel configuration states use all exact enum provider pairs and survive selection changes without requests', async () => {
  const io = mockApi([
    { ...config(), type: { value: 'email', text: 'Email' }, provider: { value: 'embedded', text: 'SMTP' } },
    config('robot', 'dingTalk', 'dingTalkRobotWebHook'),
    config('foreign', 'voice', 'embedded'),
  ])
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.equal(workspace.channelConfigurationStates.value['email:embedded'], 'ready')
  assert.equal(workspace.channelConfigurationStates.value['dingTalk:dingTalkRobotWebHook'], 'ready')
  assert.equal(workspace.channelConfigurationStates.value['dingTalk:dingTalkMessage'], 'empty')
  assert.equal(workspace.channelConfigurationStates.value['voice:aliyun'], 'empty')
  const before = { ...workspace.channelConfigurationStates.value }
  await workspace.loadBusiness(business(null), 'voice:aliyun')
  assert.deepEqual(workspace.channelConfigurationStates.value, before)
  assert.equal(io.calls.filter(([name]) => name === 'queryAllConfigs').length, 1)
  assert.equal(workspace.isDefault.value, true)
  assert.equal(workspace.channelConfigurationStates.value['voice:aliyun'], 'empty')
})

test('configuration state refresh retains loading and failures instead of reporting unreadable channels as empty', async () => {
  const io = mockApi()
  const catalog = useTemplateCatalog(vue.ref(true), vue.ref('email:embedded'), io.api)
  await catalog.loadCatalog()
  assert.ok(Object.values(catalog.channelConfigurationStates.value).every(state => state === 'idle'))
  let resolveConfigs
  io.api.queryAllConfigs = () => new Promise(resolve => { resolveConfigs = resolve })
  const pending = catalog.loadConfigs()
  assert.ok(Object.values(catalog.channelConfigurationStates.value).every(state => state === 'loading'))
  resolveConfigs([config('voice', 'voice', 'aliyun')])
  await pending
  assert.equal(catalog.channelConfigurationStates.value['voice:aliyun'], 'ready')
  assert.equal(catalog.channelConfigurationStates.value['email:embedded'], 'empty')
  io.api.queryAllConfigs = async () => { throw new NotificationRequestError('forbidden') }
  await catalog.loadConfigs(true)
  assert.ok(Object.values(catalog.channelConfigurationStates.value).every(state => state === 'forbidden'))
  io.api.queryAllConfigs = async () => []
  await catalog.loadConfigs(true)
  assert.ok(Object.values(catalog.channelConfigurationStates.value).every(state => state === 'empty'))
})

test('a real business template wins over prototypes and single-channel saving preserves state grant and variables', async () => {
  const io = mockApi()
  io.records.set('actual-topic/notifier-email', item())
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded')
  assert.equal(workspace.isDefault.value, false)
  assert.equal(workspace.entry.value.existing, true)
  assert.equal(workspace.draft.value.subject, '真实标题')
  assert.equal(workspace.draft.value.variables[0].defaultValue, '真实保存值')
  workspace.draft.value.subject = '更新标题'
  assert.equal(await workspace.saveTemplate(), true)
  const call = io.calls.find(([name]) => name === 'saveBusinessTemplate')
  assert.deepEqual(call.slice(1, 3), ['actual-topic', 'notifier-email'])
  assert.equal(call[3].channel.state, undefined)
  assert.equal(workspace.entry.value.channel.state, 'disabled')
  assert.deepEqual(call[3].channel.grant, { role: { idList: ['role-kept'] } })
  assert.deepEqual(call[3].channel.channelConfiguration.variables.message, { source: 'fixed', value: 'keep' })
  assert.equal(call[3].channel.channelConfiguration.extra, 'kept')
  assert.equal(call[3].template.template.providerExtra, 'keep')
  assert.equal(io.calls.some(([name]) => ['saveBusinessTemplates', 'createTemplate', 'updateTemplate'].includes(name)), false)
  assert.equal(workspace.business.value.state, 'disabled')
  assert.equal(workspace.dirty.value, false)
})

test('first save sends only the edited channel when inbox is unsupported and adopts the returned ID', async () => {
  const io = mockApi([config(), config('http', 'webhook', 'http')])
  const workspace = useTemplateWorkspace(permissions(), io.api)
  const selected = business(null)
  selected.channels = [{ channelProvider: 'notifier-sms', name: '短信占位' }]
  await workspace.loadBusiness(selected, 'webhook:http')
  workspace.draft.value.templateJson = '{"body":"未保存的Webhook"}'
  await workspace.loadBusiness(selected, 'email:embedded')
  assert.equal(await workspace.saveTemplate(), true)
  const request = io.calls.find(([name]) => name === 'saveBusinessTemplates')
  assert.equal(request[1], 'alarm-device')
  assert.equal(request[2].provider.state, 'enabled')
  assert.equal(request[2].provider.id, undefined)
  assert.equal(request[2].channels.length, 1)
  assert.equal(request[2].channels[0].channel.channelProvider, 'notifier-email')
  assert.equal(workspace.business.value.id, 'generated-topic-id')
  assert.equal(workspace.draft.value.id, 'generated-template-id')
  assert.deepEqual(workspace.business.value.channels.map(value => value.channelProvider), ['notifier-sms', 'notifier-email'])
  assert.equal(workspace.isDefault.value, false)
  await workspace.loadBusiness(selected, 'webhook:http')
  assert.equal(workspace.business.value.id, 'generated-topic-id')
  assert.equal(workspace.draft.value.templateJson, '{"body":"未保存的Webhook"}')
  assert.equal(await workspace.saveTemplate(), true)
  assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplates').length, 1)
  assert.equal(io.calls.find(([name]) => name === 'saveBusinessTemplate')[1], 'generated-topic-id')
})

test('first template save creates the supported inbox and retains a retryable draft on discovery failure', async () => {
  const io = mockApi()
  const selected = { ...business(null), defaultSubscribed: false }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  const insideMail = { channelProvider: 'inside-mail', name: '站内信', state: 'enabled' }
  await workspace.loadBusiness(selected, 'email:embedded')
  workspace.draft.value.subject = '保存后可订阅站内信'
  io.api.queryInsideMailChannel = async () => { throw new Error('Channel discovery unavailable') }
  assert.equal(await workspace.saveTemplate(), false)
  assert.equal(workspace.saveOutcomeUnknown.value, false)
  assert.equal(io.calls.some(([name]) => name === 'saveBusinessTemplates'), false)
  assert.equal(workspace.draft.value.subject, '保存后可订阅站内信')
  io.api.queryInsideMailChannel = async () => insideMail
  assert.equal(await workspace.saveTemplate(), true)
  const [, , request] = io.calls.find(([name]) => name === 'saveBusinessTemplates')
  assert.deepEqual(request.channels[1], { channel: insideMail })
  assert.equal(request.provider.defaultSubscribed, false)
  assert.deepEqual(workspace.business.value.channels[1], { ...insideMail, providerId: 'generated-topic-id', id: 'generated-inside-mail-id' })
})

test('unconfigured and ambiguous configs still allow drafts but cannot save until an exact config is selected', async () => {
  for (const choices of [[], [config('first'), config('second'), config('foreign', 'email', 'other')]]) {
    const io = mockApi(choices)
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(business(null), 'email:embedded')
    assert.equal(workspace.detailState.value, 'ready')
    assert.ok(workspace.draft.value.text)
    assert.equal(workspace.draft.value.configId, '')
    assert.equal(workspace.canSave.value, false)
    assert.equal(await workspace.saveTemplate(), false)
    workspace.draft.value.configId = 'foreign'
    assert.equal(workspace.canSave.value, false)
    if (choices.length) { workspace.draft.value.configId = 'second'; assert.equal(workspace.canSave.value, true) }
  }
})

test('business config deep links select the requested exact config among multiple choices without making the draft dirty', async () => {
  const io = mockApi([config('smtp-a'), config('smtp-b')])
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null), 'email:embedded', 'smtp-b')
  assert.equal(workspace.draft.value.configId, 'smtp-b')
  assert.equal(workspace.dirty.value, false)
  assert.equal(workspace.hasDirtyDrafts.value, false)
  assert.equal(workspace.canSave.value, true)
  assert.equal(await workspace.saveTemplate(), true)
  const saved = io.calls.find(([name]) => name === 'saveBusinessTemplates')
  assert.equal(saved[2].channels[0].template.configId, 'smtp-b')
  assert.equal(workspace.dirty.value, false)
})

test('inaccessible or wrong-provider config deep links never fall back to another sole configuration', async () => {
  for (const requested of ['inaccessible', 'foreign']) {
    const io = mockApi([config('smtp-a'), config('foreign', 'email', 'other-vendor')])
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(business(null), 'email:embedded', requested)
    assert.equal(workspace.draft.value.configId, requested)
    assert.equal(workspace.dirty.value, false)
    assert.equal(workspace.canSave.value, false)
    assert.equal(await workspace.saveTemplate(), false)
    await workspace.refreshConfigs()
    await workspace.loadBusiness(business(null), 'email:embedded', 'smtp-a')
    assert.equal(workspace.draft.value.configId, requested)
    assert.equal(workspace.canSave.value, false)
    assert.equal(io.calls.some(([name]) => name === 'saveBusinessTemplates'), false)
    workspace.draft.value.configId = 'smtp-a'
    assert.equal(workspace.canSave.value, true)
  }
})

test('business config deep links preserve persisted and previously selected draft configurations', async () => {
  const io = mockApi([config('smtp-a'), config('smtp-b')])
  io.records.set('actual-topic/notifier-email', item('actual-topic', template({ configId: 'smtp-a' })))
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded', 'smtp-b')
  assert.equal(workspace.draft.value.configId, 'smtp-a')
  assert.equal(workspace.dirty.value, false)
  workspace.draft.value.configId = 'smtp-b'
  await workspace.loadBusiness(business(), 'email:embedded', 'smtp-a')
  assert.equal(workspace.draft.value.configId, 'smtp-b')
  assert.equal(workspace.dirty.value, true)
  await workspace.discardDraft()
  assert.equal(workspace.draft.value.configId, 'smtp-a')
  await workspace.loadBusiness(business(null), 'email:embedded', 'smtp-b')
  workspace.draft.value.text = '未保存的模板草稿'
  await workspace.loadBusiness(business(null), 'email:embedded', 'smtp-a')
  assert.equal(workspace.draft.value.configId, 'smtp-b')
  assert.equal(workspace.draft.value.text, '未保存的模板草稿')
  assert.equal(workspace.dirty.value, true)
})

test('a robot and a legacy work notification keep independent templates, states and identifiers', async () => {
  const io = mockApi([config('robot', 'dingTalk', 'dingTalkRobotWebHook'), config('corp', 'dingTalk', 'dingTalkMessage')])
  const existing = template({ type: 'dingTalk', provider: 'dingTalkMessage', configId: 'corp', template: { message: '公司私有正文', agentId: 'old-agent' } })
  const work = item('actual-topic', existing)
  const topic = { ...business(), channels: [work.channel] }
  io.records.set('actual-topic/notifier-dingTalk', work)
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(topic, 'dingTalk:dingTalkRobotWebHook')
  assert.equal(workspace.entry.value.existing, false)
  assert.equal(workspace.isDefault.value, true)
  assert.equal(workspace.draft.value.id, '')
  assert.equal(workspace.draft.value.configId, 'robot')
  assert.equal(workspace.draft.value.templateJson.includes('公司私有正文'), false)
  assert.equal(await workspace.saveTemplate(), true)
  const call = io.calls.find(([name]) => name === 'saveBusinessTemplate')
  assert.equal(call[2], 'notifier-dingTalk')
  assert.equal(call[3].template.provider, 'dingTalkRobotWebHook')
  assert.equal(call[3].template.configId, 'robot')
  assert.equal(call[3].channel.channelKey, 'robot')
  assert.equal(call[3].channel.state, 'enabled')
  assert.equal(call[3].channel.grant, undefined)
  assert.equal(call[3].channel.channelConfiguration.variables.userIdList, undefined)
  assert.deepEqual(io.records.get('actual-topic/notifier-dingTalk'), work)
  const newRobot = clone(io.records.get('actual-topic/notifier-dingTalk/robot'))

  // A fresh workspace gets the same template identities from the directory and can update the old default.
  const refreshed = { ...topic, channels: [work.channel, newRobot.channel] }
  const reloaded = useTemplateWorkspace(permissions(), io.api)
  await reloaded.loadBusiness(refreshed, 'dingTalk:dingTalkMessage', 'corp')
  assert.equal(reloaded.draft.value.id, existing.id)
  assert.match(reloaded.draft.value.templateJson, /公司私有正文/)
  reloaded.draft.value.templateJson = '{"message":"只改工作通知","agentId":"old-agent"}'
  assert.equal(await reloaded.saveTemplate(), true)
  const savedWork = io.records.get('actual-topic/notifier-dingTalk')
  assert.equal(savedWork.channel.id, work.channel.id)
  assert.equal(savedWork.channel.channelKey, undefined)
  assert.equal(savedWork.channel.state, 'disabled')
  assert.equal(savedWork.template.id, existing.id)
  assert.equal(savedWork.template.template.message, '只改工作通知')
  assert.deepEqual(io.records.get('actual-topic/notifier-dingTalk/robot'), newRobot)
})

test('an empty robot provider previews defaults despite work or removed robot bindings', async () => {
  const robot = 'dingTalk:dingTalkRobotWebHook'
  const configs = [config('corp', 'dingTalk', 'dingTalkMessage')]
  const io = mockApi(configs)
  const work = item('actual-topic', template({
    type: 'dingTalk', provider: 'dingTalkMessage', configId: 'corp', template: { message: '工作通知正文', agentId: '42' },
  }))
  work.channel.channelConfiguration.notifierId = 'corp'
  io.records.set('actual-topic/notifier-dingTalk', work)
  const removed = {
    id: 'removed-channel', channelProvider: 'notifier-dingTalk', channelKey: 'removed',
    channelConfiguration: { templateId: 'removed-template', notifierId: 'removed' },
  }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  for (const [channels, requested] of [[[work.channel], undefined], [[work.channel, removed], 'removed']]) {
    await workspace.loadBusiness({ ...business(), channels }, robot, requested)
    assert.equal(workspace.configState.value, 'empty')
    assert.equal(workspace.detailState.value, 'ready')
    assert.equal(workspace.isDefault.value, true)
    assert.equal(workspace.draft.value.configId, '')
    assert.equal(workspace.canSave.value, false)
    assert.equal(await workspace.saveTemplate(), false)
  }
  assert.equal(io.calls.some(([method]) => method === 'getBusinessTemplate' || method.startsWith('saveBusiness')), false)
  configs.push(config('new-robot', 'dingTalk', 'dingTalkRobotWebHook'))
  await workspace.refreshConfigs()
  assert.equal(workspace.configState.value, 'ready')
  assert.equal(workspace.detailState.value, 'ready')
  assert.equal(workspace.draft.value.configId, 'new-robot')
  assert.equal(workspace.canSave.value, true)
})

test('unconfigured DingTalk work notifications preview defaults without querying a robot binding', async () => {
  const robotProvider = 'dingTalkRobotWebHook'
  const io = mockApi(['robot-a', 'robot-b'].map(id => config(id, 'dingTalk', robotProvider)))
  const robot = item('actual-topic', template({
    type: 'dingTalk', provider: robotProvider, configId: 'robot-a',
    template: { messageType: 'text', text: { content: '群机器人已保存正文' } },
  }), { channelKey: 'robot-a' })
  const topic = { ...business(), channels: [robot.channel] }
  io.records.set('actual-topic/notifier-dingTalk/robot-a', robot)
  const workspace = useTemplateWorkspace(permissions(), io.api)

  await workspace.loadBusiness(topic, `dingTalk:${robotProvider}`, 'robot-a')
  assert.equal(workspace.draft.value.id, robot.template.id)
  await workspace.loadBusiness(topic, 'dingTalk:dingTalkMessage')

  assert.equal(workspace.configState.value, 'empty')
  assert.equal(workspace.detailState.value, 'ready')
  assert.equal(workspace.isDefault.value, true)
  assert.equal(workspace.draft.value.configId, '')
  assert.equal(workspace.canSave.value, false)
  assert.deepEqual(io.calls.filter(([method]) => method === 'getBusinessTemplate'), [
    ['getBusinessTemplate', topic.id, 'notifier-dingTalk', 'robot-a'],
  ])
})

test('robot tabs keep independent drafts, then save and reload both managed templates', async () => {
  const robot = 'dingTalk:dingTalkRobotWebHook'
  const io = mockApi(['robot-a', 'robot-b'].map(id => config(id, 'dingTalk', 'dingTalkRobotWebHook')))
  const workspace = useTemplateWorkspace(permissions(), io.api)
  const topic = business()
  await workspace.loadBusiness(topic, robot)
  assert.equal(workspace.draft.value.configId, 'robot-a')
  await workspace.loadBusiness(topic, robot, 'robot-b')
  assert.equal(workspace.draft.value.configId, 'robot-b')
  assert.equal(workspace.dirty.value, false)
  workspace.draft.value.templateJson = '{"messageType":"text","text":{"content":"正在编辑"}}'
  await workspace.loadBusiness(topic, robot, 'robot-a')
  assert.equal(workspace.draft.value.configId, 'robot-a')
  assert.doesNotMatch(workspace.draft.value.templateJson, /正在编辑/)
  assert.equal(workspace.dirty.value, false)
  workspace.draft.value.templateJson = '{"messageType":"text","text":{"content":"A 群模板"}}'
  assert.equal(await workspace.saveTemplate(), true)
  await workspace.loadBusiness(topic, robot, 'robot-b')
  assert.match(workspace.draft.value.templateJson, /正在编辑/)
  assert.equal(await workspace.saveTemplate(), true)
  const saved = [io.records.get('actual-topic/notifier-dingTalk/robot-a'), io.records.get('actual-topic/notifier-dingTalk/robot-b')]
  assert.notEqual(saved[0].template.id, saved[1].template.id)
  const reloaded = useTemplateWorkspace(permissions(), io.api)
  await reloaded.loadBusiness({ ...topic, channels: saved.map(item => item.channel) }, robot, 'robot-a')
  assert.match(reloaded.draft.value.templateJson, /A 群模板/)
  await reloaded.loadBusiness({ ...topic, channels: saved.map(item => item.channel) }, robot, 'robot-b')
  assert.match(reloaded.draft.value.templateJson, /正在编辑/)
})

test('unconfigured Webhook previews defaults without querying a stale business binding', async () => {
  const io = mockApi()
  const legacy = item('actual-topic', template({
    type: 'webhook', provider: 'http', configId: 'removed-hook', template: { body: '{}' },
  }))
  const topic = { ...business(), channels: [{ ...legacy.channel, channelKey: 'removed-hook' }] }
  io.records.set('actual-topic/notifier-webhook/removed-hook', legacy)
  const workspace = useTemplateWorkspace(permissions(), io.api)

  await workspace.loadBusiness(topic, 'webhook:http')

  assert.equal(workspace.configState.value, 'empty')
  assert.deepEqual(io.calls.filter(([method]) => method === 'getBusinessTemplate'), [])
  assert.equal(workspace.detailState.value, 'ready')
  assert.equal(workspace.isDefault.value, true)
  assert.equal(workspace.draft.value.configId, '')
  assert.equal(workspace.canSave.value, false)
})

test('Webhook saves a second credential without changing a binding with an existing custom key', async () => {
  const io = mockApi(['hook-a', 'hook-b'].map(id => config(id, 'webhook', 'http')))
  const previous = item('actual-topic', template({
    id: 'stpl_existing', type: 'webhook', provider: 'http', configId: 'hook-a', template: { body: '{"route":"A"}' },
  }), { channelKey: 'custom-a' })
  io.records.set('actual-topic/notifier-webhook/custom-a', previous)
  io.api.queryTemplates = async () => ({ data: [previous.template] })
  const topic = { ...business(), channels: [previous.channel] }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(topic, 'webhook:http', 'hook-a')
  assert.equal(workspace.draft.value.id, previous.template.id)
  assert.ok(io.calls.some(call => call[0] === 'getBusinessTemplate' && call[3] === 'custom-a'))
  await workspace.loadBusiness(topic, 'webhook:http', 'hook-b')
  workspace.draft.value.templateJson = '{"body":"{\\"route\\":\\"B\\"}"}'
  assert.equal(await workspace.saveTemplate(), true)
  assert.equal(io.records.get('actual-topic/notifier-webhook/hook-b').template.configId, 'hook-b')
  assert.deepEqual(io.records.get('actual-topic/notifier-webhook/custom-a'), previous)
})

test('a failed instance read or an old backend returning the default never enables a template write', async () => {
  for (const failure of ['forbidden', 'error']) {
    const io = mockApi([config('hook', 'webhook', 'http')])
    io.api.getBusinessTemplate = async () => {
      if (failure === 'forbidden') throw new NotificationRequestError('forbidden')
      return item('actual-topic', template({ type: 'webhook', provider: 'http', configId: 'other-hook' }))
    }
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(business(), 'webhook:http', 'hook')
    assert.equal(workspace.detailState.value, failure)
    assert.equal(await workspace.saveTemplate(), false)
    assert.equal(io.calls.some(call => call[0].startsWith('saveBusiness')), false)
  }
})

test('forbidden queries and broken template references stay errors instead of prototype defaults', async () => {
  for (const failure of ['forbidden', 'missing', 'wrong-id']) {
    const io = mockApi()
    const selected = business()
    selected.channels = [{ channelProvider: 'notifier-email', channelConfiguration: { templateId: 'stored-template' } }]
    io.api.getBusinessTemplate = async () => {
      if (failure === 'forbidden') throw { response: { status: 403 } }
      if (failure === 'missing') return undefined
      return item('actual-topic', template({ id: 'unexpected' }), { channelConfiguration: { templateId: 'stored-template' } })
    }
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(selected, 'email:embedded')
    assert.equal(workspace.detailState.value, failure === 'forbidden' ? 'forbidden' : 'error')
    assert.equal(workspace.draft.value, undefined)
    assert.equal(workspace.isDefault.value, false)
    assert.equal(await workspace.saveTemplate(), false)
  }
})

test('a confirmed business departure clears all its channel drafts and a cancelled edit restores only this channel', async () => {
  const io = mockApi([config(), config('http', 'webhook', 'http')])
  const workspace = useTemplateWorkspace(permissions(), io.api)
  const selected = business(null)
  await workspace.loadBusiness(selected, 'email:embedded')
  const baseline = workspace.draft.value.text
  workspace.draft.value.text = '邮件修改'
  await workspace.loadBusiness(selected, 'webhook:http')
  const webhook = workspace.draft.value.templateJson
  workspace.draft.value.templateJson = '{"body":"草稿"}'
  await workspace.discardDraft()
  assert.equal(workspace.draft.value.templateJson, webhook)
  assert.equal(workspace.hasDirtyDrafts.value, true)
  workspace.discardBusinessDrafts()
  assert.equal(workspace.hasDirtyDrafts.value, false)
  await workspace.loadBusiness(business(null, 'scene'), 'email:embedded')
  await workspace.loadBusiness(selected, 'email:embedded')
  assert.equal(workspace.draft.value.text, baseline)
})

test('restore default retains persisted identity and config, and cancellation recovers actual saved content', async () => {
  const io = mockApi()
  io.records.set('actual-topic/notifier-email', item())
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded')
  workspace.restoreDefault()
  assert.notEqual(workspace.draft.value.subject, '真实标题')
  assert.equal(workspace.draft.value.id, 'stored-template')
  assert.equal(workspace.draft.value.configId, 'smtp')
  assert.equal(workspace.dirty.value, true)
  await workspace.discardDraft()
  assert.equal(workspace.draft.value.subject, '真实标题')
  assert.equal(workspace.draft.value.variables[0].defaultValue, '真实保存值')
})

test('late business responses cannot replace a later channel selection', async () => {
  const io = mockApi([config(), config('http', 'webhook', 'http')])
  let finish
  io.api.getBusinessTemplate = (id, channel) => channel === 'notifier-email'
    ? new Promise(resolve => { finish = resolve }) : Promise.resolve(undefined)
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadCatalog()
  const pending = workspace.loadBusiness(business(), 'email:embedded')
  while (!finish) await new Promise(resolve => setImmediate(resolve))
  await workspace.loadBusiness(business(), 'webhook:http')
  finish(item())
  await pending
  assert.equal(workspace.channelId.value, 'webhook:http')
  assert.equal(workspace.draft.value.type, 'webhook')
})

test('unknown providers with successful empty metadata have editable clean empty drafts', async () => {
  const io = mockApi([config('extension', 'extension', 'custom')])
  io.api.queryTypes = async () => [{ id: 'extension', name: '扩展' }]
  io.api.queryProviders = async () => [{ id: 'custom', name: '自定义' }]
  io.api.getTemplateMetadata = async () => undefined
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null, 'unknown-business'), 'extension:custom')
  assert.equal(workspace.metadata.value, undefined)
  assert.equal(workspace.metadataState.value, 'ready')
  assert.equal(workspace.isDefault.value, false)
  assert.equal(workspace.hasContent.value, false)
  assert.equal(workspace.dirty.value, false)
  workspace.draft.value.templateJson = '{"custom":"value"}'
  assert.equal(await workspace.saveTemplate(), true)
})

test('failed first save retains its draft without making another creation request', async () => {
  const io = mockApi()
  io.api.saveBusinessTemplates = async (...args) => { io.calls.push(['saveBusinessTemplates', ...clone(args)]); throw new Error('connection lost') }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null), 'email:embedded')
  workspace.draft.value.text = '仍保留的编辑'
  assert.equal(await workspace.saveTemplate(), false)
  await Promise.resolve()
  assert.equal(workspace.saveState.value, 'error')
  assert.equal(workspace.business.value.id, undefined)
  assert.equal(workspace.draft.value.text, '仍保留的编辑')
  assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplates').length, 1)
  assert.equal(workspace.saveOutcomeUnknown.value, true)
  assert.equal(await workspace.saveTemplate(), false)
  assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplates').length, 1)
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.equal(workspace.saveOutcomeUnknown.value, true)
  workspace.resetBusinessIdentity(business(null))
  assert.equal(workspace.saveOutcomeUnknown.value, false)
})

test('a malformed first-save success locks retries, while a definite backend rejection remains retryable', async () => {
  for (const mode of ['missing-response', 'missing-id', 'rejected']) {
    const io = mockApi()
    io.api.saveBusinessTemplates = async () => {
      if (mode === 'rejected') throw { response: { status: 403 } }
      return mode === 'missing-response' ? undefined : { provider: {}, channels: [] }
    }
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(business(null), 'email:embedded')
    assert.equal(await workspace.saveTemplate(), false)
    assert.equal(workspace.saveOutcomeUnknown.value, mode !== 'rejected')
    assert.equal(workspace.canSave.value, mode === 'rejected')
    assert.equal(workspace.business.value.id, undefined)
  }
})

test('first-save gateway, server and timeout failures lock repeated creation despite explicit failure flags', async () => {
  const failures = [
    ...[408, 499, 500, 502, 503, 504, 520, 521, 522, 523, 524].map(status => ({ response: { status, data: { success: false, status } } })),
    { success: false, status: 502 },
    { success: false, status: 504, data: { status: 400 } },
    { response: { status: 502, data: { success: false, status: 400 } } },
    { success: false },
  ]
  for (const failure of failures) {
    const io = mockApi()
    io.api.saveBusinessTemplates = async (...args) => {
      io.calls.push(['saveBusinessTemplates', ...clone(args)])
      throw new NotificationRequestError('error', failure)
    }
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(business(null), 'email:embedded')
    workspace.draft.value.text = '连接中断后仍保留的编辑'
    assert.equal(await workspace.saveTemplate(), false, JSON.stringify(failure))
    assert.equal(workspace.saveOutcomeUnknown.value, true, JSON.stringify(failure))
    assert.equal(workspace.canSave.value, false)
    assert.equal(workspace.draft.value.text, '连接中断后仍保留的编辑')
    assert.equal(await workspace.saveTemplate(), false)
    assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplates').length, 1)
    assert.equal(workspace.business.value.id, undefined)
  }
})

test('definite HTTP and platform-envelope client rejections allow a corrected first save to retry', async () => {
  const failures = [
    ...[400, 401, 403, 409, 422].map(status => ({ response: { status } })),
    { success: false, status: 400, message: 'error.template_type_mismatch' },
    { success: false, status: 403, message: 'error.access_denied' },
  ]
  for (const failure of failures) {
    const io = mockApi()
    const save = io.api.saveBusinessTemplates
    let rejected = false
    io.api.saveBusinessTemplates = async (...args) => {
      if (!rejected) {
        rejected = true
        io.calls.push(['saveBusinessTemplates', ...clone(args)])
        throw new NotificationRequestError('error', failure)
      }
      return save(...args)
    }
    const workspace = useTemplateWorkspace(permissions(), io.api)
    await workspace.loadBusiness(business(null), 'email:embedded')
    assert.equal(await workspace.saveTemplate(), false, JSON.stringify(failure))
    assert.equal(workspace.saveOutcomeUnknown.value, false, JSON.stringify(failure))
    assert.equal(workspace.canSave.value, true)
    workspace.draft.value.subject = '修正后的模板'
    assert.equal(await workspace.saveTemplate(), true)
    assert.equal(io.calls.filter(([name]) => name === 'saveBusinessTemplates').length, 2)
    assert.equal(workspace.business.value.id, 'generated-topic-id')
  }
})

test('available variables include unused backend fields without adding them to stored declarations', async () => {
  const io = mockApi()
  io.records.set('actual-topic/notifier-email', item())
  io.api.queryBusinessVariables = async () => [{ id: 'unusedField', name: '后端未使用字段', type: 'date', required: true }, { id: 'message', name: '后端名称' }]
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded')
  assert.equal(workspace.availableVariables.value.find(value => value.id === 'detail.unusedField').required, true)
  assert.equal(workspace.availableVariables.value.find(value => value.id === 'message').name, '消息')
  assert.equal(workspace.draft.value.variables.some(value => value.id === 'unusedField'), false)
  workspace.draft.value.variables[0].name = '当前编辑名称'
  assert.equal(workspace.availableVariables.value.find(value => value.id === 'message').name, '当前编辑名称')
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.ok(workspace.availableVariables.value.some(value => value.id === 'notifyTime'))
})

test('partial provider failures keep successful channels and an explicit reload refreshes choices without losing drafts', async () => {
  const io = mockApi()
  let failed = true
  let queried = 0
  io.api.queryProviders = async type => {
    ++queried
    if (failed && type === 'sms') throw new Error('SMS directory unavailable')
    return channelProviders[type]
  }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.equal(workspace.catalogState.value, 'error')
  assert.ok(workspace.channels.value.some(value => value.id === 'email:embedded'))
  assert.equal(workspace.channels.value.some(value => value.id === 'sms:aliyunSms'), false)
  workspace.draft.value.text = '重读目录仍保留'
  failed = false
  await workspace.reloadCatalog()
  assert.equal(workspace.catalogState.value, 'ready')
  assert.ok(workspace.channels.value.some(value => value.id === 'sms:aliyunSms'))
  assert.equal(workspace.draft.value.text, '重读目录仍保留')
  assert.equal(queried, channelTypes.length * 2)
  assert.equal(io.calls.filter(([name]) => name === 'queryAllConfigs').length, 2)
})

test('channel-wide template lists survive business switches and save upserts only the current actual template', async () => {
  const io = mockApi()
  io.records.set('actual-topic/notifier-email', item())
  io.api.queryTemplates = async () => { io.calls.push(['queryTemplates']); return { data: [template(), template({ id: 'other-business-template' }), template({ id: 'foreign', provider: 'other' })] } }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded')
  assert.deepEqual(workspace.templates.value.map(value => value.id), ['stored-template', 'other-business-template'])
  await workspace.loadBusiness(business('scene-topic', 'scene'), 'email:embedded')
  assert.deepEqual(workspace.templates.value.map(value => value.id), ['stored-template', 'other-business-template'])
  await workspace.loadBusiness(business(), 'email:embedded')
  assert.equal(io.calls.filter(([name]) => name === 'queryTemplates').length, 1)
  workspace.draft.value.subject = '单条更新'
  assert.equal(await workspace.saveTemplate(), true)
  assert.equal(workspace.templates.value.length, 2)
  assert.equal(workspace.templates.value.find(value => value.id === 'other-business-template').name, '真实邮件')
  assert.equal(workspace.templates.value.find(value => value.id === 'stored-template').template.subject, '单条更新')
})

test('template-list failure stays separate from the valid single-business template detail', async () => {
  const io = mockApi()
  io.records.set('actual-topic/notifier-email', item())
  io.api.queryTemplates = async () => { throw new Error('list offline') }
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded')
  assert.equal(workspace.listState.value, 'error')
  assert.equal(workspace.detailState.value, 'ready')
  assert.equal(workspace.draft.value.subject, '真实标题')
  assert.equal(workspace.isDefault.value, false)
})

test('a completed save updates its original business without replacing a later selection', async () => {
  const io = mockApi()
  let finish
  io.api.saveBusinessTemplates = async (_provider, payload) => new Promise(resolve => {
    finish = () => {
      const saved = clone(payload)
      saved.provider.id = 'late-saved-topic'
      saved.channels[0].channel.providerId = 'late-saved-topic'
      saved.channels[0].template.id = 'late-saved-template'
      saved.channels[0].channel.channelConfiguration.templateId = 'late-saved-template'
      resolve(saved)
    }
  })
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(null), 'email:embedded')
  const pending = workspace.saveTemplate()
  await Promise.resolve()
  await workspace.loadBusiness(business(null, 'scene'), 'email:embedded')
  finish()
  assert.equal(await pending, true)
  assert.equal(workspace.business.value.provider, 'scene')
  assert.equal(workspace.business.value.id, undefined)
  assert.equal(workspace.entry.value.existing, false)
  await workspace.loadBusiness(business(null), 'email:embedded')
  assert.equal(workspace.business.value.id, 'late-saved-topic')
  assert.equal(workspace.draft.value.id, 'late-saved-template')
})

test('restoring defaults keeps names descriptions recipients and app selections', async () => {
  const io = mockApi()
  const saved = template({ name: '我的模板名', description: '我的描述', template: { subject: '定制', text: '定制正文', sendTo: ['${receiver}'], attachments: [{ name: 'old.pdf', location: 'file-id' }] }, variableDefinitions: [{ id: 'receiver', name: '接收人' }] })
  io.records.set('actual-topic/notifier-email', item('actual-topic', saved))
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadBusiness(business(), 'email:embedded')
  workspace.restoreDefault()
  assert.equal(workspace.draft.value.name, '我的模板名')
  assert.equal(workspace.draft.value.description, '我的描述')
  assert.deepEqual(workspace.draft.value.sendTo, ['${receiver}'])
  assert.ok(workspace.draft.value.variables.some(value => value.id === 'receiver'))
  assert.deepEqual(workspace.draft.value.attachments, [])
  const corp = template({ type: 'weixin', provider: 'corpMessage', configId: 'corp', template: { agentId: 'actual-agent', toUser: ['actual-user'], toParty: ['actual-org'], toTag: ['actual-tag'], message: '定制' } })
  io.records.set('actual-topic/notifier-weixin', item('actual-topic', corp))
  await workspace.loadBusiness(business(), 'weixin:corpMessage')
  workspace.restoreDefault()
  const value = JSON.parse(workspace.draft.value.templateJson)
  assert.equal(value.agentId, 'actual-agent')
  assert.deepEqual(value.toUser, ['actual-user'])
  assert.deepEqual(value.toParty, ['actual-org'])
  assert.deepEqual(value.toTag, ['actual-tag'])
})

test('independent old template links read and save the actual ID without any business request', async () => {
  const io = mockApi()
  const workspace = useTemplateWorkspace(permissions(), io.api)
  await workspace.loadChannel('email:embedded', 'independent-id')
  assert.equal(workspace.business.value, undefined)
  assert.equal(workspace.draft.value.id, 'independent-id')
  workspace.draft.value.subject = '独立模板修改'
  assert.equal(await workspace.saveTemplate(), true)
  assert.equal(io.calls.find(([name]) => name === 'updateTemplate')[1].id, 'independent-id')
  assert.equal(io.calls.some(([name]) => ['getBusinessTemplate', 'saveBusinessTemplate', 'saveBusinessTemplates'].includes(name)), false)
})

test('template HTTP metadata accepts absence and empty properties while failures remain explicit', async () => {
  httpCalls.length = 0; httpFailure = undefined; httpResult = {}
  assert.deepEqual(await messageNotificationApi.getTemplateMetadata('extension/type', 'custom?provider'), { properties: [] })
  assert.equal(httpCalls[0][1], '/notifier/template/extension%2Ftype/custom%3Fprovider/config/metadata')
  httpResult = null
  assert.equal(await messageNotificationApi.getTemplateMetadata('webhook', 'http'), undefined)
  assert.equal(await messageNotificationApi.getBusinessTemplate('actual/id', 'notifier-webhook', 'my/key & hook'), undefined)
  assert.equal(httpCalls.at(-1)[1], '/notify/channel/actual%2Fid/notifier-webhook/_query-with-template?channelKey=my%2Fkey%20%26%20hook')
  httpFailure = { response: { status: 403 } }
  await assert.rejects(messageNotificationApi.getBusinessTemplate('actual/id', 'notifier-email'), error => error.kind === 'forbidden')
  httpFailure = undefined; httpResult = { channel: {}, template: null }
  await assert.rejects(messageNotificationApi.getBusinessTemplate('actual/id', 'notifier-email'))
})
