import { BookOpen } from 'lucide-react'

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-mark">
        <BookOpen size={22} strokeWidth={1.75} />
      </span>
      <span className="brand-words">
        <strong>CatStudy</strong>
        <small>lmnesStudy</small>
      </span>
    </div>
  )
}
