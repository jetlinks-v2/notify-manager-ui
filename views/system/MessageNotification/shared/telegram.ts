import type { NotificationObject } from '../../../../api/notice/messageNotificationTypes'

export const telegramChannelId = 'telegram:bot'
export const telegramTextLimit = 4096

/** Chat ID 始终按字符串处理，避免负数群 ID 或大整数经过 Number 后失真。 */
export function validTelegramChatId(value: unknown, allowVariable = false): value is string {
  if (typeof value !== 'string' || !value.trim()) return false
  return /^-?[1-9][0-9]*$|^@[A-Za-z][A-Za-z0-9_]{4,}$/.test(value.trim())
    || allowVariable && /\$\{[^{}]+\}/.test(value)
}

/** 模板字段与试发共用正整数约束；未填写话题时不向供应商提交空值。 */
export function validTelegramThreadId(value: unknown): boolean {
  return value === undefined || value === null || value === ''
    || typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/** 只读取当前 Bot 的默认目标，不将平台账号、手机号或其他渠道的目标作为 Chat ID。 */
export function telegramTemplateDefaults(configuration: NotificationObject): NotificationObject {
  const value = configuration.messageTemplateDefaults
  return value && typeof value === 'object' && !Array.isArray(value) ? value as NotificationObject : {}
}

/** 保存前保留模板变量，最终展开值仍由后端校验；正文长度与 Java codePointCount 一致。 */
export function telegramTemplateIssue(template: NotificationObject): string | undefined {
  if (!validTelegramChatId(template.chatId, true)) return 'telegramChatIdInvalid'
  if (typeof template.text !== 'string' || !template.text.trim()) return 'telegramTextRequired'
  if (Array.from(template.text).length > telegramTextLimit) return 'telegramTextLimit'
  if (!validTelegramThreadId(template.messageThreadId)) return 'telegramThreadIdInvalid'
}

/** 仅归一化 Telegram 所有的字段，扩展数据和正文空白保持原样。 */
export function normalizeTelegramTemplate(template: NotificationObject): NotificationObject {
  const result: NotificationObject = { ...template, chatId: typeof template.chatId === 'string' ? template.chatId.trim() : template.chatId }
  if (result.messageThreadId === '' || result.messageThreadId === null) delete result.messageThreadId
  return result
}
