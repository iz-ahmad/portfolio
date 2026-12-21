import { AppShell } from '@/components/AppShell'
import type { ContributionGrid, ContributionLevel, ContributionCell } from '@/types'

const CONTRIBUTIONS_API = 'https://github-contributions-api.jogruber.de/v4/iz-ahmad?y=last'
// Secondary source: GitHub's public contributions fragment (no token needed).
const GITHUB_FRAGMENT = 'https://github.com/users/iz-ahmad/contributions'

interface Day { date: string; count: number; level: number }

const THEME_INIT_SCRIPT = `try{if(localStorage.getItem('iz_site_theme')!=='light')document.documentElement.setAttribute('data-site-theme','dark')}catch(e){}`

async function fromJogruber(): Promise<Day[]> {
  const res = await fetch(CONTRIBUTIONS_API, { next: { revalidate: 86400 } })
  if (!res.ok) throw new Error('jogruber failed')
  const json = await res.json()
  return json.contributions as Day[]
}

// Scrapes the day cells (data-date / data-level) and their tooltips ("N contributions on …").
async function fromGitHub(): Promise<Day[]> {
  const res = await fetch(GITHUB_FRAGMENT, { next: { revalidate: 86400 } })
  if (!res.ok) throw new Error('github failed')
  const html = await res.text()

  const counts = new Map<string, number>()
  for (const m of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>\s*(No|\d+) contributions?/g)) {
    counts.set(m[1], m[2] === 'No' ? 0 : Number(m[2]))
  }
  const days: Day[] = []
  for (const m of html.matchAll(/<td[^>]*>/g)) {
    const date = m[0].match(/data-date="([^"]+)"/)?.[1]
    const level = m[0].match(/data-level="(\d)"/)?.[1]
    const id = m[0].match(/\bid="([^"]+)"/)?.[1]
    if (date && level && id) days.push({ date, level: Number(level), count: counts.get(id) ?? 0 })
  }
  return days.sort((a, b) => a.date.localeCompare(b.date))
}

async function loadDays(): Promise<Day[]> {
  for (const source of [fromJogruber, fromGitHub]) {
    try {
      const days = await source()
      if (Array.isArray(days) && days.length > 0) return days
    } catch { /* try next source */ }
  }
  throw new Error('all contribution sources failed')
}

// Bucket the flat, date-ordered day list into weekly columns (Sunday-first): grid[day 0-6][week 0-N].
async function fetchContributions(): Promise<ContributionGrid> {
  try {
    const days = await loadDays()
    const lead = new Date(`${days[0].date}T00:00:00Z`).getUTCDay()
    const weeks = Math.ceil((lead + days.length) / 7)
    const grid: ContributionCell[][] = Array.from({ length: 7 }, () =>
      Array.from({ length: weeks }, () => ({ level: 0 as ContributionLevel, count: 0 }))
    )
    days.forEach((d, i) => {
      const pos = lead + i
      grid[pos % 7][Math.floor(pos / 7)] = {
        level: Math.min(4, Math.max(0, d.level)) as ContributionLevel,
        count: d.count,
      }
    })
    return grid
  } catch {
    return Array.from({ length: 7 }, () => Array(52).fill({ level: 0, count: 0 }) as ContributionCell[])
  }
}

export default async function Home() {
  const contributions = await fetchContributions()
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      <AppShell contributions={contributions} />
    </>
  )
}
