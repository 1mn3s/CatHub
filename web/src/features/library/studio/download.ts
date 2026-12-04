export function downloadFile(name: string, contents: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadSvg(svg: SVGSVGElement, title: string) {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.removeAttribute('style')
  if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${svg.width.baseVal.value} ${svg.height.baseVal.value}`)
  if (svg.viewBox.baseVal.width > 0 && svg.viewBox.baseVal.height > 0) {
    clone.setAttribute('width', String(svg.viewBox.baseVal.width))
    clone.setAttribute('height', String(svg.viewBox.baseVal.height))
  }
  downloadFile(`${title || 'diagrama'}.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml')
}
