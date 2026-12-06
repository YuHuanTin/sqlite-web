import { computed, onUnmounted, reactive, ref, watch, type ComputedRef, type Ref } from 'vue'

/** 一个已渲染的单元格：文本和决定字体的 class。 */
export interface GridCell {
  text: string
  cls: string
}

export interface ColumnMenuState {
  x: number
  y: number
  column: string
}

export interface ColumnWidths {
  widths: ComputedRef<string[]>
  totalWidth: ComputedRef<number>
  menu: Ref<ColumnMenuState | null>
  resizing: Ref<string | null>
  startResize: (name: string, event: PointerEvent) => void
  fitColumn: (name: string) => void
  openMenu: (name: string, event: MouseEvent) => void
  closeMenu: () => void
  fitMenuColumn: () => void
  defaultMenuColumn: () => void
  copyMenuColumn: () => void
  compressAllColumns: () => void
  fitAllColumns: () => void
}

const MIN_WIDTH = 56
// 未手动调整过的列的默认宽度上限。长值仍会被省略号截断，这里只保证表头名称不被截断。
const DEFAULT_MAX_WIDTH = 340
// 防止异常大的值（关闭截断时一个单元格可能有上兆字节），不是设计限制。
const FIT_MAX_WIDTH = 100_000

// th/td 的 padding 是 4px 8px，文字可用宽度比列宽少 16px。
const CELL_PADDING = 16
// 给排序箭头留出的空间，表头测量本身不包含它。
const SORT_ROOM = 16

const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const HEADER_FONT = `700 13px ${FONT_STACK}`
const CELL_FONT = `13px ${FONT_STACK}`
const MONO_FONT = '12px ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'

let measurer: CanvasRenderingContext2D | null = null

// 用 Canvas 测量真实字形而不是数字符："ffff" 比 "iiii" 宽，旧算法还忽略了 padding，表头才会显示成 "fa..."。
function textWidth(text: string, font: string): number {
  if (!measurer) {
    measurer = document.createElement('canvas').getContext('2d')
    if (!measurer) return text.length * 8
  }
  measurer.font = font
  return measurer.measureText(text).width
}

function columnWidth(name: string, rows: GridCell[][], at: number, max: number): number {
  let width = textWidth(name, HEADER_FONT) + CELL_PADDING + SORT_ROOM
  for (const row of rows) {
    const cell = row[at]
    if (!cell) continue
    const candidate = textWidth(cell.text, cell.cls === 'mono' ? MONO_FONT : CELL_FONT) + CELL_PADDING
    if (candidate > width) width = candidate
  }
  return Math.round(Math.min(max, Math.max(MIN_WIDTH, Math.ceil(width) + 2)))
}

export interface ColumnWidthOptions {
  columns: () => string[]
  cells: () => GridCell[][]
}

export function useColumnWidths(options: ColumnWidthOptions): ColumnWidths {
  // 这里只记录用户拖拽或适配过的列，其余列按内容测量。
  const manual = reactive<Record<string, number>>({})
  const menu = ref<ColumnMenuState | null>(null)
  const resizing = ref<string | null>(null)

  const autoWidths = computed(() =>
    options.columns().map((name, at) => columnWidth(name, options.cells(), at, DEFAULT_MAX_WIDTH)),
  )

  // 拖拽时每次 pointermove 都会写 manual；把测量拆到独立的 computed，拖动只重算下面这个廉价的映射。
  const numericWidths = computed(() =>
    options.columns().map((name, at) => {
      const set = manual[name]
      return set === undefined ? autoWidths.value[at] : set
    }),
  )
  const widths = computed(() => numericWidths.value.map((width) => `${width}px`))
  // 显式给表格设置总宽度，固定布局下列宽就不会被剩余空间重新分配。
  const totalWidth = computed(() => numericWidths.value.reduce((sum, width) => sum + width, 0))

  function fitWidth(name: string): number {
    const at = options.columns().indexOf(name)
    if (at === -1) return MIN_WIDTH
    return columnWidth(name, options.cells(), at, FIT_MAX_WIDTH)
  }

  function fitColumn(name: string): void {
    manual[name] = fitWidth(name)
  }

  function resetAll(): void {
    for (const name of Object.keys(manual)) delete manual[name]
  }

  function openMenu(name: string, event: MouseEvent): void {
    menu.value = {
      x: Math.max(0, Math.min(event.clientX, window.innerWidth - 220)),
      y: Math.max(0, Math.min(event.clientY, window.innerHeight - 120)),
      column: name,
    }
  }

  function closeMenu(): void {
    menu.value = null
  }

  function fitMenuColumn(): void {
    const at = menu.value
    closeMenu()
    if (at) fitColumn(at.column)
  }

  function defaultMenuColumn(): void {
    const at = menu.value
    closeMenu()
    if (at) delete manual[at.column]
  }

  function copyMenuColumn(): void {
    const at = menu.value
    closeMenu()
    if (at) void navigator.clipboard?.writeText(at.column).catch(() => {})
  }

  function compressAllColumns(): void {
    closeMenu()
    for (const name of options.columns()) manual[name] = MIN_WIDTH
  }

  function fitAllColumns(): void {
    closeMenu()
    for (const [at, name] of options.columns().entries()) {
      manual[name] = columnWidth(name, options.cells(), at, FIT_MAX_WIDTH)
    }
  }

  // 换表或换查询投影就是另一个表格，形状不同时不能沿用旧的列宽。
  let signature = ''
  watch(
    () => options.columns().join('\u0000'),
    (next) => {
      if (next !== signature) {
        signature = next
        resetAll()
      }
    },
    { immediate: true },
  )

  let stopDrag: (() => void) | null = null

  function startResize(name: string, event: PointerEvent): void {
    if (event.button !== 0) return
    const th = (event.currentTarget as HTMLElement).closest('th')
    if (!th) return

    const pointerId = event.pointerId
    const startX = event.clientX
    const startWidth = th.getBoundingClientRect().width
    resizing.value = name
    document.body.classList.add('col-resizing')

    const move = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return
      const width = Math.round(startWidth + e.clientX - startX)
      manual[name] = Math.max(MIN_WIDTH, Math.min(FIT_MAX_WIDTH, width))
    }
    const stop = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return
      resizing.value = null
      document.body.classList.remove('col-resizing')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stopDrag = null
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    stopDrag = () => stop(event)
  }

  onUnmounted(() => {
    stopDrag?.()
    document.body.classList.remove('col-resizing')
  })

  return {
    widths,
    totalWidth,
    menu,
    resizing,
    startResize,
    fitColumn,
    openMenu,
    closeMenu,
    fitMenuColumn,
    defaultMenuColumn,
    copyMenuColumn,
    compressAllColumns,
    fitAllColumns,
  }
}
