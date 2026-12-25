import type { NotifierConfig, NotifierConfigPayload, NotificationObject, NotificationConfigProperty } from '../shared'
import { buildNotificationConfigPayload, createNotificationConfigDraft, isNotificationSecretMask, NotificationSecretInputRequiredError, notificationSecretsRequiringInput, resolveNotificationChannel } from '../shared'
import type { ChannelDefinition } from './configuration/channelMetadata'
import { aliyunRegionElements } from '../../../notice/channel/hooks/noticeChannelModel'
import { channelTestSettingsKinds, testSettingsIssues } from './testing/channelTestConfig'

export interface ChannelField {
  key: string
  kind?: 'secret' | 'number' | 'url'
  required?: boolean
  property?: NotificationConfigProperty
  options?: NotificationConfigProperty['valueType']['elements']
  suggestions?: { value: string; label: string }[]
  group?: string
  defaultValue?: unknown
}

const smsChannel = 'sms:aliyunSms'
export const smsCredentialFields: ChannelField[] = [
  { key: 'regionId', options: aliyunRegionElements, required: true },
  { key: 'accessKeyId', required: true },
  { key: 'secret', kind: 'secret', required: true },
]

/** Field IDs follow provider metadata; SMTP options stay in properties rather than a synthetic secure flag. */
export const channelConfigFields: Record<string, ChannelField[]> = {
  'email:embedded': [{ key: 'host', required: true }, { key: 'port', kind: 'number' }, { key: 'sender' }, { key: 'username' }, { key: 'password', kind: 'secret' }],
  'dingTalk:dingTalkMessage': [{ key: 'appKey', required: true }, { key: 'agentId', required: true }, { key: 'appSecret', kind: 'secret', required: true }],
  'dingTalk:dingTalkRobotWebHook': [{ key: 'url', kind: 'secret', required: true }, { key: 'secret', kind: 'secret' }],
  'weixin:corpMessage': [{ key: 'corpId', required: true }, { key: 'corpSecret', kind: 'secret', required: true }],
  'voice:aliyun': [{ key: 'regionId', options: aliyunRegionElements }, { key: 'accessKeyId', required: true }, { key: 'secret', kind: 'secret', required: true }],
  [smsChannel]: smsCredentialFields,
  'webhook:http': [{ key: 'url', kind: 'url', required: true }],
  'telegram:bot': [{ key: 'botToken', kind: 'secret', required: true }],
}

export interface ChannelValidationIssue {
  path: string
  key: 'required' | 'duplicateId' | 'port' | 'url' | 'properties' | 'headers' | 'secretRequired' | 'invalidValue'
}

function hasValue(value: unknown): boolean {
  return typeof value === 'string' ? !!value.trim() : value !== undefined && value !== null
}

/** Server-side masks describe an unavailable credential and must stay out of the input. */
function savedSecretInput(value: unknown): string {
  return typeof value === 'string' && value.trim() && !isNotificationSecretMask(value) ? value : ''
}

/** Initialize editable credentials and header values from this configuration's saved values. */
export function createChannelConfigDraft(record: NotifierConfig, definition?: ChannelDefinition): NotifierConfigPayload {
  const draft = createNotificationConfigDraft(record, [])
  const secretFields = definition?.secretFields ?? resolveNotificationChannel(draft.type, draft.provider)?.secretFields ?? []
  // The robot dialog edits the URL while preserving hidden credentials through the baseline.
  const robot = draft.type === 'dingTalk' && draft.provider === 'dingTalkRobotWebHook'
  for (const key of secretFields) {
    draft.configuration[key] = robot && key !== 'url' ? '' : savedSecretInput(draft.configuration[key])
  }
  if (draft.type === 'webhook' && draft.provider === 'http') {
    const headers = draft.configuration.headers
    if (Array.isArray(headers)) {
      draft.configuration.headers = headers.map(row => row && typeof row === 'object' ? { ...row, value: savedSecretInput(row.value) } : row)
    }
  }
  return draft
}

function savedHeaderValue(key: string, baseline?: NotifierConfig): unknown {
  const headers = baseline?.configuration?.headers
  return Array.isArray(headers) ? headers.find(row => row && typeof row.key === 'string' && row.key.toLowerCase() === key.toLowerCase())?.value : undefined
}

function effectiveHeaderValue(key: string, value: unknown, baseline?: NotifierConfig): string | undefined {
  const saved = savedHeaderValue(key, baseline)
  const candidate = hasValue(value) && !isNotificationSecretMask(value) ? value : saved
  return typeof candidate === 'string' && candidate.trim() && !isNotificationSecretMask(candidate) ? candidate : undefined
}

/** 短信选项属于已保存的账号。密钥输入留空表示沿用该配置的原密钥。 */
export function smsCredentialsChanged(draft: NotificationObject, saved?: NotificationObject): boolean {
  return !saved || smsCredentialFields.some(({ key, kind }) =>
    (kind !== 'secret' || !!draft[key]) && draft[key] !== saved[key])
}

/** 旧短信账号可按 ID 纠正模板。新建、清空地域或换凭据时仍须提供地域。 */
export function channelFieldRequired(field: ChannelField, draft: NotifierConfigPayload, baseline?: NotifierConfig) {
  if (field.key === 'regionId' && `${draft.type}:${draft.provider}` === smsChannel
    && baseline?.id && !hasValue(baseline.configuration.regionId)) {
    return smsCredentialsChanged(draft.configuration, baseline.configuration)
  }
  return field.required
}

/** 校验与提交共用地址去空白规则，仅处理副本，保留输入草稿和非地址凭据。 */
function normalizeChannelAddresses(draft: NotifierConfigPayload): NotifierConfigPayload {
  const fields = draft.type === 'email' && draft.provider === 'embedded' ? ['host', 'sender', 'username']
    : ['webhook:http', 'dingTalk:dingTalkRobotWebHook'].includes(`${draft.type}:${draft.provider}`) ? ['url'] : []
  const configuration = { ...draft.configuration }
  for (const key of fields) {
    const value = configuration[key]
    if (typeof value === 'string') configuration[key] = value.trim()
  }
  return { ...draft, configuration }
}

/** Validate local input before writing and allow an unchanged credential to retain its saved value. */
export function validateChannelDraft(draft: NotifierConfigPayload, baseline?: NotifierConfig, definition?: ChannelDefinition, clearFields: readonly string[] = []): ChannelValidationIssue[] {
  draft = normalizeChannelAddresses(draft)
  const issues: ChannelValidationIssue[] = []
  if (!draft.id?.trim()) issues.push({ path: 'id', key: 'required' })
  if (!draft.name.trim()) issues.push({ path: 'name', key: 'required' })
  const requiredSecrets = notificationSecretsRequiringInput(draft, baseline, definition?.secretFields, secretPolicy(draft, definition, clearFields))
  for (const field of definition?.fields ?? channelConfigFields[`${draft.type}:${draft.provider}`] ?? []) {
    if (requiredSecrets.includes(field.key)) {
      issues.push({ path: field.key, key: 'secretRequired' })
      continue
    }
    const value = draft.configuration[field.key]
    if (channelFieldRequired(field, draft, baseline) && !hasValue(value) && !(field.kind === 'secret' && hasValue(baseline?.configuration?.[field.key]))) {
      issues.push({ path: field.key, key: 'required' })
    }
    if (field.key === 'port' && field.kind === 'number' && hasValue(value) && (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 65535)) {
      issues.push({ path: field.key, key: 'port' })
    }
    const isHttpUrl = field.kind === 'url' || (draft.type === 'dingTalk' && draft.provider === 'dingTalkRobotWebHook' && field.key === 'url')
    const url = isHttpUrl ? (isNotificationSecretMask(value) ? undefined : value) || baseline?.configuration?.[field.key] : undefined
    if (hasValue(url)) {
      try {
        if (!['http:', 'https:'].includes(new URL(String(url)).protocol)) throw new Error()
      } catch { issues.push({ path: field.key, key: 'url' }) }
    }
    const unchangedSecret = field.kind === 'secret' && baseline?.id === draft.id && value === baseline?.configuration?.[field.key]
    if (draft.type === 'telegram' && draft.provider === 'bot' && field.key === 'botToken'
      && hasValue(value) && !isNotificationSecretMask(value) && !/^[0-9]+:[A-Za-z0-9_-]+$/.test(String(value))) {
      issues.push({ path: field.key, key: 'invalidValue' })
    }
    if (!unchangedSecret && hasValue(value) && field.property && !validMetadataValue(value, field.property)) issues.push({ path: field.key, key: 'invalidValue' })
  }
  const pairFields: ['properties' | 'headers', 'name' | 'key'][] = draft.type === 'email' && draft.provider === 'embedded' ? [['properties', 'name']] : draft.type === 'webhook' && draft.provider === 'http' ? [['headers', 'key']] : []
  for (const [key, nameKey] of pairFields) {
    const rows = draft.configuration[key]
    if (rows !== undefined && (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || !hasValue(row[nameKey]) || typeof row.value !== 'string'))) {
      issues.push({ path: key, key })
    }
  }
  const headers = draft.type === 'webhook' && draft.provider === 'http' ? draft.configuration.headers : undefined
  const channelId = `${draft.type}:${draft.provider}`
  if (channelTestSettingsKinds[channelId] && testSettingsIssues(channelId, draft.configuration.testTemplate).length) {
    issues.push({ path: 'testTemplate', key: 'invalidValue' })
  }
  if (Array.isArray(headers) && headers.every(row => row && typeof row.key === 'string')) {
    if (headers.some(row => effectiveHeaderValue(row.key, row.value, baseline) === undefined)) issues.push({ path: 'headers', key: 'secretRequired' })
    if (new Set(headers.map(row => row.key.toLowerCase())).size !== headers.length) issues.push({ path: 'headers', key: 'headers' })
  }
  return issues
}

/** A safe payload is derived only after validation; extension settings are preserved by the shared mapper. */
export function channelConfigPayload(draft: NotifierConfigPayload, baseline?: NotifierConfig, definition?: ChannelDefinition, clearFields: readonly string[] = []): NotifierConfigPayload {
  const payload = buildNotificationConfigPayload({ ...draft, id: draft.id?.trim(), name: draft.name.trim() }, baseline, definition?.secretFields, secretPolicy(draft, definition, clearFields))
  const headers = draft.configuration.headers
  if (draft.type === 'webhook' && draft.provider === 'http' && Array.isArray(headers)) {
    payload.configuration.headers = headers.map(row => {
      const value = effectiveHeaderValue(row.key, row.value, baseline?.id === draft.id ? baseline : undefined)
      if (value === undefined) throw new NotificationSecretInputRequiredError(['headers'])
      return { ...row, value }
    })
  }
  return normalizeChannelAddresses(payload)
}

function secretPolicy(draft: NotifierConfigPayload, definition: ChannelDefinition | undefined, clearFields: readonly string[]) {
  return { optionalFields: definition ? definition.optionalSecretFields : resolveNotificationChannel(draft.type, draft.provider)?.optionalSecretFields, clearFields }
}

/** Metadata validation is independent from control rendering, including false/zero and JSON values. */
function validMetadataValue(value: unknown, property: NotificationConfigProperty): boolean {
  const type = property.valueType
  const rules = { ...property.expands, ...type.expands }
  if (['int', 'long', 'float', 'double'].includes(type.type)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false
    if (['int', 'long'].includes(type.type) && !Number.isInteger(value)) return false
    if (type.min !== undefined && value < type.min || type.max !== undefined && value > type.max) return false
  }
  if (type.type === 'boolean' && value !== (type.trueValue ?? true) && value !== (type.falseValue ?? false)) return false
  if (type.type === 'enum' && type.elements?.length && !type.elements.some(item => item.value === value)) return false
  if (type.type === 'array' && !Array.isArray(value)) return false
  if (type.type === 'object' && (!value || typeof value !== 'object' || Array.isArray(value))) return false
  return !(typeof value === 'string' && typeof rules.maxLength === 'number' && value.length > rules.maxLength)
}
