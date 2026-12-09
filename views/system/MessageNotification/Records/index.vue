<template>
  <FullPage :flex="true" transparentBackground class="notification-page notification-records">
    <j-pro-table
      class="notification-records__table pro-table__no-padding" mode="TABLE" row-key="id" :columns="columns" :alert-render="false"
      :data-source="rows" :loading="state === 'loading'" :no-pagination="true" :scroll="{ x: 1300 }" :row-selection="rowSelection"
    >
      <template #headerLeftRender>
        <div class="notification-page__toolbar notification-records__toolbar">
          <ConditionFilter
            :model-value="terms" :fields="fields" :common-fields="['notifyMessage', 'receiver', 'bizType', 'notifyType', 'notifyTime']"
            :disabled="!interactive" class="notification-records__filter"
            :placeholder="t('messageNotification.records.searchPlaceholder')"
            @update:model-value="editingTerms = $event" @change="changeTerms(editingTerms)"
          />
          <div class="notification-page__actions notification-records__actions">
            <SwitchGroup
              :model-value="selectedState || 'all'" :options="stateOptions" :disabled="!interactive"
              :aria-label="t('messageNotification.records.field.state')" @change="changeState"
            />
            <span v-if="selectionCount" aria-live="polite">{{ t('messageNotification.records.selectedCount', { count: selectionCount }) }}</span>
            <a-button v-if="selectionCount" type="link" @click="clearSelection">{{ t('messageNotification.records.clearSelection') }}</a-button>
            <a-button :disabled="!interactive || !selectionCount" @click="exportSelected"><AIcon type="ExportOutlined" />{{ t('messageNotification.records.exportSelected') }}</a-button>
          </div>
        </div>
      </template>
      <template #notifyTime="row">{{ tableCells.get(row.id)?.notifyTime }}</template>
      <template #channel="row"><span class="notification-records__channel"><IconValueView :value="tableCells.get(row.id)?.channelIcon" :size="16" />{{ tableCells.get(row.id)?.channel }}</span></template>
      <template #errorMessage="row"><span :title="tableCells.get(row.id)?.reason">{{ tableCells.get(row.id)?.reason }}</span></template>
      <template #state="row"><j-badge-status class="notification-records__status" :text="tableCells.get(row.id)?.stateLabel" :status="tableCells.get(row.id)?.state" :status-names="{ success: 'success', error: 'error', retrying: 'processing', cancel: 'default' }" /></template>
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
        <a-result
          v-if="state === 'unavailable' || state === 'forbidden' || state === 'error'"
          :status="state === 'error' ? 'error' : state === 'forbidden' ? '403' : 'info'"
          :title="t(`messageNotification.records.feedback.${state}`)"
          :sub-title="t(`messageNotification.records.feedback.${state}Description`)"
        >
          <template v-if="state === 'error'" #extra>
            <a-button @click="load">{{ t('messageNotification.records.reload') }}</a-button>
          </template>
        </a-result>
        <CloudEmpty v-else-if="state === 'empty'" :description="t('messageNotification.records.feedback.empty')" />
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
import IconValueView from '@jetlinks-web-core/components/IconValue/IconValueView.vue'
import CorePagination from '@jetlinks-web-core/components/CorePagination'
import ConditionFilter from '@jetlinks-web-core/components/ConditionFilter'
import { notificationPermissions } from '../shared'
import RecordDetail from './components/RecordDetail.vue'
import { useRecordsPage } from './useRecordsPage'

defineOptions({ name: 'MessageNotificationRecords' })
const {
  t, fields, editingTerms, stateOptions, columns, tableCells,
  rows, total, state, selected, detailOpen, terms, selectedState, pageIndex, pageSize,
  interactive, changeTerms, changeState, changePage, load, openDetail, restoreDetailFocus,
  selectionCount, rowSelection, clearSelection, exportSelected,
} = useRecordsPage()
</script>

<style scoped src="../shared/layout.css"></style>
<style scoped>
.notification-records__filter { flex: 0 1 28rem; max-width: 28rem; min-width: 0; }
.notification-records__table { flex: 1 1 0; min-height: 0; overflow: hidden; }
.notification-records__status { white-space: nowrap; }
.notification-records__channel { display: inline-flex; align-items: center; gap: var(--space-2); }
.notification-records__content { display: block; width: 100%; height: auto; padding: 0; overflow: hidden; text-align: left; }
.notification-records__content-text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notification-records__pagination { display: flex; flex-shrink: 0; justify-content: flex-end; }
@media (max-width: 48rem) {
  .notification-records__filter { flex-basis: 100%; max-width: none; }
  .notification-records__actions { max-width: 100%; }
  .notification-records__actions :deep(.switch-group) { overflow-x: auto; max-width: 100%; }
  .notification-records__pagination { justify-content: center; }
}
</style>
