import {
  Atom,
  BookOpen,
  Brain,
  Cat,
  Coffee,
  Compass,
  Crown,
  Feather,
  Flame,
  Rocket,
  Sparkles,
  Terminal
} from 'lucide-react'
import { useAppearance } from '../features/appearance/AppearanceContext'

export const BRAND_ICONS = {
  cat: Cat,
  book: BookOpen,
  sparkles: Sparkles,
  brain: Brain,
  terminal: Terminal,
  rocket: Rocket,
  compass: Compass,
  flame: Flame,
  crown: Crown,
  atom: Atom,
  feather: Feather,
  coffee: Coffee
} as const

export function Logo({ compact = false }: { compact?: boolean }) {
  const { settings } = useAppearance()
  const name = settings.brandName || 'CatHub'
  const tagline = settings.brandTagline
  const IconComp =
    BRAND_ICONS[settings.brandIcon as keyof typeof BRAND_ICONS] || BRAND_ICONS.cat
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'CH'

  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`} aria-label={name}>
      {(settings.brandMode === 'mascot' || settings.brandMode === 'compact-cat' ||
        (settings.brandMode === 'icon' && settings.brandIcon === 'cat')) && (
        <span className="brand-logo-frame" aria-hidden="true">
          <img
            className="brand-logo"
            src="/logo.png"
            width={compact ? 32 : 36}
            height={compact ? 32 : 36}
            decoding="async"
            alt=""
          />
        </span>
      )}
      {settings.brandMode === 'icon' && settings.brandIcon !== 'cat' && (
        <span className="brand-mark brand-custom-badge" aria-hidden="true">
          <IconComp size={compact ? 18 : 20} />
        </span>
      )}
      {settings.brandMode === 'emoji' && (
        <span className="brand-mark brand-custom-badge brand-emoji-badge" aria-hidden="true">
          {settings.brandEmoji || '🐱'}
        </span>
      )}
      {settings.brandMode === 'monogram' && (
        <span className="brand-mark brand-custom-badge brand-monogram-badge" aria-hidden="true">
          {initials}
        </span>
      )}
      <span className="brand-words">
        <strong>{name}</strong>
        {tagline && !compact && <small>{tagline}</small>}
      </span>
    </div>
  )
}
