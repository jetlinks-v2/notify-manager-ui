<template>
  <FullPage :flex="true" transparentBackground class="notification-page notification-records">
    <ResponsiveToolbar>
      <template #leading>
        <a-segmented
          class="notification-records__states" :value="selectedState || 'all'" :options="stateOptions"
          :disabled="!interactive" :aria-label="t('messageNotification.records.field.state')" @change="changeState"
        >
          <template #label="{ payload }">
            {{ payload.label }}
            <SkeletonText v-if="countState === 'loading' || countState === 'idle'" :width="18" :height="12" />
            <span v-else :class="{ 'notification-records__zero': payload.count === 0 }">{{ countState === 'ready' ? payload.count ?? '—' : '—' }}</span>
          </template>
        </a-segmented>
      </template>
      <template #search>
        <ConditionFilter
          :model-value="draftTerms" :fields="fields" :common-fields="['notifyMessage', 'receiver', 'bizType', 'notifyType', 'notifyTime']"
          :disabled="!interactive" class="notification-records__filter"
          :placeholder="t('messageNotification.records.searchPlaceholder')"
          @update:model-value="draftTerms = $event" @change="commitTerms"
        />
      </template>
      <template #actions>
        <a-tooltip :title="t('messageNotification.records.reload')">
          <a-button :aria-label="t('messageNotification.records.reload')" :disabled="!interactive"
            :loading="state === 'loading' || countState === 'loading'" @click="refresh">
            <template #icon><AIcon type="ReloadOutlined" /></template>
          </a-button>
        </a-tooltip>
      </template>
      <template v-if="selectionCount" #selection>
        <a-space wrap>
          <span aria-live="polite">{{ t('messageNotification.records.selectedCount', { count: selectionCount }) }}</span>
          <a-button type="link" @click="clearSelection">{{ t('messageNotification.records.clearSelection') }}</a-button>
          <j-permission-button :has-permission="notificationPermissions.records.query" :disabled="!interactive" @click="exportSelected">
            <AIcon type="ExportOutlined" />{{ t('messageNotification.records.exportSelected') }}
          </j-permission-button>
        </a-space>
      </template>
    </ResponsiveToolbar>
    <j-pro-table
      class="notification-records__table pro-table__no-padding" mode="TABLE" row-key="id" :columns="columns" :alert-show="false" :body-style="{ padding: 0, background: 'transparent' }"
      :data-source="rows" :loading="state === 'loading'" :no-pagination="true" :scroll="{ x: 1300 }" :row-selection="rowSelection"
    >
      <template #notifyTime="row"><span class="notification-records__time">{{ tableCells.get(row.id)?.notifyTime }}</span></template>
      <template #channel="row"><span class="notification-records__channel"><IconValueView :value="tableCells.get(row.id)?.channelIcon" :size="16" />{{ tableCells.get(row.id)?.channel }}</span></template>
      <template #errorMessage="row"><span :title="tableCells.get(row.id)?.reason">{{ tableCells.get(row.id)?.reason }}</span></template>
      <template #state="row"><StatusTag class="notification-records__status" :bordered="false" :text="tableCells.get(row.id)?.stateLabel" :status="historyStateStatus(tableCells.get(row.id)?.state)" /></template>
      <template #receiver="row"><span :title="tableCells.get(row.id)?.receiver">{{ tableCells.get(row.id)?.receiver }}</span></template>
      <template #notifyMessage="row">
        <j-permission-button
          v-if="tableCells.get(row.id)?.message" type="link" class="notification-records__content"
          :title="tableCells.get(row.id)?.message?.text"
          :has-permission="notificationPermissions.records.query" @click="openDetail(row, $event)"
        >
          <span v-if="tableCells.get(row.id)?.message?.html" class="notification-records__content-text" v-html="tableCells.get(row.id)?.message?.html" />
          <span v-else class="notification-records__content-text">{{ tableCells.get(row.id)?.message?.text }}</span>
        </j-permission-button>
        <span v-else>{{ t('comm.table.empty-2') }}</span>
      </template>
      <template #action="row">
        <TableActions>
          <TableActionsItem common>
            <j-permission-button
              type="link" size="small" :has-permission="notificationPermissions.records.query"
              :tooltip="{ title: t('messageNotification.records.viewDetail') }" @click="openDetail(row, $event)"
            ><template #icon><span role="img" :aria-label="t('messageNotification.records.viewDetail')"><AIcon type="EyeOutlined" /></span></template></j-permission-button>
          </TableActionsItem>
        </TableActions>
      </template>
      <template #emptyText>
        <div>
          <a-result
            v-if="state === 'unavailable' || state === 'forbidden' || state === 'error'"
            :status="state === 'error' ? 'error' : state === 'forbidden' ? '403' : 'info'"
            :title="t(`messageNotification.records.feedback.${state}`)"
            :sub-title="t(`messageNotification.records.feedback.${state}Description`)"
          >
            <template v-if="state === 'error'" #extra>
              <a-button @click="refresh">{{ t('messageNotification.records.reload') }}</a-button>
            </template>
          </a-result>
          <CloudEmpty v-else-if="state === 'empty'" :description="t('messageNotification.records.feedback.empty')" />
        </div>
      </template>
    </j-pro-table>
    <div v-if="state === 'ready' || state === 'empty'" class="notification-records__pagination">
      <CorePagination
        v-if="total !== undefined && total > 0" :current="pageIndex + 1" :page-size="pageSize"
        :total="total" @change="changePage"
      />
      <a-space v-else-if="total === undefined">
        <a-button :disabled="pageIndex === 0" @click="changePage(pageIndex, pageSize)">{{ t('messageNotification.records.previous') }}</a-button>
        <span>{{ t('messageNotification.records.pageNumber', { page: pageIndex + 1 }) }}</span>
        <a-button :disabled="rows.length < pageSize" @click="changePage(pageIndex + 2, pageSize)">{{ t('messageNotification.records.next') }}</a-button>
      </a-space>
    </div>
    <RecordDetail v-model:open="detailOpen" :record="selected" @closed="restoreDetailFocus" />
  </FullPage>
</template>

<script setup lang="ts">
import { useAgentPageFields } from '@jetlinks-web-core/layout/components/AiChat/useAgentPageFields'
import { notificationRouteNames } from '../shared/navigation'
import { notificationPageFields } from '../shared/pageFields'
import StatusTag from '@jetlinks-web-core/components/StatusTag/index.vue'
import ResponsiveToolbar from '@jetlinks-web-core/components/ResponsiveToolbar'
import SkeletonText from '@jetlinks-web-core/components/SkeletonText'
import { historyStateStatus } from './presentation'
import IconValueView from '@jetlinks-web-core/components/IconValue/IconValueView.vue'
import CorePagination from '@jetlinks-web-core/components/CorePagination'
import ConditionFilter from '@jetlinks-web-core/components/ConditionFilter'
import { notificationPermissions } from '../shared'
import RecordDetail from './components/RecordDetail.vue'
import { useRecordsPage } from './useRecordsPage'

defineOptions({ name: 'MessageNotificationRecords' })
const {
  t, fields, draftTerms, countState, stateOptions, columns, tableCells,
  rows, total, state, selected, detailOpen, selectedState, pageIndex, pageSize,
  interactive, commitTerms, changeState, changePage, refresh, openDetail, restoreDetailFocus,
  selectionCount, rowSelection, clearSelection, exportSelected,
} = useRecordsPage()

useAgentPageFields(notificationRouteNames.records, () => {
  if (!interactive.value || !['ready', 'empty'].includes(state.value)) return []
  return notificationPageFields('records', t)
}, 'query')
</script>

<style scoped lang="less">
@import '../shared/layout.less';

.notification-records__filter {
  flex: 0 1 28rem;
  max-width: 28rem;
  min-width: 0;
}
.notification-records__table {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.notification-records__status {
  white-space: nowrap;
}
.notification-records__channel {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.notification-records__content {
  display: block;
  width: 100%;
  height: auto;
  padding: 0;
  overflow: hidden;
  text-align: left;
}
.notification-records__content-text {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.notification-records__pagination {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
}
.notification-records__states {
  overflow-x: auto;
  overscroll-behavior: contain;
  max-width: 100%;
  white-space: nowrap;
}
.notification-records__states,
.notification-records__time,
.notification-records__pagination {
  font-variant-numeric: tabular-nums;
}
.notification-records__zero {
  color: var(--text-color-disabled);
}
</style>
