import type { CatalogPlan } from '../lib/api'

export const art = (name: string) => `/lake/${name}.webp`

/** Бобры, которых можно выбрать для тарифа в админке. */
export const planArts: [string, string][] = [
  ['', 'Подобрать автоматически'],
  ['float', 'Обычный, сливовый капюшон'],
  ['baby', 'Бобрёнок с жёлудем'],
  ['premium', 'Золотой, со звездой'],
  ['max', 'Чёрный, в очках'],
  ['empire', 'Король в короне'],
  ['happy', 'Довольный'],
  ['gift', 'С подарком'],
]

const ladder = ['float', 'baby', 'premium', 'max', 'empire']

/** Picture of a plan: the one picked in the admin, else by its place in the price ladder. */
export function planArt(p: { art?: string; price: number }, prices: number[]): string {
  if (p.art) return p.art
  const sorted = [...new Set(prices)].sort((a, b) => a - b)
  const i = Math.max(0, sorted.indexOf(p.price))
  if (sorted.length >= ladder.length) return ladder[Math.round((i / Math.max(1, sorted.length - 1)) * (ladder.length - 1))]
  return ladder[ladder.length - sorted.length + i]
}

/** Regular price per month: the one-month offer when there is one. */
export function monthly(p: CatalogPlan): number {
  return p.offers.find((o) => o.unit === 'month' && o.amount === 1)?.price ?? p.price_per_month
}

/** Праздничный бобр: с 15 декабря по 14 января. */
export function newYear(now = new Date()): boolean {
  const m = now.getMonth()
  const d = now.getDate()
  return (m === 11 && d >= 15) || (m === 0 && d <= 14)
}

export function deviceArt(platform: string | null | undefined): string {
  const p = (platform || '').toLowerCase()
  if (/tv/.test(p)) return 'd-tv'
  if (/ipad|tablet/.test(p)) return 'd-tablet'
  if (/win|mac|linux|desktop/.test(p)) return 'd-laptop'
  return 'd-phone'
}
