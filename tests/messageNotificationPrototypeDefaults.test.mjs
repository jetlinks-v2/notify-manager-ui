import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { transformSync } from 'esbuild'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '..')
const templates = resolve(root, 'views/system/MessageNotification/Templates')
const cache = new Map()

// 执行真实默认工厂、既有 provider 归一化和 payload mapper，不用测试替身重写业务逻辑。
function load(filename) {
  if (cache.has(filename)) return cache.get(filename)
  const { code } = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => {
    if (name.startsWith('.')) {
      const path = resolve(dirname(filename), name)
      return load(existsSync(`${path}.ts`) ? `${path}.ts` : resolve(path, 'index.ts'))
    }
    return require(name)
  }, module, module.exports)
  cache.set(filename, module.exports)
  return module.exports
}

const defaults = load(resolve(templates, 'definition/templateDefaults.ts'))
const model = load(resolve(templates, 'model.ts'))
const { notificationChannels } = load(resolve(templates, '../shared/catalog.ts'))
const business = (provider, name = provider) => ({ id: null, provider, name })
const channel = id => notificationChannels.find(value => value.id === id)
const create = (provider, id = 'email:embedded', variables = [], translate) => defaults.createPrototypeTemplate(business(provider), channel(id), variables, translate)
const usedVariables = record => [...JSON.stringify(record.template).matchAll(/\$\{([^}]+)\}/g)].map(match => match[1])
const supportedBusinesses = ['alarm-device', 'alarm-device-relieve', 'aiComplianceAlarm', 'aiSecurityAlarm', 'scene', 'SystemBulletin']

test('设备告警及解除的完整默认变量目录都有名称，不回退为字段路径', () => {
  for (const provider of ['alarm-device', 'alarm-device-relieve']) {
    const available = defaults.prototypeAvailableVariables(business(provider), [])
    for (const variable of available) {
      assert.ok(variable.name?.trim(), variable.id)
      assert.notEqual(variable.name, variable.id, variable.id)
      assert.notEqual(variable.name, variable.i18nName, variable.id)
    }
    for (const id of ['targetType', 'sourceType', 'sourceName', 'productId', 'property', 'propertyName', 'event', 'eventText']) {
      assert.ok(available.some(variable => variable.id === `detail.${id}`), id)
    }
  }
})

test('旧模板详情字段名称按当前业务翻译，缺失翻译时保留目录名称和自定义名称', () => {
  const { resolveTemplateVariables } = load(resolve(templates, 'variables/catalog.ts'))
  const available = defaults.prototypeAvailableVariables(business('alarm-device'), [])
  const declared = [
    { id: 'propertyName', name: 'propertyName', type: 'string', expands: { retained: true } },
    { id: 'detail.productId', name: 'detail.productId' },
    { id: 'detail.sourceType', name: '用户告警源类型' },
    { id: 'custom', name: '用户自定义字段', type: 'date', format: 'yyyy' },
  ]
  const before = structuredClone(declared)
  for (const locale of ['zh', 'en', 'ja']) {
    const messages = JSON.parse(readFileSync(resolve(root, `locales/lang/${locale}.json`), 'utf8'))
    const variables = resolveTemplateVariables(available, declared, 'alarm-device', key => messages[key] || key)
    assert.equal(variables.find(variable => variable.id === 'propertyName').name, messages['NoticeCenter.template.variable.recommend.propertyName'])
    assert.equal(variables.find(variable => variable.id === 'custom').name, '用户自定义字段')
    assert.equal(variables.find(variable => variable.id === 'detail.sourceType').name, '用户告警源类型')
  }
  const fallback = resolveTemplateVariables(available, declared, 'alarm-device', key => key)
  assert.equal(fallback.find(variable => variable.id === 'detail.productId').name, '产品 ID')
  assert.equal(fallback.find(variable => variable.id === 'propertyName').name, '属性名称')
  assert.deepEqual(declared, before)
  assert.deepEqual(fallback.find(variable => variable.id === 'custom'), declared[3])
})

test('后端详情字段归一到 detail，仅解除主题推荐解除时间且保持日期格式', () => {
  const properties = [
    { id: 'targetName', name: '设备名称', type: 'string' },
    { id: 'alarmTime', name: '告警时间', type: 'long' },
    { id: 'relieveTime', name: '解除时间', type: 'date', format: 'timestamp' },
  ]
  const before = structuredClone(properties)
  for (const provider of ['alarm-device', 'alarm-device-relieve']) {
    const variables = defaults.prototypeAvailableVariables(business(provider), properties)
    assert.ok(!variables.some(value => ['targetName', 'alarmTime', 'relieveTime'].includes(value.id)))
    assert.equal(variables.filter(value => value.id === 'detail.targetName').length, 1)
    assert.equal(variables.find(value => value.id === 'detail.alarmTime').type, 'date')
    assert.equal(variables.some(value => value.id === 'detail.relieveTime'), provider === 'alarm-device-relieve')
  }
  const relieved = create('alarm-device-relieve', 'email:embedded', properties)
  assert.equal(relieved.variableDefinitions.find(item => item.id === 'detail.relieveTime').format, 'yyyy-MM-dd HH:mm:ss')
  assert.deepEqual(properties, before)
})

test('系统事件、透传异常及扩展业务的时间变量共用日期时间输出默认值', () => {
  const properties = [
    { id: 'timestamp', type: 'long' },
    { id: 'executedAt', type: 'date', format: 'timestamp', expands: { format: 'yyyy-MM-dd', keep: true } },
    { id: 'elapsed', type: 'long' },
  ]
  const before = structuredClone(properties)
  for (const provider of ['system-event', 'device-transparent-codec', 'extension']) {
    const variables = new Map(defaults.prototypeAvailableVariables(business(provider), properties).map(item => [item.id, item]))
    assert.equal(variables.get('notifyTime').expands.format, 'yyyy-MM-dd HH:mm:ss')
    assert.equal(variables.get('detail.timestamp').type, provider === 'extension' ? 'long' : 'date')
    assert.equal(variables.get('detail.executedAt').format, undefined)
    assert.deepEqual(variables.get('detail.executedAt').expands, { format: 'yyyy-MM-dd HH:mm:ss', keep: true, recommended: true })
    assert.equal(variables.get('detail.elapsed').type, 'long')
  }
  assert.deepEqual(properties, before)
})

test('场景样例包含场景 ID 和真实触发方式分类', () => {
  const examples = defaults.prototypePreviewExamples(business('scene'))
  assert.equal(examples['detail.sceneId'], 'scene-001')
  assert.equal(examples['detail.triggerType'], '设备触发')
})

test('未持久化的已知业务按精确渠道生成独立原型默认，不依赖主题变量接口', () => {
  for (const provider of supportedBusinesses) {
    for (const target of notificationChannels) {
      assert.equal(defaults.hasPrototypeTemplate(business(provider), target), true)
      const record = defaults.createPrototypeTemplate(business(provider), target, [])
      assert.equal(record.id, '')
      assert.equal(record.type, target.type)
      assert.equal(record.provider, target.provider)
      assert.ok(usedVariables(record).length > 0)
      const definitions = new Set(record.variableDefinitions.map(variable => variable.id))
      assert.ok(usedVariables(record).every(id => definitions.has(id)))
      assert.ok(record.variableDefinitions.every(variable => !Object.hasOwn(variable, 'defaultValue')))
    }
  }
})

test('未覆盖业务、相似名称及动态额外渠道不会套用其他原型默认', () => {
  for (const provider of ['system-event', 'saas-service', 'alarm-product', 'unknown', 'systembulletin']) {
    const source = business(provider, '设备告警')
    assert.equal(defaults.hasPrototypeTemplate(source, channel('email:embedded')), false)
    assert.equal(defaults.createPrototypeTemplate(source, channel('email:embedded'), []), undefined)
  }
  for (const target of [
    { ...channel('sms:aliyunSms'), id: 'sms:extension', provider: 'extension' },
    { ...channel('weixin:corpMessage'), id: 'weixin:robot', provider: 'robot' },
    { ...channel('email:embedded'), id: 'custom:embedded', type: 'custom' },
  ]) {
    assert.equal(defaults.hasPrototypeTemplate(business('alarm-device'), target), false)
    assert.equal(defaults.createPrototypeTemplate(business('alarm-device'), target, []), undefined)
  }
})

test('保留原型标题和邮件段落，删除无依据的接收人、空间、时长、处理信息及详情链接', () => {
  const record = create('alarm-device')
  assert.equal(record.template.subject, '【${detail.levelText}告警】${detail.alarmConfigName} - ${detail.targetName}')
  assert.match(record.template.text, /设备产生了一条\$\{detail.levelText\}告警，请及时处理。/)
  assert.match(record.template.text, /设备：\$\{detail.targetName\}（\$\{detail.productName\}）/)
  assert.match(record.template.text, /这封邮件由系统自动发送/)
  const relieve = create('alarm-device-relieve')
  assert.match(relieve.template.subject, /^【告警解除】/)
  assert.match(relieve.template.text, /解除时间：\$\{detail.relieveTime\}/)
  for (const source of [record, relieve]) {
    assert.doesNotMatch(JSON.stringify(source.template), /接收人|项目名称|平台名称|所在空间|触发条件|持续时长|解除方式|处理人|处理说明|https?:\/\//)
  }
})

test('AI 原型只使用确证字段，不把识别集合、文件集合或不稳定安全告警上下文猜成单值', () => {
  const incoming = ['sourceName', 'mediaChannelName', 'spaceName', 'confidence', 'image', 'video', 'item'].map(id => ({ id: `detail.${id}`, name: id }))
  const safety = create('aiSecurityAlarm', 'email:embedded', incoming)
  const compliance = create('aiComplianceAlarm', 'email:embedded', incoming)
  assert.doesNotMatch(JSON.stringify(safety), /detail\.(?:mediaChannelName|spaceName|confidence|image|video|item)/)
  assert.match(compliance.template.text, /来源：\$\{detail\.sourceName\}/)
  assert.doesNotMatch(JSON.stringify(compliance.template), /detail\.mediaChannelName/)
  assert.equal(JSON.parse(create('aiComplianceAlarm', 'webhook:http', incoming).template.body).channel, '${detail.sourceName}')
  assert.match(safety.template.text, /请立即处理/)
  assert.match(compliance.template.text, /请及时核实/)
})

test('两类 AI 告警都展示后端声明的变量名称及示例，并沿用自定义声明', () => {
  const { resolveTemplateVariables } = load(resolve(templates, 'variables/catalog.ts'))
  const messages = JSON.parse(readFileSync(resolve(root, 'locales/lang/zh.json'), 'utf8'))
  const names = {
    message: '通知正文', notifyTime: '通知时间',
    'detail.targetType': '告警类型', 'detail.alarmConfigName': '告警名称', 'detail.targetName': '告警目标名称',
    'detail.level': '告警级别', 'detail.alarmTime': '告警时间',
    'detail.sourceType': '告警源类型', 'detail.sourceName': '告警源名称', 'detail.targetId': '告警目标 ID',
    'detail.sourceId': '告警源 ID', 'detail.spaceId': '空间 ID', 'detail.spaceName': '空间名称', 'detail.mediaChannelId': '视频通道 ID',
  }
  const metadata = Object.keys(names).filter(id => id.startsWith('detail.')).map(id => ({ id: id.slice(7), name: id.slice(7) }))
  const declared = [{ id: 'detail.sourceId', name: '自定义来源 ID', type: 'string', format: '%s' }]

  for (const [code, sourceName] of [['aiComplianceAlarm', '收银台 · 通道 03'], ['aiSecurityAlarm', '仓库入口 · 通道 01']]) {
    const options = defaults.prototypeAvailableVariables(business(code), metadata, key => messages[key] || key)
    assert.deepEqual(Object.fromEntries(options.map(item => [item.id, item.name])), names)
    const available = defaults.prototypeAvailableVariables(business(code), [])
    assert.deepEqual(available.map(item => item.id), Object.keys(names))
    assert.equal(available.find(item => item.id === 'detail.targetId').name, names['detail.targetId'])

    const examples = defaults.prototypePreviewExamples(business(code))
    assert.deepEqual(Object.keys(examples), Object.keys(names))
    assert.ok(Object.values(examples).every(value => value.trim()))
    assert.equal(examples['detail.targetType'], 'AI场景告警')
    assert.equal(examples['detail.sourceType'], '视频通道')
    assert.equal(examples['detail.sourceName'], sourceName)
    assert.equal(examples['detail.alarmTime'], '2026-01-01 12:00:00')

    const display = resolveTemplateVariables(options, declared, code, key => messages[key] || key, true)
    const sourceId = display.find(item => item.id === 'detail.sourceId')
    assert.equal(sourceId.name, declared[0].name)
    assert.equal(sourceId.type, declared[0].type)
    assert.equal(sourceId.format, declared[0].format)

    const payload = model.buildTemplatePayload(model.createTemplateDraft(create(code)))
    assert.ok(payload.variableDefinitions.every(item => !Object.hasOwn(item, 'defaultValue')))
    assert.ok(!JSON.stringify(payload).includes(sourceName))
  }
})

test('场景只保留场景名称及触发方式，公告只保留标题、摘要和类型', () => {
  const scene = create('scene')
  assert.match(scene.template.subject, /「\$\{detail.sceneName\}」已执行/)
  assert.match(scene.template.text, /触发方式：\$\{detail.triggerType\}/)
  assert.doesNotMatch(scene.template.text, /触发对象|触发条件|执行结果|执行时间/)
  const bulletin = create('SystemBulletin')
  assert.equal(bulletin.template.subject, '【${detail.type}】${detail.title}')
  assert.match(bulletin.template.text, /\$\{detail.summary\}/)
  assert.doesNotMatch(bulletin.template.text, /发布时间|公告详情/)
})

test('Webhook 自定义 JSON 沿用原型结构且不生成无法提供的键', () => {
  const record = create('alarm-device-relieve', 'webhook:http')
  assert.equal(record.template.contextAsBody, false)
  assert.deepEqual(JSON.parse(record.template.body), {
    type: '设备告警解除', name: '${detail.alarmConfigName}', level: '${detail.levelText}',
    device: { id: '${detail.targetId}', name: '${detail.targetName}' }, alarmTime: '${detail.alarmTime}', recoverTime: '${detail.relieveTime}',
  })
  const scene = JSON.parse(create('scene', 'webhook:http').template.body)
  assert.deepEqual(Object.keys(scene).sort(), ['scene', 'trigger', 'type'])
})

test('应用通知是纯文本，钉钉机器人独立使用真实 Markdown 嵌套结构', () => {
  const application = create('alarm-device', 'dingTalk:dingTalkMessage')
  const robot = create('alarm-device', 'dingTalk:dingTalkRobotWebHook')
  assert.match(application.template.message, /^\$\{detail.levelText\}告警：\$\{detail.alarmConfigName\}\n/)
  assert.doesNotMatch(application.template.message, /####|\*\*/)
  assert.equal(robot.template.messageType, 'markdown')
  assert.match(robot.template.markdown.text, /^#### \$\{detail.levelText\}告警/)
  assert.equal(Object.hasOwn(robot.template, 'message'), false)
  assert.equal(Object.hasOwn(robot.template, 'grp'), false)
  assert.equal(Object.hasOwn(create('aiSecurityAlarm', 'weixin:corpMessage').template, 'img'), false)
})

test('服务商编号、签名、号码和演示品牌均不进入默认模板，短信语音未配置不能保存', () => {
  for (const provider of supportedBusinesses) {
    for (const id of ['sms:aliyunSms', 'voice:aliyun']) {
      const record = create(provider, id)
      assert.doesNotMatch(JSON.stringify(record), /SMS_\d+|TTS_\d+|星河物联|calledNumber|phoneNumber/)
      assert.throws(() => model.buildTemplatePayload(model.createTemplateDraft(record)), id.startsWith('sms') ? /smsTemplateRequired/ : /voiceTemplateRequired/)
    }
  }
  const draft = model.createTemplateDraft(create('alarm-device', 'sms:aliyunSms'))
  const content = JSON.parse(draft.templateJson)
  content.code = 'real-reviewed-template'
  draft.templateJson = JSON.stringify(content)
  assert.throws(() => model.buildTemplatePayload(draft), /smsSignRequired/)
  content.signName = '实际签名'
  draft.templateJson = JSON.stringify(content)
  assert.equal(model.buildTemplatePayload(draft).template.code, content.code)
})

test('默认变量去除传入演示 defaultValue，示例替换只影响预览且复用既有告警样例', () => {
  const incoming = [{ id: 'detail.targetName', name: '设备名称', defaultValue: '不应保存的演示设备', expands: { source: true } }]
  const record = create('alarm-device', 'email:embedded', incoming)
  const original = structuredClone(record)
  const examples = defaults.prototypePreviewExamples(business('alarm-device'))
  assert.equal(examples['detail.targetType'], '设备')
  assert.equal(examples['detail.sourceType'], '设备')
  assert.equal(examples['detail.targetName'], '温度设备 A')
  assert.equal(examples['detail.alarmTime'], '2026-01-01 12:00:00')
  assert.match(model.previewTemplateText(record.template.text, examples), /温度设备 A/)
  const payload = model.buildTemplatePayload(model.createTemplateDraft(record))
  assert.doesNotMatch(JSON.stringify(payload), /温度设备 A|不应保存的演示设备|2026-01-01/)
  assert.deepEqual(record, original)
  assert.equal(incoming[0].defaultValue, '不应保存的演示设备')
  assert.equal(payload.variableDefinitions.find(value => value.id === 'detail.targetName').expands.source, true)
  const relieve = defaults.prototypePreviewExamples(business('alarm-device-relieve'))
  assert.equal(relieve['detail.targetType'], '设备')
  assert.equal(relieve['detail.sourceType'], '设备')
  assert.equal(relieve['detail.event'], 'relieve')
  assert.equal(Object.hasOwn(defaults.prototypePreviewExamples(business('scene')), 'detail.targetName'), false)
})

test('默认翻译只参与创建时的数据生成，已有草稿不会随另一语言的默认生成而变化', () => {
  const translate = (key, params) => key.endsWith('.alarmTitle') ? `Alarm: ${params.name}` : key
  const translated = create('alarm-device', 'dingTalk:dingTalkRobotWebHook', [], translate)
  assert.equal(translated.template.markdown.title, 'Alarm: ${detail.alarmConfigName}')
  const draft = model.createTemplateDraft(translated)
  create('alarm-device', 'dingTalk:dingTalkRobotWebHook')
  assert.equal(model.buildTemplatePayload(draft).template.markdown.title, translated.template.markdown.title)
})

test('不同业务和渠道内容互不共享，调用者可独立编辑附件和变量', () => {
  const first = create('alarm-device')
  first.template.attachments.push({ name: 'local.pdf', location: 'file-one' })
  first.variableDefinitions[0].name = '本地修改'
  const second = create('alarm-device')
  assert.deepEqual(second.template.attachments, [])
  assert.notEqual(second.variableDefinitions[0].name, '本地修改')
  assert.notEqual(create('scene').template.subject, second.template.subject)
})

test('动态目录允许额外 provider 保存原 JSON，省略目录仍沿用原渠道边界', () => {
  const custom = { ...channel('webhook:http'), id: 'extension:custom', type: 'extension', provider: 'custom' }
  const draft = model.createTemplateDraft({
    id: 'stored', name: 'Extension', type: custom.type, provider: custom.provider,
    template: { message: '${custom}', providerExtra: { preserve: true }, attachments: [{ name: 'x', location: 'opaque' }] },
    variableDefinitions: [{ id: 'custom', defaultValue: '真实默认值', expands: { x: true } }],
  })
  assert.throws(() => model.buildTemplatePayload(draft), /unsupportedProvider/)
  const payload = model.buildTemplatePayload(draft, [custom])
  assert.deepEqual(payload.template, JSON.parse(draft.templateJson))
  assert.deepEqual(payload.variableDefinitions, draft.variables)
  assert.throws(() => model.buildTemplatePayload(draft, []), /unsupportedProvider/)
})

test('邮件保存移除 UI message alias，保留真实扩展字段、附件和变量默认值', () => {
  const draft = model.createTemplateDraft({
    id: 'mail', name: 'Mail', type: 'email', provider: 'embedded',
    template: { subject: 'Subject', message: 'Legacy body', providerExtra: { keep: true }, attachments: [{ name: 'file', location: '/tmp/server-file' }] },
    variableDefinitions: [{ id: 'value', defaultValue: '真实默认值', format: 'literal' }],
  })
  assert.equal(draft.text, 'Legacy body')
  draft.text = 'Edited body'
  const payload = model.buildTemplatePayload(draft)
  assert.equal(payload.template.text, 'Edited body')
  assert.equal(Object.hasOwn(payload.template, 'message'), false)
  assert.deepEqual(payload.template.providerExtra, { keep: true })
  assert.deepEqual(payload.template.attachments, draft.attachments)
  assert.deepEqual(payload.variableDefinitions, draft.variables)
})

test('机器人归一化保留当前消息类型与嵌套扩展字段，不提交 message 编辑别名', () => {
  for (const messageType of ['markdown', 'text', 'link']) {
    const nested = messageType === 'text' ? { content: 'Stored', extension: true } : { title: 'Title', text: 'Stored', extension: true }
    const draft = model.createTemplateDraft({
      id: 'robot', name: 'Robot', type: 'dingTalk', provider: 'dingTalkRobotWebHook',
      template: { messageType, [messageType]: nested, providerExtra: true },
    })
    const payload = model.buildTemplatePayload(draft)
    assert.equal(payload.template[messageType][messageType === 'text' ? 'content' : 'text'], 'Stored')
    assert.equal(payload.template[messageType].extension, true)
    assert.equal(payload.template.providerExtra, true)
    assert.equal(Object.hasOwn(payload.template, 'message'), false)
  }
  const legacy = model.createTemplateDraft({ id: 'legacy', name: 'Legacy', type: 'dingTalk', provider: 'dingTalkRobotWebHook', template: { message: 'Legacy body' } })
  const normalized = model.buildTemplatePayload(legacy).template
  assert.equal(normalized.messageType, 'markdown')
  assert.equal(normalized.markdown.text, 'Legacy body')
  assert.equal(Object.hasOwn(normalized, 'message'), false)
})

test('语音复用既有 templateCode/ttsCode 归一化并清理 ttsmessage 编辑别名', () => {
  const draft = model.createTemplateDraft({
    id: 'voice', name: 'Voice', type: 'voice', provider: 'aliyun',
    template: { ttsCode: 'reviewed-code', ttsmessage: 'Edited ${value}', message: 'Old', playTimes: 2, providerExtra: true },
    variableDefinitions: [{ id: 'value', name: 'Value' }],
  })
  const payload = model.buildTemplatePayload(draft)
  assert.equal(payload.template.templateCode, 'reviewed-code')
  assert.equal(payload.template.ttsCode, 'reviewed-code')
  assert.equal(payload.template.message, 'Edited ${value}')
  assert.equal(payload.template.providerExtra, true)
  assert.equal(Object.hasOwn(payload.template, 'ttsmessage'), false)
  assert.equal(JSON.parse(draft.templateJson).message, 'Old')
})

test('Webhook 保留扩展字段且上下文请求体模式不提交过时的自定义请求体', () => {
  const draft = model.createTemplateDraft({
    id: 'hook', name: 'Hook', type: 'webhook', provider: 'http',
    template: { contextAsBody: true, body: 'stale', method: 'POST', providerExtra: true },
  })
  const payload = model.buildTemplatePayload(draft)
  assert.equal(payload.template.body, undefined)
  assert.equal(payload.template.providerExtra, true)
  assert.equal(payload.template.method, 'POST')
})

test('Telegram default content and reset preserve its configured Chat ID and topic', () => {
  const prototype = create('alarm-device', 'telegram:bot')
  assert.equal(prototype.type, 'telegram')
  assert.equal(prototype.provider, 'bot')
  assert.equal(typeof prototype.template.text, 'string')
  assert.equal(prototype.template.chatId, '')
  assert.ok(prototype.template.text.includes('${detail.targetName}'))
  const { restoreBusinessDefaultDraft } = load(resolve(templates, 'workspace/businessTemplates.ts'))
  const draft = model.createTemplateDraft({ ...prototype, id: 'real-template', configId: 'real-bot',
    template: { chatId: '-1001234567890123456', text: 'Changed', messageThreadId: 17 } })
  const restored = restoreBusinessDefaultDraft(draft, prototype)
  const content = model.buildTemplatePayload(restored).template
  assert.equal(content.chatId, '-1001234567890123456')
  assert.equal(content.messageThreadId, 17)
  assert.equal(content.text, prototype.template.text)
})
