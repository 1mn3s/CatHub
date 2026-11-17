import {
  Atom,
  BookOpen,
  Braces,
  BrainCircuit,
  Cloud,
  Cpu,
  FileText,
  FlaskConical,
  GraduationCap,
  Landmark,
  Languages,
  Layers3,
  Monitor,
  Network,
  NotebookPen,
  Palette,
  Route,
  ShieldCheck,
  Sigma
} from 'lucide-react'

export function iconForTitle(title: string) {
  const name = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (/programa|codigo|software|typescript/.test(name)) return Braces
  if (/infra|hardware/.test(name)) return Monitor
  if (/rede/.test(name)) return Network
  if (/iot|internet das coisas/.test(name)) return Cpu
  if (/cloud|devops/.test(name)) return Cloud
  if (/seguranca/.test(name)) return ShieldCheck
  if (/inteligencia artificial|dados/.test(name)) return BrainCircuit
  if (/docencia|educacao|certifica/.test(name)) return GraduationCap
  if (/ingles|alemao|japones|portugues|idioma/.test(name)) return Languages
  if (/matematica/.test(name)) return Sigma
  if (/fisica/.test(name)) return Atom
  if (/quimica|biologia/.test(name)) return FlaskConical
  if (/historia|geografia|economia/.test(name)) return Landmark
  if (/arte|design|cultura/.test(name)) return Palette
  return FileText
}

export function iconForCurriculum(kind: string, title: string) {
  if (kind === 'area') return iconForTitle(title)
  if (kind === 'subject') return BookOpen
  if (kind === 'course') return Route
  if (kind === 'module') return Layers3
  if (kind === 'lesson') return NotebookPen
  return FileText
}
