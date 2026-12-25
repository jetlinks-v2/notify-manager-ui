<template>
  <p v-if="type === 'sms' && !queryCommand" class="hint">{{ t('messageNotification.channelTest.smsManualHint') }}</p>
  <a-form-item name="configuration" :rules="[{ validator: checkConfiguration }]">
    <a-form-item-rest>
      <ChannelConfiguration :entry="entry" :disabled="!!disabled" @field="update" />
    </a-form-item-rest>
  </a-form-item>
  <SmsQueryAction v-if="type === 'sms' && queryCommand" :state="sms.state.value"
    :disabled="!!disabled || !sms.canQuery.value" @query="sms.reload" />
  <NotificationFields :metadata="display" :suggestions="suggestions" :disabled="disabled" v-model:template="template"
    :placeholders="{ code: 'SMS_123456' }" />
  <slot />
  <TemplatePreview :draft="preview" :channel="channel" :config="sender" editing />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import NotificationFields from '@jetlinks-web-core/components/NotificationConfig/NotificationFields.vue'
import type { NotificationConfigProps, NotificationValues } from '@jetlinks-web-core/components/NotificationConfig/types'
import { resolveNotificationChannel } from './shared'
import ChannelConfiguration from './Channels/ChannelConfiguration.vue'
import SmsQueryAction from './Channels/templateSetup/SmsQueryAction.vue'
import { useSmsTemplateOptions } from './Channels/templateSetup/useSmsTemplateOptions'
import type { ChannelDraftEntry } from './Channels/useChannelWorkspace'
import { channelDefinition } from './Channels/configuration/channelMetadata'
import { emailSmtpEndpoints, findEmailSmtpEndpoint } from './Channels/configuration/emailSmtpCatalog'
import TemplatePreview from './Templates/components/TemplatePreview.vue'
import { createTemplateDraft } from './Templates/model'
import { escapeEmailText } from './Templates/definition/emailTemplateContent'

const props = defineProps<NotificationConfigProps>()
const configuration = defineModel<NotificationValues>('configuration', { required: true })
const template = defineModel<Record<string, string>>('template', { required: true })
const { t } = useI18n()
const { type, id: provider, name } = props.metadata
const channel = resolveNotificationChannel(type, provider)!
const base = { type, provider, name }
const display = computed(() => ({
  ...props.metadata,
  template: props.metadata.template.map(field => ({
    ...field, name: t(type === 'sms' ? 'messageNotification.channelTest.fields.' + field.id
      : 'messageNotification.templates.' + field.id, field.name || field.id),
  })),
}))

// 沿用渠道配置的分组、凭据编辑和推荐项。这里只编辑调用方给出的字段，推荐值也允许手填。
const entry = computed<ChannelDraftEntry>(() => {
  const definition = channelDefinition(channel, { properties: props.metadata.configuration.map(field => ({
    id: field.id, name: field.name, valueType: { type: field.type, expands: { required: true, maxLength: 256 } },
  })) })
  definition.fields = definition.fields.filter(field => field.key !== 'testTemplate')
  for (const field of definition.fields) {
    if (field.key === 'host') {
      field.suggestions = emailSmtpEndpoints.filter(item => item.encryption === 'ssl')
        .map(item => ({ value: item.host, label: item.host + ' (' + t(item.labelKey) + ')' }))
    } else if (field.key === 'regionId') {
      field.suggestions = field.options?.map(item => ({ value: String(item.value), label: item.label ? t(item.label) : String(item.value) }))
      field.options = undefined
    }
  }
  return { key: channel.id, draft: { ...base, configuration: configuration.value },
    isNew: true, snapshot: JSON.stringify({ ...base, configuration: {} }), issues: [], definition }
})

const sms = useSmsTemplateOptions(computed(() => type === 'sms' && props.queryCommand ? entry.value : undefined),
  computed(() => !props.disabled), props.queryCommand)
const suggestions = computed(() => type === 'sms' && props.queryCommand
  ? Object.fromEntries(Object.entries(sms.choices.value).map(([key, options]) => [
    key, options.map(item => ({ value: String(item.value), label: item.label })),
  ])) : undefined)

function update(key: string, value: unknown) {
  if (props.disabled) return
  const next = { ...configuration.value, [key]: typeof value === 'number' || typeof value === 'string' ? value : '' }
  const smtp = key === 'host' && findEmailSmtpEndpoint(value)
  if (smtp && smtp.encryption === 'ssl') next.port = smtp.port
  if (type === 'sms' && configuration.value[key] !== next[key]) template.value = {}
  configuration.value = next
}

async function checkConfiguration() {
  for (const field of props.metadata.configuration) {
    const value = configuration.value[field.id]
    // 端口范围由原有数字输入和调用方的提交校验处理，元数据表单也共用提交校验。
    const invalid = field.type === 'int' ? !Number.isInteger(value)
      : typeof value !== 'string' || !value.trim() || value.length > 256
    if (invalid) {
      const label = t('messageNotification.channels.fields.' + field.id, field.name || field.id)
      throw new Error(label + ' · ' + t('messageNotification.channels.validation.invalidValue'))
    }
  }
}

// 预览仅接收发件人和模板，连接参数、密钥与示例正文都不写入通知资源。
const sender = computed(() => ({ ...base, id: channel.id, configuration: { sender: configuration.value.sender } }))
const preview = computed(() => createTemplateDraft({
  ...base, id: '', configId: channel.id,
  template: { ...template.value, ...(type === 'email'
    ? { text: escapeEmailText(props.previewText ?? '') } : { message: props.previewText }) },
}))
</script>

<style scoped>
.hint { color: var(--text-color-secondary); font-size: var(--fs-12); margin: 0 0 var(--space-3); }
</style>
