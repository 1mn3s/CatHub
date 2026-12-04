export type ImageFilterMode =
  | 'none'
  | 'grayscale'
  | 'invert'
  | 'sepia'
  | 'threshold'
  | 'sobel'
  | 'blur'

export function processPixelBuffer(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  opts: { filter: ImageFilterMode; brightness: number; contrast: number; threshold: number }
): { output: Uint8ClampedArray; histogram: number[] } {
  const out = new Uint8ClampedArray(src.length)
  const cFactor = (259 * (opts.contrast + 255)) / (255 * (259 - opts.contrast))
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))

  // Base brightness + contrast
  for (let i = 0; i < src.length; i += 4) {
    out[i] = clamp(cFactor * (src[i] - 128) + 128 + opts.brightness)
    out[i + 1] = clamp(cFactor * (src[i + 1] - 128) + 128 + opts.brightness)
    out[i + 2] = clamp(cFactor * (src[i + 2] - 128) + 128 + opts.brightness)
    out[i + 3] = src[i + 3]
  }

  if (opts.filter === 'grayscale' || opts.filter === 'threshold') {
    for (let i = 0; i < out.length; i += 4) {
      const g = Math.round(0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2])
      const v = opts.filter === 'threshold' ? (g >= opts.threshold ? 255 : 0) : g
      out[i] = out[i + 1] = out[i + 2] = v
    }
  } else if (opts.filter === 'invert') {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = 255 - out[i]
      out[i + 1] = 255 - out[i + 1]
      out[i + 2] = 255 - out[i + 2]
    }
  } else if (opts.filter === 'sepia') {
    for (let i = 0; i < out.length; i += 4) {
      const r = out[i], g = out[i + 1], b = out[i + 2]
      out[i] = clamp(0.393 * r + 0.769 * g + 0.189 * b)
      out[i + 1] = clamp(0.349 * r + 0.686 * g + 0.168 * b)
      out[i + 2] = clamp(0.272 * r + 0.534 * g + 0.131 * b)
    }
  } else if (opts.filter === 'sobel') {
    const gray = new Float32Array(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4
        gray[y * width + x] = 0.299 * out[idx] + 0.587 * out[idx + 1] + 0.114 * out[idx + 2]
      }
    }
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const tl = gray[(y - 1) * width + (x - 1)]
        const t = gray[(y - 1) * width + x]
        const tr = gray[(y - 1) * width + (x + 1)]
        const l = gray[y * width + (x - 1)]
        const r = gray[y * width + (x + 1)]
        const bl = gray[(y + 1) * width + (x - 1)]
        const b = gray[(y + 1) * width + x]
        const br = gray[(y + 1) * width + (x + 1)]
        const gx = -tl + tr - 2 * l + 2 * r - bl + br
        const gy = -tl - 2 * t - tr + bl + 2 * b + br
        const mag = clamp(Math.sqrt(gx * gx + gy * gy))
        const idx = (y * width + x) * 4
        out[idx] = out[idx + 1] = out[idx + 2] = mag
      }
    }
  } else if (opts.filter === 'blur') {
    const copy = new Uint8ClampedArray(out)
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        let sr = 0, sg = 0, sb = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const k = ((y + dy) * width + (x + dx)) * 4
            sr += copy[k]; sg += copy[k + 1]; sb += copy[k + 2]
          }
        }
        const idx = (y * width + x) * 4
        out[idx] = Math.round(sr / 9)
        out[idx + 1] = Math.round(sg / 9)
        out[idx + 2] = Math.round(sb / 9)
      }
    }
  }

  const histogram = new Array<number>(16).fill(0)
  for (let i = 0; i < out.length; i += 4) {
    const lum = 0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2]
    histogram[Math.min(15, Math.floor(lum / 16))]++
  }
  return { output: out, histogram }
}
