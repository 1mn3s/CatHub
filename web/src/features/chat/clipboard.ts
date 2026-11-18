// Keep selection semantics, but never export decorative SVG/control markup to
// rich-text consumers that may turn unknown elements into literal tag names.
export function copyChatSelection(event: {
  currentTarget: HTMLElement; clipboardData: DataTransfer; preventDefault: () => void
}) {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return
  const range = selection.getRangeAt(0)
  if (!event.currentTarget.contains(range.commonAncestorContainer)) return
  const fragment = range.cloneContents()
  fragment.querySelectorAll('svg,button').forEach((node) => node.remove())
  const container = document.createElement('div')
  container.style.cssText = 'position:fixed;left:-100000px;top:0;white-space:pre-wrap'
  container.setAttribute('aria-hidden', 'true')
  container.append(fragment)
  document.body.append(container)
  try {
    event.clipboardData.setData('text/plain', container.innerText)
    event.clipboardData.setData('text/html', container.innerHTML)
    event.preventDefault()
  } finally { container.remove() }
}
