import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import type { NotificationConfigQuery } from '@jetlinks-web-core/components/NotificationConfig/types'
import { isNotificationSecretMask } from '../../shared'
import { messageNotificationApi, queryNotificationConfig } from '../../../../../api/notice/messageNotification'
import { classifyNotificationFailure, type NotificationLoadState } from '../../../../../api/notice/messageNotificationState'
import { normalizeSmsSigns, normalizeSmsTemplates } from '../../../../notice/template/hooks/noticeTemplateRemoteOptions'
import type { NoticeTemplateFieldOption } from '../../../../notice/template/hooks/noticeTemplateFormModel'
import type { ChannelDraftEntry } from '../useChannelWorkspace'
import { smsCredentialsChanged } from '../channelSchema'

type SmsChoices = { code: NoticeTemplateFieldOption[]; signName: NoticeTemplateFieldOption[] }
type SmsOptionKey = keyof SmsChoices

/** 已保存且凭据不变时使用 ID。草稿只在主动查询时提交连接字段，不发送模板或旧密钥占位符。 */
export function useSmsTemplateOptions(entry: Ref<ChannelDraftEntry | undefined>, canEdit: Ref<boolean>,
                                      query: NotificationConfigQuery = queryNotificationConfig) {
  const source = computed(() => {
    const current = entry.value
    if (!current || !canEdit.value) return
    const { type, provider, configuration } = current.draft
    if (current.baseline?.id && !smsCredentialsChanged(configuration, current.baseline.configuration)) {
      return current.baseline.id
    }
    const { regionId, accessKeyId, secret } = configuration
    if (typeof regionId !== 'string' || !regionId.trim() || typeof accessKeyId !== 'string' || !accessKeyId.trim()
      || typeof secret !== 'string' || !secret.trim() || isNotificationSecretMask(secret)) return
    return (command: string) => query(command, { type, provider, configuration: { regionId, accessKeyId, secret } })
  })
  const choices = shallowRef<SmsChoices>({ code: [], signName: [] })
  const state = ref<Record<SmsOptionKey, NotificationLoadState>>({ code: 'idle', signName: 'idle' })
  let generation = 0

  async function reload() {
    const version = ++generation
    const id = source.value
    choices.value = { code: [], signName: [] }
    const initialState = id ? 'loading' : 'idle'
    state.value = { code: initialState, signName: initialState }
    if (!id) return
    const active = () => version === generation && source.value === id
    async function load(key: SmsOptionKey, fetchOptions: () => Promise<NoticeTemplateFieldOption[]>) {
      try {
        const options = await fetchOptions()
        if (!active()) return
        choices.value = { ...choices.value, [key]: options }
        state.value[key] = options.length ? 'ready' : 'empty'
      } catch (error) {
        if (active()) state.value[key] = classifyNotificationFailure(error)
      }
    }
    // 模板和签名独立回显，单项查询失败也可以选择另一项。
    await Promise.all([
      load('code', async () => normalizeSmsTemplates(await messageNotificationApi.getSmsTemplates(id))),
      load('signName', async () => normalizeSmsSigns(await messageNotificationApi.getSmsSigns(id))),
    ])
  }
  watch(source, value => {
    ++generation
    choices.value = { code: [], signName: [] }
    state.value = { code: 'idle', signName: 'idle' }
    if (typeof value === 'string') void reload()
  }, { immediate: true, flush: 'sync' })
  onScopeDispose(() => { ++generation })
  const loading = computed(() => state.value.code === 'loading' || state.value.signName === 'loading')
  return { canQuery: computed(() => !!source.value), choices, state, loading, reload }
}
