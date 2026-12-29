<template>
  <div class="ding-editor">
    <a-form-item v-for="field in advancedFields" :key="field.key" :label="t(field.labelKey)" :required="field.required"
      :html-for="field.commaSeparated ? `${recipientId}-${field.key}` : undefined">
      <div @focusin="captureProviderCaret($event, field.path)" @click="captureProviderCaret($event, field.path)" @keyup="captureProviderCaret($event, field.path)" @input="captureProviderCaret($event, field.path)">
        <TemplateProviderField :id="field.commaSeparated ? `${recipientId}-${field.key}` : undefined" :field="field" :editor="editor" />
      </div>
    </a-form-item>
    <template v-if="!robot">
      <div class="ding-editor__field">
        <div class="ding-editor__label"><label>{{ t('NoticeCenter.template.field.title') }}</label><span>{{ title.length }}</span></div>
        <TemplateVariableInput :value="title" :disabled="disabled" :aria-label="t('messageNotification.templates.visual.title')" @update:value="changeTitle" />
      </div>
      <div class="ding-editor__field">
        <div class="ding-editor__label"><label>{{ t('messageNotification.templates.visual.body') }}</label></div>
        <TemplateVariableInput :value="body" multiline :rows="7" :disabled="disabled" :aria-label="t('messageNotification.templates.visual.body')" @update:value="changeBody" />
        <p class="ding-editor__hint">{{ t('messageNotification.templates.visual.markdownHint') }}</p>
      </div>
    </template>
    <template v-else>
      <div v-for="field in mainFields" :key="field.key" class="ding-editor__field">
        <div class="ding-editor__label"><label>{{ field.key === 'message' ? t('messageNotification.templates.visual.body') : t(field.labelKey) }}</label><span v-if="field.kind === 'input'">{{ String(fieldValue(field) ?? '').length }}</span></div>
        <div @focusin="captureProviderCaret($event, field.path)" @click="captureProviderCaret($event, field.path)" @keyup="captureProviderCaret($event, field.path)" @input="captureProviderCaret($event, field.path)">
          <TemplateProviderField :field="field" :editor="editor" />
        </div>
        <p v-if="field.key === 'message'" class="ding-editor__hint">{{ t('messageNotification.templates.visual.markdownHint') }}</p>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue'
import type { TemplateDraft } from '../../model'
import type { TemplateEditorController } from '../../channelViewTypes'
import { useDingTalkTemplateEditor } from '../../hooks/useDingTalkTemplateEditor'
import TemplateVariableInput from '../../variables/TemplateVariableInput.vue'
import TemplateProviderField from '../../variables/TemplateProviderField.vue'

const props = defineProps<{ draft: TemplateDraft; editor: TemplateEditorController; disabled?: boolean }>()
const recipientId = useId()
const { t, fieldValue, captureProviderCaret } = props.editor
const { title, body, robot, mainFields, advancedFields, changeTitle, changeBody } = useDingTalkTemplateEditor(props.editor)
</script>

<style scoped lang="less">
.ding-editor {
  min-width: 0;
}
.ding-editor__field {
  margin-bottom: var(--space-4);
}
.ding-editor__label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
  color: var(--text-color-secondary);
}
.ding-editor__label > span {
  color: var(--text-color-disabled);
}
.ding-editor__hint {
  margin: var(--space-1) 0 0;
  color: var(--text-color-secondary);
  line-height: 1.6;
}
.ding-editor__field :deep(textarea) {
  min-height: 8.75rem;
  line-height: 1.65;
}
</style>
