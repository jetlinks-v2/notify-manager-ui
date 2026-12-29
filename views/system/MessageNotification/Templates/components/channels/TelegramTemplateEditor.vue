<template>
  <div class="telegram-editor">
    <a-form-item v-for="field in editor.fields.value" :key="field.key" :label="editor.t(field.labelKey)" :required="field.required"
      :validate-status="field.key === 'text' && textLimitError ? 'error' : undefined" :help="field.key === 'text' ? textLimitError : undefined">
      <TemplateProviderField :field="field" :editor="editor" />
      <p v-if="field.key === 'chatId'" class="telegram-editor__hint">{{ editor.t('messageNotification.telegram.chatIdHint') }}</p>
      <p v-if="field.key === 'messageThreadId'" class="telegram-editor__hint">{{ editor.t('messageNotification.telegram.threadHint') }}</p>
      <p v-if="field.key === 'text'" class="telegram-editor__hint" :class="{ 'telegram-editor__hint--invalid': textLimitError }" role="status">
        {{ editor.t('messageNotification.telegram.characterCount', { count, limit: telegramTextLimit }) }}
      </p>
    </a-form-item>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { TemplateDraft } from '../../model'
import type { TemplateEditorController } from '../../channelViewTypes'
import { telegramTextLimit } from '../../../shared/telegram'
import TemplateProviderField from '../../variables/TemplateProviderField.vue'

const props = defineProps<{ draft: TemplateDraft; editor: TemplateEditorController; disabled?: boolean }>()
const count = computed(() => Array.from(props.editor.valueAtPath(['text'])).length)
const textLimitError = computed(() => count.value > telegramTextLimit ? props.editor.t('messageNotification.templates.telegramTextLimit') : undefined)
</script>

<style scoped lang="less">
.telegram-editor {
  min-width: 0;
}
.telegram-editor__hint {
  margin: var(--space-1) 0 0;
  color: var(--text-color-secondary);
}
.telegram-editor__hint--invalid {
  color: var(--danger);
}
.telegram-editor :deep(.ant-form-item-has-error .template-variable-input) {
  border-color: var(--danger);
}
</style>
