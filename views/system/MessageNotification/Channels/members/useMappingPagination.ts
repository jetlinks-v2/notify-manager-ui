import { computed, ref, watch } from 'vue'

/** 分页只切分根行，部门匹配项的祖先与子节点保留在同一页。 */
export function useMappingPagination<T>(rows: () => T[], closeEditor: () => void) {
  const page = ref(1)
  const pageSize = ref(12)
  function onChange(current: number, size = pageSize.value) {
    page.value = size === pageSize.value ? current : 1
    pageSize.value = size
    closeEditor()
  }
  watch(() => rows().length, count => {
    page.value = Math.min(page.value, Math.max(1, Math.ceil(count / pageSize.value)))
  })
  const pagination = computed(() => ({ current: page.value, pageSize: pageSize.value, total: rows().length, onChange }))
  const pageRows = computed(() => rows().slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
  return { page, pagination, pageRows }
}
