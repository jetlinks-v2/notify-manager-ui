<template>
  <div class="telegram-preview">
    <TemplatePhoneFrame :title="applicationName">
      <div class="telegram-preview__target">{{ t('messageNotification.telegram.chatId') }}: {{ recipients || '—' }}</div>
      <div v-if="parsed.template.messageThreadId" class="telegram-preview__target">{{ t('messageNotification.telegram.messageThreadId') }}: {{ parsed.template.messageThreadId }}</div>
      <div class="telegram-preview__message"><TemplateMessageText :text="text || t('NoticeCenter.template.empty.noContent')" /></div>
      <div v-if="displayTime" class="telegram-preview__time">{{ displayTime }}</div>
    </TemplatePhoneFrame>
    <p class="telegram-preview__hint">{{ t('messageNotification.telegram.plainTextHint') }}</p>
  </div>
</template>

<script setup lang="ts">
import type { TemplatePreviewController } from '../../channelViewTypes'
import TemplatePhoneFrame from '../TemplatePhoneFrame.vue'
import TemplateMessageText from '../TemplateMessageText.vue'

const props = defineProps<{ preview: TemplatePreviewController; editing?: boolean }>()
const { t, text, recipients, applicationName, displayTime, parsed } = props.preview
</script>

<style scoped lang="less">
.telegram-preview {
  min-width: 0;
}
.telegram-preview__target,
.telegram-preview__time {
  margin-bottom: var(--space-2);
  color: var(--text-color-secondary);
  overflow-wrap: anywhere;
}
.telegram-preview__message {
  padding: var(--space-3);
  border-radius: var(--r-3);
  background: var(--bg-elev);
}
.telegram-preview__time {
  margin-top: var(--space-2);
  text-align: right;
}
.telegram-preview__hint {
  margin: var(--space-3) 0 0;
  color: var(--text-color-secondary);
  text-align: center;
}
</style>
