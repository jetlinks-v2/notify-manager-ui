<template>
  <div class="sms-query">
    <a-button size="small" :loading="loading" :disabled="disabled" @click="emit('query')">
      {{ t(failed ? 'messageNotification.common.retry' : prefix + 'fetchSmsOptions') }}
    </a-button>
    <span>{{ t(prefix + 'smsQueryHint') }}</span>
    <a-alert v-for="message in messages" :key="message" type="warning" show-icon :message="message" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NotificationLoadState } from '../../../../../api/notice/messageNotificationState'

const props = defineProps<{ state: Record<'code' | 'signName', NotificationLoadState>; disabled: boolean }>()
const emit = defineEmits<{ query: [] }>()
const prefix = 'messageNotification.channels.templateSetup.'
const { t } = useI18n()
const loading = computed(() => Object.values(props.state).includes('loading'))
const isFailure = (state: NotificationLoadState) => ['error', 'forbidden', 'unavailable'].includes(state)
const failed = computed(() => Object.values(props.state).some(isFailure))
const messages = computed(() => (['code', 'signName'] as const).flatMap(key => {
  const state = props.state[key]
  const item = t('NoticeCenter.template.field.' + (key === 'code' ? 'smsTemplate' : 'signName'))
  if (state === 'empty') return [t(prefix + 'smsOptionsEmpty', { item })]
  return isFailure(state)
    ? [t(prefix + 'smsOptionsFailed', { item, reason: t('messageNotification.state.' + state) })] : []
}))
</script>

<style scoped>
.sms-query { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin-bottom: var(--space-2); font-size: var(--fs-12); color: var(--text-color-secondary); }
.sms-query .ant-alert { width: 100%; }
</style>
