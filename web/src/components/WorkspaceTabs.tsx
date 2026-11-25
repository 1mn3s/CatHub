import './workspace-tabs.css'

export function WorkspaceTabs({
  id,
  label,
  tabs,
  value,
  onChange
}: {
  id: string
  label: string
  tabs: { id: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="workspace-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${id}-${tab.id}-tab`}
          aria-controls={`${id}-${tab.id}-panel`}
          aria-selected={value === tab.id}
          tabIndex={value === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => {
            const next =
              event.key === 'ArrowRight'
                ? (index + 1) % tabs.length
                : event.key === 'ArrowLeft'
                  ? (index + tabs.length - 1) % tabs.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? tabs.length - 1
                      : null
            if (next === null) return
            event.preventDefault()
            document.getElementById(`${id}-${tabs[next].id}-tab`)?.focus()
            onChange(tabs[next].id)
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
