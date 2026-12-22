<script setup lang="ts">
import type { CodeNameType, HistoryLogResult } from '@/dto/CommonTypesDto'
import { useFetchTo } from '@/composables/useFetch'
import { ref, watch, computed } from 'vue'
import { useRouter } from 'vue-router'
import {
  getLabelByColumnName,
  getTagColorByClientStatus,
  getFormattedHtml,
  fieldActionMap,
  removePrefix,
  formatDatetime,
  formatDate,
} from '@/services/ForestClientService'
import User16 from '@carbon/icons-vue/es/user/16'
import Location16 from '@carbon/icons-vue/es/location/16'
import Document16 from '@carbon/icons-vue/es/document/16'
import NetworkEnterprise16 from '@carbon/icons-vue/es/network--enterprise/16'
import ChevronUp16 from '@carbon/icons-vue/es/chevron--up/16'
import ChevronDown16 from '@carbon/icons-vue/es/chevron--down/16'
import Enterprise16 from '@carbon/icons-vue/es/enterprise/16'
import TaskAdd16 from '@carbon/icons-vue/es/task--add/16'
import UserAvatar20 from '@carbon/icons-vue/es/user--avatar/20'
import UserSearch from '@carbon/pictograms/es/user--search'
import useSvg from '@/composables/useSvg'

// Carbon pagination & select components
import '@carbon/web-components/es/components/pagination/index'
import '@carbon/web-components/es/components/select/index'

const router = useRouter()
const clientNumber = router.currentRoute.value.params.id as string

const showDetails = ref<{ [index: number]: boolean }>({})
const toggleDetails = (index: number) => {
  showDetails.value[index] = !showDetails.value[index]
}

const auditTables: CodeNameType[] = [
  { code: 'CLI', name: 'Client summary' },
  { code: 'CTC', name: 'Contacts' },
  { code: 'DBA', name: 'Doing business as' },
  { code: 'LOC', name: 'Locations' },
  { code: 'RCT', name: 'Related clients' },
]

const selectedAuditTables = ref<string[]>([])

const selectedAuditTableNames = computed<string[]>(() =>
  selectedAuditTables.value
    .map((code) => {
      const found = auditTables.find((t) => t.code === code)
      return found ? found.name : undefined
    })
    .filter((name): name is string => Boolean(name)),
)

const historyLogs = ref<HistoryLogResult[]>([])
const pageNumber = ref(1)
const pageSize = ref(20)
const totalItems = ref(0)

const uri = computed(() => {
  const params = new URLSearchParams()
  params.append('page', (pageNumber.value - 1).toString())
  params.append('size', pageSize.value.toString())
  if (selectedAuditTables.value.length > 0) {
    params.append('sources', selectedAuditTables.value.join(','))
  }
  return `/api/clients/history-logs/${clientNumber}?${params.toString()}`
})

const { response, fetch, loading } = useFetchTo(uri, historyLogs)

let lastFetchedUri = uri.value

const triggerFetch = () => {
  if (loading.value) return
  if (lastFetchedUri !== uri.value) {
    lastFetchedUri = uri.value
    fetch()
  }
}

watch(uri, () => {
  triggerFetch()
})

watch(loading, (isLoading) => {
  if (!isLoading) {
    triggerFetch()
  }
})

watch(selectedAuditTables, () => {
  pageNumber.value = 1
})

watch(
  response,
  () => {
    const totalCount = Number.parseInt(response.value?.headers?.['x-total-count'] || '0')
    totalItems.value = totalCount
  },
  { immediate: true },
)

const paginate = (event: any) => {
  if (event.detail?.page !== undefined) {
    pageNumber.value = event.detail.page
  }
  if (event.detail?.pageSize !== undefined) {
    pageSize.value = event.detail.pageSize
  }
}

const onPageSizeChange = (event: any) => {
  const path = event.composedPath?.() || []
  const paginationEl = event.currentTarget as any
  const pageSizeSelect =
    paginationEl?.shadowRoot?.querySelector?.('#page-size-select') || paginationEl?._pageSizeSelect
  const pagesSelect =
    paginationEl?.shadowRoot?.querySelector?.('#pages-select') || paginationEl?._pagesSelect

  const isPagesSelect =
    path.some((el: any) => el?.id === 'pages-select' || el === pagesSelect) ||
    event.target?.id === 'pages-select' ||
    event.target === pagesSelect

  if (isPagesSelect) return

  const isPageSizeSelect =
    path.some((el: any) => el?.id === 'page-size-select' || el === pageSizeSelect) ||
    event.target?.id === 'page-size-select' ||
    event.target === pageSizeSelect ||
    !isPagesSelect

  if (!isPageSizeSelect) return

  const rawValue = event.detail?.value ?? pageSizeSelect?.value ?? paginationEl?.pageSize

  const newSize = Number.parseInt(rawValue, 10)

  if (!Number.isNaN(newSize) && newSize > 0 && newSize !== pageSize.value) {
    pageSize.value = newSize
    pageNumber.value = 1
  }
}

watch(
  () => historyLogs.value,
  (newLogs) => {
    if (!newLogs) {
      historyLogs.value = []
      return
    }
    showDetails.value = {}
    newLogs.forEach((_, index) => {
      showDetails.value[index] = false
    })
  },
  { immediate: true },
)

const fieldReasonPriorityMap: { [actionCode: string]: string[] } = {
  ADDR: ['address', 'city', 'provinceDesc', 'stateDesc', 'countryDesc', 'postalCode', 'zipCode'],
  ID: ['clientIdTypeDesc', 'clientIdentification'],
}

const getReasonForColumn = (historyLog: any, columnName: string): string | null => {
  const possibleActionCodes = fieldActionMap[columnName]
  console.log(possibleActionCodes, historyLog, columnName)
  if (!possibleActionCodes || !historyLog.reasons || historyLog.reasons.length === 0) {
    return null
  }

  for (const actionCode of possibleActionCodes) {
    const reasonObj = historyLog.reasons.find((r: any) => r.actionCode === actionCode)
    if (reasonObj) {
      const priorityList = fieldReasonPriorityMap[actionCode]

      // If this is a grouped field like ADDR, apply filtering logic
      if (priorityList) {
        // Find the last column (from priority list) that appears in the log details
        const lastMatchingColumn = [...priorityList]
          .reverse()
          .find((col) => historyLog.details.some((d: any) => d.columnName === col))

        if (columnName === lastMatchingColumn) {
          return reasonObj.reason
        } else {
          return null
        }
      }

      return reasonObj.reason
    }
  }

  return null
}

const userSearchSvg = useSvg(UserSearch)
</script>

<template>
  <div class="card-02 history-card">
    <div class="history-content">
      <multiselect-input-component
        id="filterById"
        label="Filter by activity"
        tip=""
        initial-value="All activities"
        :model-value="auditTables"
        :selectedValues="selectedAuditTableNames"
        required
        required-label
        :validations="[]"
        style="width: 36rem"
        @update:selected-value="
          selectedAuditTables =
            Array.isArray($event) && $event.length ? $event.map((item) => item.code) : []
        "
      />

      <div style="height: 2rem"></div>

      <div class="history-indicator-line" v-if="loading">
        <div class="skeleton-group">
          <cds-skeleton-text v-shadow="1" class="heading-03-skeleton" />
          <cds-skeleton-text v-shadow="1" class="heading-03-skeleton" />
          <cds-skeleton-text v-shadow="1" class="heading-03-skeleton" />
          <div></div>
        </div>
      </div>

      <template v-if="!loading">
        <div
          v-for="(historyLog, index) in historyLogs || []"
          :key="index"
          class="history-indicator-line"
          id="historyLogsId"
        >
          <table class="full-width-fixed-table">
            <colgroup>
              <col style="width: 1.5rem" />
              <col />
            </colgroup>
            <tbody>
              <tr style="text-align: left">
                <th style="vertical-align: middle">
                  <span v-if="historyLog.tableName === 'ClientLocation'"><Location16 /></span>
                  <span v-if="historyLog.tableName === 'ClientContact'"><User16 /></span>
                  <span v-if="historyLog.tableName === 'RelatedClient'"
                    ><NetworkEnterprise16
                  /></span>
                  <span v-if="historyLog.tableName === 'ClientDoingBusinessAs'"
                    ><Enterprise16
                  /></span>
                  <span
                    v-if="
                      historyLog.tableName === 'ClientInformation' &&
                      historyLog.identifierLabel !== 'Client created'
                    "
                    ><Document16 />
                  </span>
                  <span
                    v-if="
                      historyLog.tableName === 'ClientInformation' &&
                      historyLog.identifierLabel === 'Client created'
                    "
                    ><TaskAdd16
                  /></span>
                </th>
                <th style="vertical-align: bottom">
                  <h5>{{ historyLog.identifierLabel }}</h5>
                </th>
              </tr>
              <tr>
                <td></td>
                <td class="label-02">{{ formatDate(historyLog.updateTimestamp) }}</td>
              </tr>
              <tr>
                <td>
                  <div class="hide-show-button">
                    <cds-button kind="ghost" @click="toggleDetails(index)">
                      <span class="icon-label-inline">
                        {{ showDetails[index] ? 'Hide' : 'Show more' }}
                        <ChevronUp16 v-if="showDetails[index]" />
                        <ChevronDown16 v-if="!showDetails[index]" />
                      </span>
                    </cds-button>
                  </div>
                </td>
                <td></td>
              </tr>

              <tr v-if="showDetails[index]" :id="'logDetails' + index">
                <td></td>
                <td class="card-03">
                  <div
                    id="historyLogDtlsId"
                    v-for="(historyDtlsLog, dtlsIndex) in historyLog.details"
                    :key="dtlsIndex"
                  >
                    <p class="label-02" v-if="getLabelByColumnName(historyDtlsLog.columnName)">
                      {{ getLabelByColumnName(historyDtlsLog.columnName) }}
                    </p>

                    <p>
                      <span class="table-container">
                        <div class="table-row">
                          <div class="table-cell" v-if="historyDtlsLog.oldValue">
                            <del class="helper-text">
                              <span
                                v-dompurify-html="getFormattedHtml(historyDtlsLog.oldValue)"
                              ></span> </del
                            >&nbsp;
                          </div>
                          <div class="table-cell">
                            <span
                              v-if="
                                historyDtlsLog.columnName === 'clientStatusDesc' ||
                                historyDtlsLog.columnName === 'locnExpiredInd'
                              "
                            >
                              <cds-tag :type="getTagColorByClientStatus(historyDtlsLog.newValue)">
                                <span>{{ historyDtlsLog.newValue }}</span>
                              </cds-tag>
                            </span>

                            <span
                              v-else
                              v-dompurify-html="getFormattedHtml(historyDtlsLog.newValue)"
                            ></span>
                          </div>
                        </div>
                      </span>
                    </p>

                    <div
                      v-if="getReasonForColumn(historyLog, historyDtlsLog.columnName)"
                      class="history-meta-section"
                    >
                      <p class="label-02">Reason for change</p>
                      <p>
                        {{ getReasonForColumn(historyLog, historyDtlsLog.columnName) }}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p class="label-02">Performed by</p>
                    <p class="icon-label-inline">
                      <UserAvatar20 />
                      {{ removePrefix(historyLog.updateUserid) }} &middot;
                      {{ formatDatetime(historyLog.updateTimestamp) }}
                    </p>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <div class="empty-table-list" v-if="!loading && (!historyLogs || historyLogs.length === 0)">
        <user-search-svg alt="User search pictogram" class="standard-svg" />
        <p class="heading-02">
          No results for the selected
          <span v-if="selectedAuditTables.length === 1">filter</span>
          <span v-else>filters</span>
        </p>
        <p class="body-compact-01">Consider adjusting the filters and try again.</p>
      </div>
    </div>

    <div class="paginator" v-if="totalItems > 0">
      <cds-pagination
        items-per-page-text="Items per page:"
        :key="`${totalItems}-${pageSize}`"
        :page="pageNumber"
        :page-size="pageSize"
        :total-items="totalItems"
        @cds-pagination-changed-current="paginate"
        @cds-select-selected="onPageSizeChange"
      >
        <cds-select-item
          v-for="size in [10, 20, 50, 100]"
          :key="size"
          :value="size"
          :selected="pageSize === size"
        >
          {{ size }}
        </cds-select-item>
      </cds-pagination>
    </div>
  </div>
</template>
