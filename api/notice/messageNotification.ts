import { request } from '@jetlinks-web/core'
import type { NotificationConfigQuery } from '@jetlinks-web-core/components/NotificationConfig/types'
import type { AxiosResponseRewrite } from '@jetlinks-web/types'
import type {
  NotificationHistory,
  NotificationHistoryCounts,
  NotificationObject,
  NotificationPage,
  NotificationQuery,
  NotificationTemplate,
  NotificationTemplatePayload,
  NotifierConfig,
  NotifierConfigPayload,
  NotificationProvider,
  NotificationConfigMetadata,
  NotificationVariable,
} from './messageNotificationTypes'
import { classifyNotificationFailure, normalizeNotificationPage, NotificationRequestError } from './messageNotificationState'
import { readHistoryCounts } from './notificationHistoryCounts'
import { httpWebhookConfigMetadata, normalizeNotificationConfigMetadata } from './notificationConfigMetadata'
import {
  type NoticeChannelConfig, type NoticeChannelTemplateItem,
  type NoticeProviderTemplateInfo, type NoticeSmsSignOption, type NoticeSmsTemplateOption,
} from '../notice-center'

export interface CurrentNotificationBinding { type: string; provider: string; providerName?: string; thirdPartyUserId: string }
interface BusinessVariableMetadata extends NotificationVariable { valueType?: { type?: string; format?: string } }
export const insideMailChannelProvider = 'inside-mail'

/** Preserve platform request behavior, but require success before a page updates its saved baseline. */
export async function checked<T>(operation: Promise<AxiosResponseRewrite<T>>): Promise<T> {
  try {
    const response = await operation
    if (!response.success) throw new NotificationRequestError(classifyNotificationFailure(response), response)
    return response.result
  } catch (error) {
    if (error instanceof NotificationRequestError) throw error
    throw new NotificationRequestError(classifyNotificationFailure(error), error)
  }
}

/** IDs are opaque route segments, never raw URL fragments or an implicit first configuration. */
function idSegment(id: string): string {
  if (!id.trim()) throw new NotificationRequestError('error')
  return encodeURIComponent(id)
}

export const queryNotificationConfig: NotificationConfigQuery = (command, input) =>
  checked(request.post(`/notifier/command/${idSegment(command)}/_execute`, input, { hiddenError: true }))

type SmsSource = string | ((command: string) => Promise<unknown>)

function executeNotifierCommand<T>(configId: SmsSource, command: string): Promise<T> {
  if (typeof configId === 'function') return configId(command) as Promise<T>
  return checked<T>(request.post(`/notifier/${idSegment(configId)}/command/${idSegment(command)}/_execute`, {}, { hiddenError: true }))
}

function nonemptyString(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

export function isEnabledInsideMailChannel(channel: NoticeChannelConfig, providerId: string): boolean {
  const state = typeof channel.state === 'string' ? channel.state : channel.state?.value
  return channel.channelProvider === insideMailChannelProvider && channel.providerId === providerId
    && nonemptyString(channel.id) && state === 'enabled'
}

function enumIdentity(value: unknown): boolean {
  return nonemptyString(value) || !!value && typeof value === 'object' && 'value' in value && nonemptyString(value.value)
}

/** A malformed directory is an error, never evidence that a type has no providers. */
function directory(value: unknown): NotificationProvider[] {
  if (!Array.isArray(value) || value.some(item => !item || !nonemptyString(item.id))) {
    throw new NotificationRequestError('error')
  }
  return value
}

/** Missing channels are valid; malformed successful responses must not become prototype defaults. */
function businessTemplate(value: unknown): NoticeChannelTemplateItem | undefined {
  if (value === undefined || value === null) return
  if (!value || typeof value !== 'object' || !('channel' in value)
    || !value.channel || typeof value.channel !== 'object'
    || !('channelProvider' in value.channel) || !nonemptyString(value.channel.channelProvider)) {
    throw new NotificationRequestError('error', value)
  }
  if ('template' in value && value.template !== undefined && value.template !== null) {
    const template = value.template
    if (typeof template !== 'object' || !('id' in template) || !nonemptyString(template.id)
      || !('configId' in template) || !nonemptyString(template.configId)
      || !('type' in template) || !nonemptyString(template.type)
      || !('provider' in template) || !nonemptyString(template.provider)
      || !('template' in template) || !template.template || typeof template.template !== 'object'
      || Array.isArray(template.template)) throw new NotificationRequestError('error', value)
  }
  return value as NoticeChannelTemplateItem
}

/** Typed notification facade using the platform request context and checked responses. */
export const messageNotificationApi = {
  /** Existing business directory supplies grouping and exact template bindings, never name matching. */
  async queryTemplateDirectory(): Promise<NoticeChannelConfig[]> {
    const result = await checked<NoticeChannelConfig[]>(request.get('/notify/channel/all-for-save'))
    if (!Array.isArray(result) || result.some(item => !item || typeof item !== 'object'
      || (item.channels !== undefined && !Array.isArray(item.channels)))) throw new NotificationRequestError('error')
    return result
  },
  /** The provider directory respects deployments that have disabled the built-in channel. */
  async queryInsideMailChannel(): Promise<NoticeChannelConfig | undefined> {
    const providers = directory(await checked<unknown>(request.get('/notify/channel/providers', { hiddenError: true })))
    const insideMail = providers.find(provider => provider.id === insideMailChannelProvider)
    if (!insideMail) return
    if (!nonemptyString(insideMail.name)) throw new NotificationRequestError('error', insideMail)
    return { channelProvider: insideMail.id, name: insideMail.name, state: 'enabled' }
  },
  saveBusinessChannel(providerId: string, channel: NoticeChannelConfig): Promise<unknown> {
    return checked(request.patch(`/notify/channel/${idSegment(providerId)}`, [channel], { hiddenError: true }))
  },
  deleteBusinessChannel(id: string): Promise<unknown> {
    return checked(request.remove(`/notify/channel/${idSegment(id)}`, undefined, { hiddenError: true }))
  },
  async queryTypes(): Promise<NotificationProvider[]> {
    return directory(await checked<unknown>(request.get('/notifier/config/types')))
  },
  async queryProviders(type: string): Promise<NotificationProvider[]> {
    return directory(await checked<unknown>(request.get(`/notifier/config/type/${idSegment(type)}/providers`)))
  },
  async getConfigMetadata(type: string, provider: string): Promise<NotificationConfigMetadata> {
    const result = await checked<unknown>(request.get(`/notifier/config/${idSegment(type)}/${idSegment(provider)}/metadata`))
    // Only the verified HTTP provider omits metadata; errors and unknown providers remain explicit.
    return normalizeNotificationConfigMetadata(result ?? (type === 'webhook' && provider === 'http' ? httpWebhookConfigMetadata : undefined))
  },
  /** Template fields have their own metadata endpoint; absent or empty metadata permits the JSON editor. */
  async getTemplateMetadata(type: string, provider: string): Promise<NotificationConfigMetadata | undefined> {
    const result = await checked<unknown>(request.get(`/notifier/template/${idSegment(type)}/${idSegment(provider)}/config/metadata`))
    if (result === undefined || result === null) return
    if (typeof result !== 'object' || Array.isArray(result)) throw new NotificationRequestError('error', result)
    return normalizeNotificationConfigMetadata({ ...result, properties: 'properties' in result ? result.properties : [] })
  },
  /** 实例按实际业务记录和 channelKey 查询，未传 key 时只读取旧版默认通道。 */
  async getBusinessTemplate(providerId: string, channelProvider: string, channelKey?: string): Promise<NoticeChannelTemplateItem | undefined> {
    const query = channelKey ? `?channelKey=${encodeURIComponent(channelKey)}` : ''
    return businessTemplate(await checked<unknown>(request.get(`/notify/channel/${idSegment(providerId)}/${idSegment(channelProvider)}/_query-with-template${query}`)))
  },
  async saveBusinessTemplate(providerId: string, channelProvider: string, payload: NoticeChannelTemplateItem): Promise<NoticeChannelTemplateItem> {
    const result = businessTemplate(await checked<unknown>(request.put(`/notify/channel/${idSegment(providerId)}/${idSegment(channelProvider)}/_save-with-template`, payload)))
    if (!result?.template) throw new NotificationRequestError('error', result)
    return result
  },
  /** First save creates the topic and its channels in one transaction. The built-in channel has no template. */
  async saveBusinessTemplates(topicProvider: string, payload: NoticeProviderTemplateInfo): Promise<NoticeProviderTemplateInfo> {
    const result = await checked<NoticeProviderTemplateInfo>(request.put(`/notify/channel/${idSegment(topicProvider)}/_save-with-templates`, payload))
    if (!result?.provider || !nonemptyString(result.provider.id) || !Array.isArray(result.channels)) throw new NotificationRequestError('error', result)
    result.channels = result.channels.map(item => {
      const normalized = businessTemplate(item)
      if (!normalized || (!normalized.template && normalized.channel.channelProvider !== insideMailChannelProvider)) {
        throw new NotificationRequestError('error', item)
      }
      return normalized
    })
    const providerId = result.provider.id
    if (payload.channels.some(({ channel }) => channel.channelProvider === insideMailChannelProvider)
      && !result.channels.some(({ channel }) => isEnabledInsideMailChannel(channel, providerId))) {
      throw new NotificationRequestError('error', result)
    }
    return result
  },
  async queryBusinessVariables(providerId: string): Promise<NotificationVariable[]> {
    const result = await checked<BusinessVariableMetadata[]>(request.get(`/notify/channel/${idSegment(providerId)}/variables`))
    if (!Array.isArray(result) || result.some(item => !item || !nonemptyString(item.id))) throw new NotificationRequestError('error', result)
    // PropertyMetadata exposes valueType, while stored template declarations expose type directly.
    return result.map(item => {
      const format = item.format || item.valueType?.format || item.expands?.format
      return { ...item, type: typeof item.type === 'string' ? item.type : item.valueType?.type,
        ...(typeof format === 'string' ? { format } : {}) }
    })
  },
  async queryAllConfigs(): Promise<NotifierConfig[]> {
    const result = await checked<unknown>(request.post('/notifier/config/_query/no-paging', {}))
    if (!Array.isArray(result) || result.some(item => !item || !nonemptyString(item.id) || typeof item.name !== 'string'
      || !enumIdentity(item.type) || !enumIdentity(item.provider) || !item.configuration
      || typeof item.configuration !== 'object' || Array.isArray(item.configuration))) throw new NotificationRequestError('error')
    return normalizeNotificationPage<NotifierConfig>(result).data
  },
  /** Global history is scoped by backend asset permissions; keep filters and cancellation intact. */
  async queryHistory(query: NotificationQuery, signal?: AbortSignal): Promise<NotificationPage<NotificationHistory>> {
    return normalizeNotificationPage(await checked<NotificationPage<NotificationHistory> | NotificationHistory[]>(
      request.post('/notify/history/_query', query, { signal }),
    ))
  },
  /** Aggregate the same asset-filtered history scope; malformed counts must not become zero. */
  async countHistory(filter: NotificationQuery, signal?: AbortSignal): Promise<NotificationHistoryCounts> {
    try {
      // 未传 groupByTime 时后端时序聚合会隐式回退为近 90 天至当日 23:59:59，显式传入覆盖全时间范围的单桶避免与分页总数口径不一致。
      // This Flux endpoint only produces SSE (JSON negotiation returns 406). Axios buffers the finite stream.
      return readHistoryCounts(await request.post('/notify/history/_agg', {
        columns: [{ column: 'id', alias: 'total', aggregation: 'COUNT', defaultValue: 0 }],
        groupBy: [{ column: 'state', alias: 'state' }],
        groupByTime: {
          column: 'timestamp',
          interval: '100000d',
          format: 'yyyy-MM-dd',
          from: '1970-01-02 00:00:00.000',
          to: '2099-12-31 23:59:59.000',
        },
        filter,
        limit: 100,
      }, { signal, headers: { Accept: 'text/event-stream' }, responseType: 'text' }))
    } catch (error) {
      if (error instanceof NotificationRequestError) throw error
      throw new NotificationRequestError(classifyNotificationFailure(error), error)
    }
  },
  async queryConfigs(query: NotificationQuery): Promise<NotificationPage<NotifierConfig>> {
    return normalizeNotificationPage(await checked<NotificationPage<NotifierConfig> | NotifierConfig[]>(request.post('/notifier/config/_query', query)))
  },
  getConfig(id: string): Promise<NotifierConfig> {
    return checked<NotifierConfig>(request.get(`/notifier/config/${idSegment(id)}`))
  },
  /** 只有当前配置下审核通过且有原文的短信模板可用于生成。 */
  async getSmsTemplates(configId: SmsSource): Promise<NoticeSmsTemplateOption[]> {
    const templates = await executeNotifierCommand<NoticeSmsTemplateOption[]>(configId, 'getSmsTemplates')
    return normalizeNotificationPage(templates).data.filter(item => item?.auditStatus === 'AUDIT_STATE_PASS'
      && nonemptyString(item.templateCode) && nonemptyString(item.templateContent))
  },
  async getSmsSigns(configId: SmsSource): Promise<NoticeSmsSignOption[]> {
    const signs = await executeNotifierCommand<NoticeSmsSignOption[]>(configId, 'getSmsSigns')
    return normalizeNotificationPage(signs).data.filter(item => item?.auditStatus === 'AUDIT_STATE_PASS' && nonemptyString(item.signName))
  },
  /** 补齐前按配置重新校对选值，避免用已撤销的签名或过期的模板正文创建业务模板。 */
  async getSmsTemplateContent(configId: string, code: string, signName: string): Promise<string | undefined> {
    const [templates, signs] = await Promise.all([
      messageNotificationApi.getSmsTemplates(configId),
      messageNotificationApi.getSmsSigns(configId),
    ])
    if (signs.some(sign => sign.signName === signName)) return templates.find(template => template.templateCode === code)?.templateContent
  },
  createConfig(payload: NotifierConfigPayload): Promise<unknown> {
    return checked<unknown>(request.post('/notifier/config', payload, { hiddenError: true }))
  },
  updateConfig(payload: NotifierConfigPayload & { id: string }): Promise<unknown> {
    return checked<unknown>(request.patch('/notifier/config', payload, { hiddenError: true }))
  },
  deleteConfig(id: string): Promise<unknown> {
    return checked<unknown>(request.remove(`/notifier/config/${idSegment(id)}`, undefined, { hiddenError: true }))
  },
  async queryTemplates(query: NotificationQuery): Promise<NotificationPage<NotificationTemplate>> {
    return normalizeNotificationPage(await checked<NotificationPage<NotificationTemplate> | NotificationTemplate[]>(request.post('/notifier/template/_query', query)))
  },
  getTemplate(id: string): Promise<NotificationTemplate> {
    return checked<NotificationTemplate>(request.get(`/notifier/template/${idSegment(id)}`))
  },
  /** Trial sends need the provider's embedded variables in addition to stored template fields. */
  getSendTemplate(id: string): Promise<NotificationTemplate> {
    return checked<NotificationTemplate>(request.get(`/notifier/template/${idSegment(id)}/detail`))
  },
  createTemplate(payload: NotificationTemplatePayload): Promise<unknown> {
    return checked<unknown>(request.post('/notifier/template', payload))
  },
  updateTemplate(payload: NotificationTemplatePayload & { id: string }): Promise<unknown> {
    return checked<unknown>(request.patch('/notifier/template', payload))
  },
  deleteTemplate(id: string): Promise<unknown> {
    return checked<unknown>(request.remove(`/notifier/template/${idSegment(id)}`, undefined, { hiddenError: true }))
  },
  send(configId: string, templateId: string, variables: NotificationObject): Promise<unknown> {
    return checked<unknown>(request.post(`/notifier/${idSegment(configId)}/${idSegment(templateId)}/_send`, variables))
  },
  /** Inline trials use the existing notifier send action and do not create a database template. */
  sendInline(configId: string, template: NotificationTemplatePayload, context: NotificationObject): Promise<unknown> {
    return checked<unknown>(request.post(`/notifier/${idSegment(configId)}/_send`, { template, context }, { hiddenError: true }))
  },
  /** Match personal-center precedence: primary email identity, first email identity, then profile email. */
  async getCurrentEmail(): Promise<string> {
    const identities = await checked<{ provider: string; identity: string; isPrimary?: boolean }[]>(
      request.get('/user/identity/_me', undefined, { hiddenError: true }),
    )
    if (!Array.isArray(identities)) throw new NotificationRequestError('error')
    const emails = identities.filter(item => item.provider === 'email')
    const identity = emails.find(item => item.isPrimary) || emails[0]
    if (identity?.identity) return identity.identity
    const profile = await checked<{ email?: string }>(request.get('/user/detail', undefined, { applicationScope: false, hiddenError: true }))
    if (!profile || typeof profile !== 'object') throw new NotificationRequestError('error')
    return typeof profile.email === 'string' ? profile.email : ''
  },
  /** Personal phone and bindings need no member-management or template-query permission. */
  async getCurrentPhone(): Promise<string> {
    const profile = await checked<{ telephone?: string }>(request.get('/user/detail', undefined, { applicationScope: false, hiddenError: true }))
    if (!profile || typeof profile !== 'object' || Array.isArray(profile) || (profile.telephone != null && typeof profile.telephone !== 'string')) throw new NotificationRequestError('error')
    return profile.telephone || ''
  },
  async getCurrentBindings(): Promise<CurrentNotificationBinding[]> {
    const bindings = await checked<CurrentNotificationBinding[]>(request.get('/user/third-party/me', undefined, { hiddenError: true }))
    if (!Array.isArray(bindings) || bindings.some(item => !item || typeof item.type !== 'string' || typeof item.provider !== 'string' || typeof item.thirdPartyUserId !== 'string')) throw new NotificationRequestError('error')
    return bindings
  },
}

export type MessageNotificationApi = typeof messageNotificationApi
