/**
 * 只有按下鼠标时就落在遮罩上的点击，才允许关闭弹窗。
 *
 * click 的 target 是按下与松开位置的最近公共祖先：在弹窗内选中文字、
 * 拖到弹窗外松手时，target 会变成遮罩，以前会把弹窗关掉。记录按下位置
 * 即可区分“真正点击外部”和“只是拖到外部松手”。
 */
export function useBackdropDismiss(dismiss: () => void) {
  let pressed = false

  function onMousedown(event: MouseEvent): void {
    pressed = event.target === event.currentTarget
  }

  function onClick(event: MouseEvent): void {
    if (pressed && event.target === event.currentTarget) dismiss()
    pressed = false
  }

  return { onMousedown, onClick }
}
