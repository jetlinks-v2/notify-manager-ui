<template>
  <div class="wechat-members-summary">
    <div class="wechat-members-summary__bar" :aria-busy="model.autoMatching">
      <div v-if="available" class="wechat-members-summary__stats" role="status">
        <SkeletonText v-if="model.state === 'loading' || model.state === 'idle'" width="14rem" />
        <i18n-t v-else-if="['ready', 'empty'].includes(model.state)" :keypath="summaryKey" scope="global" tag="span">
          <template #bound>{{ model.stats.bound }}</template>
          <template #total>{{ model.stats.total }}</template>
          <template #unbound>{{ model.stats.unbound }}</template>
          <template #invalid><span :class="{ 'wechat-members-summary__invalid': model.stats.invalid > 0 }">{{ model.stats.invalid }}</span></template>
        </i18n-t>
        <span v-else>—</span>
      </div>
      <div class="wechat-members-summary__actions">
        <j-permission-button size="small" :has-permission="available" :loading="model.autoMatching" :disabled="!model.canAutoMatch" @click="emit('match')">{{ t('messageNotification.members.autoMatch') }}</j-permission-button>
        <slot />
      </div>
    </div>
    <a-alert v-if="available && failure && !hideReadFailure" type="error" show-icon :message="failure">
      <template v-if="showRetry" #action><a-button size="small" :disabled="model.busy || model.state === 'loading'" @click="emit('reload')">{{ t('messageNotification.members.retryRead') }}</a-button></template>
    </a-alert>
    <a-alert v-else-if="available && model.saved" type="success" show-icon :message="t('messageNotification.members.saved')" />
    <a-alert v-else-if="available && model.state === 'ready' && !model.busy && model.matchCount === 0" type="info" show-icon :message="t('messageNotification.members.noMatches')" />
  </div>
</template>
<script setup lang="ts">
import SkeletonText from '@jetlinks-web-core/components/SkeletonText'
import { useWechatMembersFeedback, type WechatMembersSummaryModel } from './useWechatMembersDrawer'
const props = withDefaults(defineProps<{ model: WechatMembersSummaryModel; available?: boolean; hideReadFailure?: boolean; summaryKey?: string }>(), { available: true, summaryKey: 'messageNotification.members.summary' })
const emit = defineEmits<{ (event: 'match' | 'reload'): void }>()
const { t, failure, showRetry } = useWechatMembersFeedback(() => props.model)
</script>
<style scoped lang="less">
.wechat-members-summary {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.wechat-members-summary__bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--r-2);
}
.wechat-members-summary__stats {
  font-variant-numeric: tabular-nums;
  flex: 1 1 auto;
  min-width: 0;
}
.wechat-members-summary__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-left: auto;
}
.wechat-members-summary__invalid {
  color: var(--danger);
}
</style>
