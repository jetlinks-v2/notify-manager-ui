import { createApp, defineComponent, h, reactive } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { createPinia } from 'pinia'
import md5 from 'crypto-js/md5'
import { useAuthStore } from '@jetlinks-web-core/store/auth'
import { useSystemStore } from '@jetlinks-web-core/store/system'
import { trialRecords, officialWireMetadata } from './trialFixtures.mjs'
import { useMenuStore } from '@jetlinks-web-core/store/menu'
import AntDesign from 'ant-design-vue'
import { AIcon, BadgeStatus, ProTable, PermissionButton, ConfigProvider, Ellipsis } from '@jetlinks-web/components'
import { usePermissionContext } from '@jetlinks-web/hooks'
import { request as notificationRequest } from '@jetlinks-web/core'
import i18n from '@jetlinks-web-core/locales'
import FullPage from '@jetlinks-web-core/layout/FullPage.vue'
import ContentPanel from '@jetlinks-web-core/components/ContentPanel/index.vue'
import SwitchGroup from '@jetlinks-web-core/components/SwitchGroup'
import TableActions, { TableActionsItem } from '@jetlinks-web-core/components/TableActions'
import CloudEmpty from '@jetlinks-web-core/components/CloudEmpty/index.vue'
import JlDrawerShell from '@jetlinks-web-core/components/JlDrawerShell/index.vue'
import KvGrid from '@jetlinks-web-core/components/KvGrid/index.vue'
import CodeBlock from '@jetlinks-web-core/components/CodeBlock/index.vue'
import EqualHeightColumns from '@jetlinks-web-core/components/EqualHeightColumns/index.vue'
import DetailHeader from '@jetlinks-web-core/components/DetailHeader/index.vue'
import Editable from '@jetlinks-web-core/components/Editable/index.vue'
import StatusPill from '@jetlinks-web-core/components/StatusPill/index.vue'
import StickyActionBar from '@jetlinks-web-core/components/StickyActionBar/index.vue'
import JlConfirmDialog from '@jetlinks-web-core/components/JlConfirmDialog/index.vue'
import FileUpload from '@jetlinks-web-core/components/Upload/File/index.vue'
import Records from '../../views/system/MessageNotification/Records/index.vue'
import { notificationHistoryAdapterKey } from '../../views/system/MessageNotification/Records/recordQuery'
import { messageNotificationApi } from '../../api/notice/messageNotification'
import { dingTalkMemberApi, wechatMemberApi } from '../../api/notice/wechatMembers'
import fixtures from './fixtures.mjs'
import templateDirectoryFixture from '../messageNotificationTemplateDirectoryFixture.mjs'
import { channelTypes, channelProviders, channelWireMetadata, extensionType, extensionProviders, extensionMetadata } from '../messageNotificationChannelFixtures.mjs'
import { normalizeNotificationConfigMetadata } from '../../api/notice/notificationConfigMetadata'
import MetadataValueItem from '@jetlinks-web-core/components/MetadataValueItem/index.vue'
import MonacoEditor from '@jetlinks-web-core/components/MonacoEditor/monacoEditor.vue'
import '@jetlinks-web-core/style.css'
import 'ant-design-vue/dist/reset.css'
import '@jetlinks-web-core/style/components.less'

const clone = value => JSON.parse(JSON.stringify(value))
const calls = []
const failures = new Set()
const deniedPermissions = reactive(new Set())
const flags = new URLSearchParams(location.search)
const templateSaveFailure = flags.has('templateSaveFailure')
// Keep loading feedback observable without contacting a real notification service.
const writeDelay = Math.min(5000, Math.max(0, Number(flags.get('writeDelay')) || 0))
for (const operation of flags.getAll('fail')) failures.add(operation)
const configs = flags.has('fresh') ? [] : clone(fixtures.configs)
const templates = clone(fixtures.templates)
if (flags.has('unifiedTests')) {
  configs.splice(0, configs.length, ...clone(trialRecords))
  if (flags.has('missingTestSettings')) for (const config of configs) { delete config.configuration.testTemplate; delete config.configuration.agentId }
}

if (flags.has('robotSigning')) {
  configs.push(...['one', 'two', 'unsigned', 'masked'].map(id => ({
    id: `robot-${id}`, name: `robot-${id}`, type: 'dingTalk', provider: 'dingTalkRobotWebHook',
    configuration: { url: `https://fixture.example.test/robot/${id}`, ...(id === 'unsigned' ? {} : { secret: id === 'masked' ? '********' : `SECfixture-${id}` }) },
  })))
}
// Isolated saved records for checking each channel's clear-confirmation copy.
if (flags.has('clearMessages')) {
  configs.splice(0, configs.length, ...Object.keys(channelWireMetadata).map(id => {
    const [type, provider] = id.split(':')
    return { id: `clear-${type}-${provider}`, name: id, type, provider, configuration: {} }
  }))
}

const memberBindings = [{ id: 'binding-existing', userId: 'platform-existing', thirdPartyUserId: 'corp-existing', providerName: '已有对应成员' }]
if (flags.has('wechatInvalid')) memberBindings.push({ id: 'binding-invalid', userId: 'platform-other', thirdPartyUserId: 'corp-unavailable', providerName: '不可见成员' })
const platformMembers = [
  { id: 'platform-existing', name: '已对应账号', username: 'existing' },
  { id: 'platform-phone', name: '手机号对应账号', username: 'phone', telephone: '13800138000' },
  { id: 'platform-email', name: '邮箱对应账号', username: 'email', email: 'member@example.test' },
  { id: 'platform-manual', name: '手动对应账号', username: 'manual' },
  { id: 'platform-other', name: '其他平台账号', username: 'other' },
]
const corporateMembers = [
  { id: 'corp-existing', name: '已有对应成员', department: ['team'] },
  { id: 'corp-phone', name: '手机号匹配成员', mobile: '138 0013 8000', department: ['team'] },
  { id: 'corp-email', name: '邮箱匹配成员', email: 'MEMBER@example.test', department: ['other'] },
  { id: 'corp-manual', name: '待手动匹配成员', department: ['team'] },
]
if (flags.has('wechatTree')) {
  corporateMembers.find(member => member.id === 'corp-manual').department = ['team', 'other']
  corporateMembers.push({ id: 'corp-intern', name: '子部门成员', department: ['intern'], mobile: '13900001234' }, { id: 'corp-loose', name: '未分组成员甲', department: ['missing'] })
}
if (flags.has('wechat')) {
  configs.push({ id: 'corp-fixture', name: '企微隔离配置', type: 'weixin', provider: 'corpMessage', configuration: { corpId: 'fixture-corp', agentId: '1000002', corpSecret: 'fixture-only-secret' } })
  templates.push({ id: 'corp-template', name: '企业微信测试模板', type: 'weixin', provider: 'corpMessage', configId: 'corp-fixture', template: { message: '隔离测试 ${message}' }, variableDefinitions: [{ id: 'message', name: '消息内容', type: 'string', required: true }, { id: 'toUser', name: '企微成员 ID', type: 'string' }] })
}
const businessTypes = clone(flags.get('directory') === 'tree' ? templateDirectoryFixture.businessTypes : [])
if (flags.has('wechatTemplates') || flags.has('telegram')) {
  businessTypes.push(
    { id: 'wechat-device-topic', provider: 'alarm-device', name: '设备告警', state: 'enabled', channels: [] },
    { provider: 'alarm-device-relieve', name: '设备告警解除', state: 'disabled', channels: [] },
    { id: 'wechat-scene-topic', provider: 'scene', name: '场景联动', state: 'enabled', channels: [] },
    { provider: 'SystemBulletin', name: '系统公告', state: 'disabled', channels: [] },
  )
  if (flags.has('existingWechatTemplates')) {
    for (const business of businessTypes.filter(row => ['alarm-device', 'alarm-device-relieve'].includes(row.provider))) {
      business.id ??= `wechat-${business.provider}-topic`
      persistBusinessTemplate(business.id, {
        channel: { id: md5(`${business.id}||notifier-weixin`).toString(), name: business.name, channelProvider: 'notifier-weixin', state: 'disabled' },
        template: {
          name: business.name, type: 'weixin', provider: 'corpMessage', configId: 'corp-fixture',
          template: { agentId: '1000002', message: '${message}' },
        },
      })
    }
  }
}
if (flags.get('directory') === 'tree') templates.push(...clone(templateDirectoryFixture.templates))
const emailImageFixture = new URL('./email-image.png', import.meta.url).href
if (flags.has('emailImages')) {
  const email = templates.find(item => item.id === 'template-relieve')
  if (email) email.variableDefinitions = [...(email.variableDefinitions || []), { id: 'imageUrl', name: '图片地址', type: 'string', defaultValue: emailImageFixture }]
}
const businessWorkspace = flags.has('templateWorkspace')
if (businessWorkspace) {
  if (!businessTypes.length) businessTypes.push(...clone(templateDirectoryFixture.businessTypes))
  businessTypes.push({ provider: 'SystemBulletin', name: '系统公告', type: { id: 'other', name: '其他' }, state: 'disabled', channels: [] })
  if (!templates.some(item => item.id === 'template-relieve')) templates.push(...clone(templateDirectoryFixture.templates))
  for (const template of templates) {
    if (['template-relieve', 'template-maintenance'].includes(template.id)) template.configId = 'smtp-primary'
  }
  for (const business of businessTypes) business.state ??= 'disabled'
  if (!flags.has('fresh')) {
    for (const [type, provider, name] of [
      ['dingTalk', 'dingTalkMessage', '钉钉工作通知'], ['dingTalk', 'dingTalkRobotWebHook', '钉钉机器人'],
      ['weixin', 'corpMessage', '企业微信'], ['voice', 'aliyun', '语音'], ['sms', 'aliyunSms', '短信'],
      ['webhook', 'http', 'Webhook'], ['extension', 'custom', '扩展通知'],
    ]) configs.push({ id: `fixture-config-${provider}`, name, type, provider, configuration: {} })
  }
  const device = businessTypes.find(item => item.provider === 'alarm-device')
  const contents = [
    ['dingTalk', 'dingTalkMessage', { agentId: '42', message: '设备 ${detail.targetName} 产生告警：${detail.alarmConfigName}' }],
    ['weixin', 'corpMessage', { agentId: '42', message: '请检查设备 ${detail.targetName}，告警：${detail.alarmConfigName}' }],
    ['voice', 'aliyun', { templateType: 'tts', templateCode: 'TTS_FIXTURE', message: '设备 ${detail.targetName} 告警，请及时处理。', playTimes: 2 }],
    ['sms', 'aliyunSms', { code: 'SMS_FIXTURE', signName: '测试签名', message: '设备 ${detail.targetName} 发生告警：${detail.alarmConfigName}' }],
    ['webhook', 'http', { contextAsBody: false, body: '{"device":"${detail.targetName}","alarm":"${detail.alarmConfigName}"}' }],
  ]
  for (const [type, provider, content] of contents) {
    const id = `fixture-template-${provider}`
    templates.push({ id, name: `设备告警 · ${type}`, type, provider, configId: `fixture-config-${provider}`, template: content,
      variableDefinitions: [{ id: 'detail.targetName', name: '设备名称' }, { id: 'detail.alarmConfigName', name: '告警名称' }] })
    device.channels.push({ id: `fixture-channel-${type}`, providerId: device.id, channelProvider: `notifier-${type}`, state: 'enabled',
      channelConfiguration: { notifierId: `fixture-config-${provider}`, templateId: id, variables: {} } })
  }
}
if (flags.has('workRecipients')) {
  platformMembers.find(member => member.id === 'platform-phone').name = '张三'
  corporateMembers.find(member => member.id === 'corp-phone').name = '张三'
  configs.push({ id: 'ding-work-fixture', name: '钉钉隔离配置', type: 'dingTalk', provider: 'dingTalkMessage',
    configuration: { appKey: 'fixture-key', appSecret: 'fixture-secret', agentId: '42' } })
  if (flags.has('departmentTree')) {
    for (const [configId, departmentId] of [['corp-fixture', 'team'], ['ding-work-fixture', 'ding-team']]) {
      configs.find(item => item.id === configId).configuration.workNotificationRecipients = {
        departments: [{ platformId: 'org-team', externalId: departmentId }, { platformId: 'org-west-ops', externalId: 'old-department' },
          { platformId: 'old-org', externalId: 'missing-department' }], tags: [], memberIds: [],
      }
    }
  }
  if (flags.has('tagMapping')) {
    configs.find(item => item.id === 'corp-fixture').configuration.workNotificationRecipients = {
      departments: [{ platformId: 'org-team', externalId: 'team' }], memberIds: [],
      tags: [{ platformId: 'role-duty', externalId: 'tag-duty' }, { platformId: 'role-expired', externalId: 'removed-tag' },
        { platformId: 'removed-role', externalId: 'old-tag' }],
    }
  }
  for (const [topic, name] of [['work-1', '设备告警'], ['work-2', '设备告警解除'], ['work-3', '场景联动']]) {
    const provider = { 'work-1': 'alarm-device', 'work-2': 'alarm-device-relieve', 'work-3': 'scene' }[topic]
    businessTypes.push({ id: topic, provider, name, channels: [], state: 'enabled' })
    if (topic === 'work-3') continue
    for (const [type, provider, configId, old] of [
      ['weixin', 'corpMessage', 'corp-fixture', { toParty: 'legacy-dept', toUser: 'legacy-wechat' }],
      ['dingTalk', 'dingTalkMessage', 'ding-work-fixture', { departmentIdList: 'legacy-ding', toAllUser: true }],
    ]) {
      persistBusinessTemplate(topic, {
        channel: { channelProvider: `notifier-${type}`, state: topic === 'work-1' ? 'enabled' : 'disabled',
          channelConfiguration: { variables: { toUser: { source: 'relation' }, userIdList: { source: 'relation' }, business: 'keep' } } },
        template: { type, provider, configId, name, template: { ...old, agentId: '42', message: `旧正文 ${topic}` } },
      })
    }
  }
}
const histories = clone(fixtures.history)
if (flags.has('telegram')) histories.unshift({ id: 'telegram-history', notifierId: 'telegram-bot', templateId: 'telegram-template',
  notifyType: 'telegram', provider: 'bot', state: 'success', notifyTime: 1796700000000,
  receiver: ['-1001234567890123456'], callId: '-1001234567890123456:17', notifyMessage: 'Telegram 设备告警通知',
  result: { acceptance: 'message_created', messageId: '17' } })
if (flags.get('history') === 'missing') histories.splice(0, histories.length, { id: 'history-missing', state: 'error' })
if (flags.get('history') === 'long') {
  histories[0].notifyMessage = `${'设备 B 温度告警发送失败：当前温度已超出阈值，请及时检查设备运行状态。'.repeat(8)}\n第二行历史发送内容仍完整保留。`
}
if (flags.get('history') === 'pages') {
  const failed = histories.find(row => row.state === 'error')
  for (let index = 1; index <= 13; index++) histories.push({ ...clone(failed), id: `history-error-${index}`, notifyMessage: `失败通知 ${index}` })
}
function record(operation, payload) {
  calls.push([operation, clone(payload)])
  if (operation === 'deleteConfig' && flags.has('deleteReferenced')) throw { response: { status: 400, data: { status: 400, code: 'error.data.referenced', message: '当前通知配置已绑定模板，不可删除' } } }
  if (operation === 'saveBusinessTemplate' && failures.delete(`saveRecipient:${payload.providerId}`)) {
    throw new Error('Fixture recipient sync failure')
  }
  if (failures.delete(operation)) throw Object.assign(new Error(`Test failure: ${operation}`), { response: { status: 500 } })
}
const queryRows = (rows, query) => rows.filter(row => (query.terms || []).every(term => {
  const value = row[term.column]
  return !term.column || term.termType !== 'eq' || (value && typeof value === 'object' && !Array.isArray(value) ? value.value : value) === term.value
}))

function smsOptions(configId, templates, draft) {
  const account = draft ?? configs.find(config => config.id === decodeURIComponent(configId))
  const rotated = account?.configuration.accessKeyId === 'fixture-key-rotated'
  const template = rotated
    ? { templateCode: 'SMS_ROTATED', templateName: '新账号通知', templateContent: '新账号通知 ${message}' }
    : { templateCode: 'SMS_FIXTURE', templateName: '设备告警', templateContent: '设备 ${detail.targetName} 发生告警：${detail.alarmConfigName}' }
  const item = templates ? template : { signName: rotated ? '新账号签名' : '测试签名' }
  const auditStatus = failures.has('pendingSmsOptions') ? 'AUDIT_STATE_INIT' : 'AUDIT_STATE_PASS'
  return { success: true, result: [{ ...item, auditStatus }] }
}

// Direct legacy remote-option hooks are isolated too; the fixture never reaches a real service.
notificationRequest.get = async (path, params) => {
  record('remoteOption', path)
  const smsRoute = path.match(/^\/notifier\/sms\/aliyun\/([^/]+)\/(templates|signs)$/)
  if (smsRoute) return smsOptions(smsRoute[1], smsRoute[2] === 'templates')
  if (flags.has('workRecipients') && path.endsWith('/tags')) return { success: true, result: [
    { id: 'tag-duty', name: '值班员' },
    ...(flags.has('tagMapping') ? [{ id: 'tag-admin', name: '管理员' }, { id: 'tag-standby', name: '替班组' }, { id: 'tag-inspector', name: '巡检员' }] : []),
  ] }
  if (flags.has('workRecipients') && path.startsWith('/notifier/dingtalk/corp/') && path.endsWith('/departments')) {
    return { success: true, result: [{ id: 'ding-team', name: '研发组' }, { id: 'ding-other', name: '运营组' }] }
  }
  if (flags.has('dingTalkRecipients') && path.startsWith('/notifier/dingtalk/corp/')) {
    if (path.endsWith('/departments') && params?.fetchChild) {
      return { success: true, result: [{ id: '101', name: '运维部' }, { id: '102', name: '运维一组' }] }
    }
    if (path.endsWith('/users') && !failures.has('dingTalkUsers')) {
      return { success: true, result: [{ id: 'fixture-user-a', name: '测试用户甲' }, { id: 'fixture-user-b', name: '测试用户乙' }] }
    }
    return { success: false, result: [] }
  }
  if (/department|user|tag/.test(path)) return { success: true, result: [] }
  throw new Error(`Unexpected request in isolated fixture: ${path}`)
}
for (const method of ['post', 'put', 'patch', 'remove']) {
  const request = notificationRequest[method]
  notificationRequest[method] = async (path, ...args) => {
    const smsCommand = method === 'post' && path.match(/^\/notifier(?:\/([^/]+))?\/command\/(getSmsTemplates|getSmsSigns)\/_execute$/)
    if (smsCommand) {
      record('notifierCommand', path)
      return smsOptions(smsCommand[1], smsCommand[2] === 'getSmsTemplates', smsCommand[1] ? undefined : args[0])
    }
    if (templateSaveFailure && method === 'put' && /^\/notify\/channel\/.+\/_save-with-templates?$/.test(path)) {
      return request(path, ...args)
    }
    throw new Error(`Unexpected ${method} in isolated fixture: ${path}`)
  }
}
if (flags.has('workRecipients')) notificationRequest.post = async path => {
  record('recipientDirectory', path)
  if (path === '/organization/_all/tree' && flags.has('departmentTree')) return { success: true, result: [
    { id: 'org-root', name: '总公司', children: [
      { id: 'org-east', name: '东区', children: [{ id: 'org-team', name: '研发组' }, { id: 'org-east-ops', name: '同名科' }] },
      { id: 'org-west', name: '西区', children: [{ id: 'org-west-ops', name: '同名科' }] },
    ] },
  ] }
  if (path === '/organization/_all/tree') return { success: true, result: [
    { id: 'org-team', name: '研发组' }, { id: 'org-dup-one', name: '运营组' }, { id: 'org-dup-two', name: '运营组' },
  ] }
  if (path === '/role/_query/no-paging') return { success: true, result: [
    { id: 'role-duty', name: '值班员' },
    ...(flags.has('tagMapping') ? [
      { id: 'admin-east', name: '管理员' }, { id: 'admin-west', name: '管理员' },
      ...Array.from({ length: 12 }, (_, index) => ({ id: `role-${index}`, name: `班组 ${index + 1}` })),
      { id: 'role-inspector', name: '巡检员' }, { id: 'role-expired', name: '维修' },
    ] : []),
  ] }
  throw new Error(`Unexpected post in recipient fixture: ${path}`)
}
if (flags.has('emailImages')) notificationRequest.post = async (path, data) => {
  if (!path.startsWith('/file/upload')) throw new Error(`Unexpected post in image fixture: ${path}`)
  const file = data.get('file')
  record('uploadImage', { path, name: file?.name, size: file?.size })
  if (writeDelay) await new Promise(resolve => setTimeout(resolve, writeDelay))
  return { success: true, result: { id: 'email-image-fixture', accessUrl: emailImageFixture } }
}


function matchesBusinessChannel(row, channelProvider, key) {
  return row.channelProvider === channelProvider && (row.channelKey || undefined) === (key || undefined)
}

function persistBusinessChannel(providerId, value) {
  const business = businessTypes.find(row => row.id === providerId)
  if (!business) throw new Error('Business fixture not found')
  business.channels ??= []
  const index = business.channels.findIndex(row => matchesBusinessChannel(row, value.channelProvider, value.channelKey))
  const suffix = value.channelKey ? `-${value.channelKey}` : ''
  const previous = business.channels[index]
  const id = previous?.id || value.id || `fixture-channel-${providerId}-${value.channelProvider}${suffix}`
  const channel = { ...(previous && clone(previous)), ...clone(value), providerId, id, state: value.state ?? previous?.state ?? 'enabled' }
  if (index >= 0) business.channels[index] = channel
  else business.channels.push(channel)
  return channel
}

function persistBusinessTemplate(providerId, item) {
  if (!item.template) return { channel: clone(persistBusinessChannel(providerId, item.channel)), template: null }
  const business = businessTypes.find(row => row.id === providerId)
  if (!business) throw new Error('Business fixture not found')
  const { channelProvider, channelKey } = item.channel
  const previous = business.channels?.find(row => matchesBusinessChannel(row, channelProvider, channelKey))
  const suffix = channelKey ? `-${channelKey}` : ''
  const id = previous?.channelConfiguration?.templateId || `fixture-template-${providerId}-${channelProvider}${suffix}`
  const template = { ...clone(item.template), id }
  const channel = persistBusinessChannel(providerId, { ...item.channel,
    channelConfiguration: { ...item.channel.channelConfiguration, templateId: id, notifierId: template.configId } })
  const templateIndex = templates.findIndex(row => row.id === id)
  if (templateIndex >= 0) templates[templateIndex] = template
  else templates.push(template)
  return { channel: clone(channel), template: clone(template) }
}

// 失败用例通过真实请求拦截器，浏览器测试会在本地截获这两类保存请求。
const requestSaveBusinessTemplate = messageNotificationApi.saveBusinessTemplate
const requestSaveBusinessTemplates = messageNotificationApi.saveBusinessTemplates
if (templateSaveFailure) {
  const { initAxios } = await import('@jetlinks-web-core/package')
  initAxios({ axiosSettings: { filter_url: ['/notify/channel/'] } })
}

// Test-only facade replaces every mutation/read entry before any page is mounted.
Object.assign(messageNotificationApi, {
  getCurrentEmail: async () => { record('getCurrentEmail', {}); return flags.has('noEmail') ? '' : 'tester@example.test' },
  getCurrentPhone: async () => { record('getCurrentPhone', {}); return flags.has('noPhone') ? '' : '13800138000' },
  getCurrentBindings: async () => {
    record('getCurrentBindings', {})
    return flags.has('noBinding') ? [] : configs.filter(config => ['dingTalkMessage', 'corpMessage', 'officialMessage'].includes(config.provider)).map(config => ({ type: `${config.type}_${config.provider}`, provider: config.id, thirdPartyUserId: `self_${config.provider}`, providerName: '测试用户' }))
  },
  sendInline: async (configId, template, context) => { if (writeDelay) await new Promise(resolve => setTimeout(resolve, writeDelay)); record('sendInline', { configId, template, context }) },
  queryTemplateDirectory: async () => { record('queryTemplateDirectory', {}); return clone(businessTypes) },
  queryInsideMailChannel: async () => {
    record('queryInsideMailChannel', {})
    if (flags.has('wechatTemplates')) return { channelProvider: 'inside-mail', name: '站内信', state: 'enabled' }
  },
  saveBusinessChannel: async (providerId, channel) => {
    record('saveBusinessChannel', { providerId, channel })
    if (channel.state === 'enabled' && channel.channelProvider?.startsWith('notifier-') && !channel.channelConfiguration) {
      throw { status: 400, message: 'Instance must not be null' }
    }
    persistBusinessChannel(providerId, channel)
  },
  deleteBusinessChannel: async id => {
    record('deleteBusinessChannel', id)
    for (const business of businessTypes) {
      const index = business.channels?.findIndex(row => row.id === id) ?? -1
      if (index >= 0) business.channels.splice(index, 1)
    }
  },
  queryTypes: async () => { record('queryTypes', {}); return clone([...(flags.get('catalog') === 'extended' ? [...channelTypes, extensionType] : channelTypes), ...(flags.has('telegram') ? [{ id: 'telegram', name: 'Telegram' }] : [])]) },
  queryProviders: async type => { record('queryProviders', type); if (flags.get('providerError') === type) throw new Error('Provider fixture failure'); return clone(type === 'telegram' && flags.has('telegram') ? [{ id: 'bot', name: 'Telegram' }] : type === extensionType.id ? extensionProviders : flags.has('unifiedTests') && type === 'weixin' ? [...channelProviders.weixin, { id: 'officialMessage', name: '微信服务号' }] : channelProviders[type] || []) },
  queryAllConfigs: async () => { record('queryAllConfigs', {}); return clone(configs) },
  getConfigMetadata: async (type, provider) => {
    record('getConfigMetadata', { type, provider })
    if (flags.has('metadataError')) throw new Error('Metadata fixture failure')
    const metadata = clone(type === 'telegram' && flags.has('telegram')
      ? { name: 'Telegram', properties: [{ property: 'botToken', name: 'Bot token', type: { type: 'password', expands: { required: true } } }] }
      : type === extensionType.id ? extensionMetadata : flags.has('unifiedTests') && provider === 'officialMessage' ? officialWireMetadata : channelWireMetadata[`${type}:${provider}`])
    if (flags.has('legacyRobotMetadata') && type === 'dingTalk' && provider === 'dingTalkRobotWebHook') metadata.properties = metadata.properties.filter(field => field.property !== 'secret')
    return normalizeNotificationConfigMetadata(metadata)
  },
  getTemplateMetadata: async (type, provider) => { record('getTemplateMetadata', { type, provider }); if (flags.has('templateMetadataError')) throw new Error('Template metadata fixture failure'); return { name: '消息模板', properties: type === extensionType.id ? [{ id: 'title', name: '标题', valueType: { type: 'string' } }, { id: 'content', name: '正文', valueType: { type: 'string' } }] : [] } },
  queryBusinessVariables: async providerId => { record('queryBusinessVariables', providerId); return [
    { id: 'detail.targetName', name: '设备名称', type: 'string' }, { id: 'detail.alarmConfigName', name: '告警名称', type: 'string' },
    { id: 'detail.alarmTime', name: '告警时间', type: 'date', format: 'timestamp' }, { id: 'detail.relieveTime', name: '解除时间', type: 'date' },
    { id: 'detail.level', name: '告警级别', type: 'int' }, { id: 'detail.sceneName', name: '场景名称', type: 'string' },
    ...(flags.has('emailImages') ? [{ id: 'imageUrl', name: '图片地址', type: 'string' }] : []),
  ] },
  getBusinessTemplate: async (providerId, channelProvider, channelKey) => { record('getBusinessTemplate', { providerId, channelProvider, channelKey });
    const business = businessTypes.find(row => row.id === providerId)
    const channel = business?.channels?.find(row => matchesBusinessChannel(row, channelProvider, channelKey))
    return channel ? { channel: { ...clone(channel), providerId }, template: clone(templates.find(row => row.id === channel.channelConfiguration?.templateId) || null) } : undefined
  },
  saveBusinessTemplate: async (providerId, channelProvider, item) => {
    const useRequest = templateSaveFailure && failures.delete('saveBusinessTemplate')
    record('saveBusinessTemplate', { providerId, channelProvider, item })
    if (useRequest) return requestSaveBusinessTemplate(providerId, channelProvider, item)
    const saved = persistBusinessTemplate(providerId, item)
    return { ...saved, channel: { ...saved.channel, state: item.channel.state ?? 'enabled' } }
  },
  saveBusinessTemplates: async (provider, info) => {
    const useRequest = templateSaveFailure && failures.delete('saveBusinessTemplates')
    record('saveBusinessTemplates', { provider, info })
    if (useRequest) return requestSaveBusinessTemplates(provider, info)
    const business = businessTypes.find(row => !row.id && row.provider === provider)
    if (!business) throw new Error('Unsaved fixture not found')
    Object.assign(business, clone(info.provider), { id: `fixture-topic-${provider}`, channels: [] })
    return { provider: clone(business), channels: info.channels.map(item => persistBusinessTemplate(business.id, item)) }
  },
  queryConfigs: async query => { record('queryConfigs', query); return { data: clone(queryRows(configs, query)) } },
  getConfig: async id => { record('getConfig', id); return clone(configs.find(row => row.id === id)) },
  createConfig: async payload => { record('createConfig', payload); configs.push(clone(payload)) },
  updateConfig: async payload => { if (writeDelay) await new Promise(resolve => setTimeout(resolve, writeDelay)); record('updateConfig', payload); Object.assign(configs.find(row => row.id === payload.id), clone(payload)) },
  deleteConfig: async id => {
    record('deleteConfig', id)
    if (templates.some(template => template.configId === id)) throw { status: 400, message: '当前通知配置已绑定模板，不可删除' }
    const index = configs.findIndex(row => row.id === id)
    if (index >= 0) configs.splice(index, 1)
  },
  queryTemplates: async query => { record('queryTemplates', query); return { data: clone(queryRows(templates, query)) } },
  getTemplate: async id => { record('getTemplate', id); return clone(templates.find(row => row.id === id)) },
  getSendTemplate: async id => { record('getSendTemplate', id); return clone(templates.find(row => row.id === id)) },
  createTemplate: async payload => { record('createTemplate', payload); templates.push(clone(payload)) },
  updateTemplate: async payload => { record('updateTemplate', payload); Object.assign(templates.find(row => row.id === payload.id), clone(payload)) },
  deleteTemplate: async id => {
    record('deleteTemplate', id)
    if (businessTypes.some(business => business.channels?.some(channel => channel.channelConfiguration?.templateId === id))) {
      throw new Error('Fixture delivery binding still references the template')
    }
    const index = templates.findIndex(row => row.id === id)
    if (index >= 0) templates.splice(index, 1)
  },
  send: async (configId, templateId, variables) => {
    if (!flags.has('wechat') || configId !== 'corp-fixture') throw new Error('Notification sending is disabled in this browser harness')
    record('sendFixture', { configId, templateId, variables })
  },
})
// Replace every member endpoint before mounting; no test member can reach real services.
Object.assign(wechatMemberApi, {
  departments: async id => { record('memberDepartments', id); return [{ id: 'all', name: '全部测试部门', children: [{ id: 'team', name: '研发组', ...(flags.has('wechatTree') ? { children: [{ id: 'intern', name: '实习组' }] } : {}) }, { id: 'other', name: '运营组' }] }] },
  members: async id => { record('members', id); return clone(corporateMembers) },
  users: async (pageIndex, pageSize) => { record('memberUsers', { pageIndex, pageSize }); return { data: clone(platformMembers.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize)), total: platformMembers.length } },
  bindings: async id => { if (flags.has('wechat') && writeDelay) await new Promise(resolve => setTimeout(resolve, writeDelay)); record('memberBindings', id); return clone(memberBindings) },
  bind: async (configId, changes) => {
    if (writeDelay) await new Promise(resolve => setTimeout(resolve, writeDelay))
    record('bindMembers', { configId, changes })
    changes.forEach(change => {
      const index = memberBindings.findIndex(binding => binding.id === change.id)
      if (index >= 0) memberBindings.splice(index, 1)
      memberBindings.push({ ...clone(change), id: `binding-${change.userId}` })
    })
  },
  unbind: async id => { record('unbindMember', id); const index = memberBindings.findIndex(binding => binding.id === id); if (index >= 0) memberBindings.splice(index, 1) },
})

if (flags.has('workRecipients')) {
  const dingTalkMembers = [{ id: 'ding-zhang', name: '张三' }]
  Object.assign(dingTalkMemberApi, {
    departments: async () => {
      const children = [{ id: 'ding-team', name: '研发组' }, { id: 'ding-other', name: '运营组' }]
      return flags.has('departmentTree') ? [{ id: 'ding-root', name: '钉钉通讯录', children }] : children
    },
    members: async () => clone(dingTalkMembers),
    users: wechatMemberApi.users,
    bindings: async () => clone(memberBindings.filter(binding => dingTalkMembers.some(member => member.id === binding.thirdPartyUserId))),
    bind: wechatMemberApi.bind,
  })
}

const historyAdapter = {
  available: flags.get('history') !== 'unavailable',
  query: async query => {
    calls.push(['queryHistory', clone(query)])
    const flat = query.terms.flatMap(term => term.terms || [term])
    const rows = queryRows(histories, { terms: flat })
    return { data: clone(rows.slice(query.pageIndex * query.pageSize, (query.pageIndex + 1) * query.pageSize)), total: rows.length }
  },
  count: async query => {
    record('countHistory', query)
    const rows = queryRows(histories, { terms: (query.terms || []).flatMap(term => term.terms || [term]) })
    const counts = { all: rows.length, success: 0, error: 0, retrying: 0, cancel: 0 }
    rows.forEach(row => counts[typeof row.state === 'string' ? row.state : row.state.value]++)
    return counts
  },
}
const router = createRouter({ history: createMemoryHistory(), routes: [
  { path: '/records', name: 'system/MessageNotification/Records', component: Records },
  { path: '/channels', name: 'system/MessageNotification/Channels', component: () => import('../../views/system/MessageNotification/Channels/index.vue') },
  { path: '/templates', name: 'system/MessageNotification/Templates', component: () => import('../../views/system/MessageNotification/Templates/index.vue') },
] })
const fixturePermission = code => !deniedPermissions.has(String(code)) && !(flags.get('permission') === 'no-template' && String(code).includes('/Templates')) && !(flags.get('permission') === 'no-send' && String(code).endsWith(':action')) && flags.get('permission') !== 'denied' && !(flags.get('permission') === 'read' && String(code).endsWith(':add')) && !(flags.get('permission') === 'no-bind' && String(code).endsWith(':bind'))
const Root = defineComponent({ setup() {
  usePermissionContext({ hasPermission: fixturePermission })
  // 页面与产品列表共用项目默认面板；隔离环境也提供同一布局契约。
  return () => h(ConfigProvider, { TableConfig: { pagination: { pageSize: 12 } } }, () => h(ContentPanel, { fill: true }, () => h(RouterView)))
} })
const app = createApp(Root)
app.use(createPinia()).use(AntDesign).use(i18n).use(router)
useAuthStore().hasPermission = fixturePermission
if (flags.has('unifiedTests')) useSystemStore().layout.title = '隔离验证平台'
useMenuStore().jumpPage = (name, options) => router.push({ name, ...options })
for (const [name, component] of Object.entries({ AIcon, FullPage, ContentPanel, SwitchGroup, TableActions, TableActionsItem,
  CloudEmpty, JlDrawerShell, KvGrid, CodeBlock, EqualHeightColumns, DetailHeader, Editable, StatusPill, StickyActionBar, JlConfirmDialog, FileUpload, MetadataValueItem, MonacoEditor,
  'j-pro-table': ProTable, 'j-permission-button': PermissionButton, 'j-badge-status': BadgeStatus, 'j-ellipsis': Ellipsis })) app.component(name, component)
app.provide(notificationHistoryAdapterKey, historyAdapter)
i18n.global.locale.value = 'zh'
window.__notificationSmoke = { calls, router, configs, templates, businessTypes, failures, i18n, memberBindings, deniedPermissions }
await router.push(location.hash.slice(1) || '/records')
await router.isReady()
app.mount('#notification-test-root')
document.documentElement.dataset.notificationSmoke = 'ready'

const style = document.createElement('style')
style.textContent = 'body{margin:0;padding:var(--space-4);background:var(--bg-sunken);font-family:Arial,sans-serif}#notification-test-root{min-width:0;max-width:100%}'
document.head.append(style)
