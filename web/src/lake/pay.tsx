import { useState } from 'react'
import { useApp } from '../lib/app'
import { MethodPicker, type PayState } from '../ui/pay'
import { Sheet } from '../ui/kit'

/** Payment method as one underlined word next to the price; the list opens in a sheet. */
export function MethodLink({ pay, autopay }: { pay: PayState; autopay: boolean }) {
  const { config } = useApp()
  const [open, setOpen] = useState(false)
  const m = config.payment_methods.find((x) => x.code === pay.method)
  if (!m) return <span>Оплата временно недоступна</span>
  if (config.payment_methods.length < 2) return <span style={{ fontWeight: 600 }}>{m.title}</span>
  return (
    <>
      <button type="button" className="lk-link" onClick={() => setOpen(true)}>
        {m.title}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Чем платить">
        <MethodPicker state={pay} title="" autopay={autopay} />
        <button className="btn block" style={{ marginTop: 14 }} onClick={() => setOpen(false)}>
          Готово
        </button>
      </Sheet>
    </>
  )
}

/** "Renew by itself" is always in sight when the card would be saved. */
export function AutoToggle({ pay }: { pay: PayState }) {
  const { config } = useApp()
  if (!config.save_card) return null
  return (
    <button type="button" role="switch" aria-checked={pay.save} className="lk-row lk-toggle" onClick={() => pay.setSave(!pay.save)}>
      <span>Продлевать автоматически</span>
      <span className={pay.save ? 'lk-sw on' : 'lk-sw'} />
    </button>
  )
}
