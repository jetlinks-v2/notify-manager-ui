<template>
  <div class="template-channel-navigation">
    <a-button-group class="template-channel-navigation__primary" role="group" :aria-label="t('messageNotification.templates.channelFilter')">
      <a-button v-for="group in groups" :key="group.key" class="template-channel-navigation__button"
        :disabled="disabled || (group.key === 'dingTalk' && group.configurationState === 'loading')"
        :class="{ 'is-active': group.key === activeGroup?.key }" :aria-pressed="group.key === activeGroup?.key" :title="`${group.label} · ${group.statusText}`" :aria-label="`${group.label} · ${group.statusText}`" @click="selectGroup(group.key)">
        <a-badge :status="group.configurationState === 'ready' ? 'success' : 'default'" />
        <span>{{ group.label }}</span>
      </a-button>
    </a-button-group>
    <a-tabs v-if="subChannels.length > 1" :active-key="activeTabKey" size="small" @change="selectChannel">
      <a-tab-pane v-for="tab in subChannels" :key="tab.key" :tab="tab.label" :disabled="disabled" />
    </a-tabs>
  </div>
</template>

<script setup lang="ts">
import { useTemplateChannelNavigation, type TemplateChannelNavigationProps } from '../hooks/useTemplateChannelNavigation'
const props = defineProps<TemplateChannelNavigationProps & { disabled?: boolean }>()
const emit = defineEmits<{ (event: 'change', id: string, configId?: string): void }>()
const { t, groups, activeGroup, subChannels, activeTabKey, selectGroup, selectChannel } = useTemplateChannelNavigation(props, emit)
</script>

<style scoped lang="less">
.template-channel-navigation {
  min-width: 0;
}

.template-channel-navigation__primary {
  display: flex;
  flex-wrap: wrap;
  row-gap: var(--space-1);
  width: 100%;
  max-width: 100%;
  padding-bottom: var(--space-1);
}

.template-channel-navigation__primary > :deep(.ant-btn) {
  flex-shrink: 0;
  padding-inline: var(--space-3);
}

.template-channel-navigation__primary .is-active {
  z-index: 1;
  color: var(--primary-color);
  background: var(--primary-color-1, var(--bg-sunken));
}

.template-channel-navigation__button {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

.template-channel-navigation :deep(.ant-tabs-nav) {
  margin: var(--space-2) 0 0;
}

.template-channel-navigation :deep(.ant-tabs-tab) {
  padding: var(--space-2) 0;
}

.template-channel-navigation :deep(.ant-tabs-content-holder) {
  display: none;
}
</style>
