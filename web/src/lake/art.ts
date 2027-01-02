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
  ['red', 'Красный, с билетом'],
  ['blue', 'Синий, лапа на сердце'],
  ['white', 'Белый, в маске'],
  ['green', 'Зелёный, с клевером'],
  ['pink', 'Розовый, с цветком'],
  ['diamond', 'Бирюзовый, с алмазом'],
]

/** Название без эмодзи: крупный двухцветный шрифт превращает их в силуэты. */
export function plain(name: string): string {
  return name.replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3]/gu, '').replace(/\s+/g, ' ').trim() || name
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
