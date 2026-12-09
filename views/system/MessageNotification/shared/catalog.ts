import type { Composer } from 'vue-i18n'
import type { NotificationEnum, NotifyState, NotifyType } from '../../../../api/notice/messageNotificationTypes'

export interface NotificationChannel {
  id: string
  type: NotifyType
  provider: string
  labelKey: string
  group: 'instant' | 'telephone' | 'integration'
  secretFields: readonly string[]
  /** Missing saved values are valid only for credentials explicitly declared optional. */
  optionalSecretFields?: readonly string[]
  name?: string
  typeName?: string
  providerName?: string
  description?: string
  /** 当前提供商允许新增和切换多份独立配置。 */
  multipleConfigurations?: boolean
}

export const dingTalkRobotChannelId = 'dingTalk:dingTalkRobotWebHook'

/** Narrow catalog verified against existing UI choices and notify-component provider metadata. */
export const notificationChannels: readonly NotificationChannel[] = [
  { id: 'email:embedded', type: 'email', provider: 'embedded', labelKey: 'messageNotification.channel.email', group: 'instant', secretFields: ['password'] },
  { id: 'dingTalk:dingTalkMessage', type: 'dingTalk', provider: 'dingTalkMessage', labelKey: 'messageNotification.channel.dingTalkCorp', group: 'instant', secretFields: ['appSecret'] },
  { id: dingTalkRobotChannelId, type: 'dingTalk', provider: 'dingTalkRobotWebHook', labelKey: 'messageNotification.channel.dingTalkRobot', group: 'instant', secretFields: ['url', 'secret'], optionalSecretFields: ['secret'], multipleConfigurations: true },
  { id: 'weixin:corpMessage', type: 'weixin', provider: 'corpMessage', labelKey: 'messageNotification.channel.wechatCorp', group: 'instant', secretFields: ['corpSecret'] },
  { id: 'voice:aliyun', type: 'voice', provider: 'aliyun', labelKey: 'messageNotification.channel.voice', group: 'telephone', secretFields: ['secret'] },
  { id: 'sms:aliyunSms', type: 'sms', provider: 'aliyunSms', labelKey: 'messageNotification.channel.sms', group: 'telephone', secretFields: ['secret'] },
  { id: 'webhook:http', type: 'webhook', provider: 'http', labelKey: 'messageNotification.channel.webhook', group: 'integration', secretFields: [], multipleConfigurations: true },
  { id: 'telegram:bot', type: 'telegram', provider: 'bot', labelKey: 'messageNotification.channel.telegram', group: 'instant', secretFields: ['botToken'], multipleConfigurations: true },
]

/** 通知渠道与消息模板共用类型和提供商的导航文案。 */
export function notificationChannelLabels(t: Composer['t']) {
  function channelTitle(channel: NotificationChannel): string {
    return channel.labelKey ? t(channel.labelKey) : channel.name || channel.id
  }

  function typeTitle(type: string, name?: string): string {
    if (type === 'weixin') return t('messageNotification.channels.wechat')
    const key = `NoticeCenter.channel.type.${type}`
    // 运行时语言包使用平铺键，t 能解析这些键且保留接口名称回退。
    const translated = t(key, {}, { missingWarn: false, fallbackWarn: false })
    return translated === key ? name || type : translated
  }

  function providerTitle(channel: NotificationChannel): string {
    switch (channel.id) {
      case dingTalkRobotChannelId: return t('messageNotification.channels.groupRobot')
      case 'dingTalk:dingTalkMessage':
      case 'weixin:corpMessage': return t('messageNotification.channels.workNotification')
      default: return channel.providerName || channelTitle(channel)
    }
  }

  return { channelTitle, typeTitle, providerTitle }
}

export const notificationStates: readonly NotifyState[] = ['success', 'error', 'retrying', 'cancel']

/** 渠道配置与消息模板共用服务商入口，企业微信使用工作通知。 */
export function isConfigurableNotificationProvider(type: string, provider: string): boolean {
  return type !== 'weixin' || provider !== 'officialMessage'
}

export const notificationCapabilities = {
  config: { query: true, create: true, update: true, delete: true, send: true },
  template: { query: true, create: true, update: true, delete: true, send: true },
  history: { query: true, count: true, retry: false, export: true },
  memberBinding: true,
  internalInboxTemplate: false,
} as const

/** Frontend menu action codes; backend resource/action mappings are declared in baseMenu.json. */
export const notificationPermissions = {
  channels: {
    query: 'system/MessageNotification/Channels:query',
    add: 'system/MessageNotification/Channels:add',
    update: 'system/MessageNotification/Channels:update',
    delete: 'system/MessageNotification/Channels:delete',
    action: 'system/MessageNotification/Channels:action',
    bind: 'system/MessageNotification/Channels:bind',
  },
  templates: {
    query: 'system/MessageNotification/Templates:query',
    add: 'system/MessageNotification/Templates:add',
    update: 'system/MessageNotification/Templates:update',
    delete: 'system/MessageNotification/Templates:delete',
    action: 'system/MessageNotification/Templates:action',
  },
  records: { query: 'system/MessageNotification/Records:query' },
} as const

/** EnumDict labels come from the server; callers use this value for logic and requests only. */
export function notificationEnumValue(value: NotificationEnum | null | undefined): string {
  return typeof value === 'string' ? value : value?.value ?? ''
}

/** Preserve server-localized EnumDict text; a caller can translate a raw value separately. */
export function notificationEnumText(value: NotificationEnum | null | undefined): string {
  return typeof value === 'string' ? value : value?.text || value?.value || ''
}

/** Resolve entries in the supplied catalog; never substitute another provider's editor. */
export function findNotificationChannel(id: string | undefined, channels: readonly NotificationChannel[] = notificationChannels): NotificationChannel | undefined {
  return channels.find(channel => channel.id === id)
}

/** 钉钉工作通知也使用实例模板，避免与同类型的群机器人共享默认通道。 */
export function usesBusinessChannelKey(channelId: string): boolean {
  return channelId === 'dingTalk:dingTalkMessage' || !!findNotificationChannel(channelId)?.multipleConfigurations
}

/** Shared mapping for configuration/template DTOs and historical notifyType/provider pairs. */
export function resolveNotificationChannel(type: NotificationEnum | undefined, provider: NotificationEnum | undefined, channels: readonly NotificationChannel[] = notificationChannels): NotificationChannel | undefined {
  return findNotificationChannel(`${notificationEnumValue(type)}:${notificationEnumValue(provider)}`, channels)
}
