<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { displayValue, isBlob } from '../api'
import { useColumnWidths } from '../columns'
import { hexPreview } from '../hex'
import { useCellSelection } from '../selection'
import { useVirtualRows } from '../virtual'
import type { CellValue, Row } from '../types'
import CellEditor from './CellEditor.vue'

const props = defineProps<{
  columns: string[]
  rows: Row[]
}>()

const viewing = ref<{ row: Row; column: string } | null>(null)

function cellClass(value: CellValue): string {
  if (value === null || value === undefined) return 'null'
  if (isBlob(value)) return 'mono'
  return typeof value === 'number' ? 'mono' : ''
}

function cellText(value: CellValue): string {
  if (value === null || value === undefined) return 'NULL'
  if (isBlob(value)) return hexPreview(value.b64)
  return displayValue(value)
}

// Worked out once per result, not once per repaint: a pick repaints the grid on
// every mouse move.
const cells = computed(() =>
  props.rows.map((row) => props.columns.map((c) => ({ text: cellText(row[c]), cls: cellClass(row[c]) }))),
)

const {
  widths, totalWidth, menu: columnMenu, resizing, startResize, fitColumn,
  openMenu, closeMenu, fitMenuColumn, defaultMenuColumn, copyMenuColumn, compressAllColumns, fitAllColumns,
} = useColumnWidths({
  columns: () => props.columns,
  cells: () => cells.value,
})

const scroller = ref<HTMLElement | null>(null)
const { first, visible, padTop, padBottom, onScroll } = useVirtualRows(scroller, () => props.rows)

const drawn = computed(() =>
  visible.value.map((row, at) => {
    const index = first.value + at
    return { index, row, cells: cells.value[index] }
  }),
)

const { picked, copied, isPicked, onCellDown, onCellOver, clearSelection } = useCellSelection<Row>({
  columns: () => props.columns,
  rows: () => props.rows,
  text: cellText,
  enabled: () => viewing.value === null,
  scroller: () => scroller.value,
})

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeMenu()
}

onMounted(() => {
  window.addEventListener('click', closeMenu)
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  window.removeEventListener('click', closeMenu)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="result-grid">
    <!-- Always drawn: picking a cell must not shift the grid under the pointer. -->
    <div class="pick-bar">
      <span v-if="picked">{{ picked }} &middot; Ctrl+C</span>
      <span v-if="copied" class="badge">{{ copied }}</span>
    </div>

    <div ref="scroller" class="grid-wrap" @scroll.passive="onScroll" @click.self="clearSelection">
      <table class="grid fixed" :style="{ width: totalWidth + 'px' }">
        <colgroup>
          <col v-for="(c, i) in columns" :key="c" :style="{ width: widths[i] }" />
        </colgroup>
        <thead>
          <tr>
            <th
              v-for="c in columns"
              :key="c"
              class="nosort"
              @contextmenu.prevent="openMenu(c, $event)"
            >
              {{ c }}
              <span
                class="col-resize"
                :class="{ active: resizing === c }"
                title="Drag to resize · double-click to fit text"
                @pointerdown.stop="startResize(c, $event)"
                @click.stop
                @dblclick.stop="fitColumn(c)"
              ></span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="padTop" class="spacer" :style="{ height: padTop + 'px' }">
            <td :colspan="columns.length"></td>
          </tr>
          <tr v-for="item in drawn" :key="item.index">
            <td
              v-for="(c, ci) in columns"
              :key="c"
              :data-row="item.index"
              :data-col="ci"
              :class="[item.cells[ci].cls, { picked: isPicked(item.index, ci) }]"
              :title="item.cells[ci].text + '  (double-click)'"
              @mousedown="onCellDown(item.index, ci, $event)"
              @mouseenter="onCellOver(item.index, ci)"
              @dblclick="viewing = { row: item.row, column: c }"
            >
              {{ item.cells[ci].text }}
            </td>
          </tr>
          <tr v-if="padBottom" class="spacer" :style="{ height: padBottom + 'px' }">
            <td :colspan="columns.length"></td>
          </tr>
          <tr v-if="!rows.length">
            <td :colspan="columns.length" class="empty">no rows</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="columnMenu"
      class="menu"
      :style="{ left: columnMenu.x + 'px', top: columnMenu.y + 'px' }"
    >
      <button @click="copyMenuColumn">Copy column name</button>
      <hr />
      <button @click="fitMenuColumn">Reset width to fit text</button>
      <button @click="defaultMenuColumn">Default width</button>
      <hr />
      <button @click="compressAllColumns">Compress all columns</button>
      <button @click="fitAllColumns">Fit all columns</button>
    </div>

    <CellEditor
      v-if="viewing"
      :column="viewing.column"
      :value="viewing.row[viewing.column]"
      :row-key="null"
      :can-write="false"
      @close="viewing = null"
    />
  </div>
</template>
