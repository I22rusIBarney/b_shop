import { useEffect, useMemo, useState } from 'react'
import { get, post, type Payment } from '../../lib/api'
import { rub } from '../../lib/format'
import { ErrorBox, Field, Spinner, Toggle, useAction, useLoad } from '../../ui/kit'

interface Info {
  refunded: number
  left: number
  no_refund?: string
  withdraw?: string
  no_withdraw?: string
  withdrawn: boolean
}

/** Возврат денег и отзыв покупки. Перед подтверждением показывает, что именно произойдёт. */
export function RefundForm({ p, onDone, onCancel }: { p: Payment; onDone: (p: Payment) => void; onCancel: () => void }) {
  const info = useLoad(() => get<Info>(`/api/admin/payments/${p.id}/refund`), [p.id])
  const { busy, run } = useAction()
  const [money, setMoney] = useState(true)
  const [sum, setSum] = useState('')
  const [take, setTake] = useState(true)
  const [tell, setTell] = useState(true)
  // Повторное нажатие с тем же ключом не вернёт деньги дважды; новая сумма — новый ключ.
  const key = useMemo(() => crypto.randomUUID(), [p.id, sum, info.data?.left])
  const d = info.data
  useEffect(() => {
    if (d) setSum(String(d.left / 100).replace('.', ','))
  }, [d])
  if (info.error) return <ErrorBox text={info.error} retry={info.reload} />
  if (!d)
    return (
      <div className="center">
        <Spinner />
      </div>
    )
  const canMoney = !d.no_refund
  const canTake = !d.no_withdraw
  const kop = Math.round(Number(sum.replace(/\s/g, '').replace(',', '.')) * 100)
  const badSum = !(kop >= 100 && kop <= d.left)
  const doMoney = canMoney && money
  const doTake = canTake && take
  const part = doMoney && !badSum && kop < d.left

  const go = () =>
    run(
      async () => {
        const r = await post<{ payment: Payment; pending: boolean }>(`/api/admin/payments/${p.id}/refund`, { key, amount: doMoney ? kop : 0, withdraw: doTake, tell })
        onDone(r.payment)
      },
      doMoney ? 'Возврат отправлен' : 'Покупка отозвана',
    )

  return (
    <div className="stack">
      {d.refunded > 0 && <p className="small muted" style={{ margin: 0 }}>Уже возвращено {rub(d.refunded)}.</p>}
      {canMoney ? (
        <>
          <Toggle checked={money} onChange={setMoney} label="Вернуть деньги" hint="Туда же, откуда платили" />
          {money && (
            <Field label={`Сумма, ₽ (до ${rub(d.left)})`} hint={part ? 'Часть суммы: чек «Мой налог» останется прежним, поправьте его вручную' : undefined}>
              <input className="input num" inputMode="decimal" value={sum} onChange={(e) => setSum(e.target.value.replace(/[^\d.,]/g, ''))} aria-invalid={badSum} />
            </Field>
          )}
        </>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>Деньги: {d.no_refund}.</p>
      )}
      {canTake ? <Toggle checked={take} onChange={setTake} label="Отозвать покупку" hint={d.withdraw} /> : <p className="small muted" style={{ margin: 0 }}>Отзыв: {d.no_withdraw}.</p>}
      {(canMoney || canTake) && (
        <>
          <Toggle checked={tell} onChange={setTell} label="Написать клиенту" hint="В бот или на почту" />
          <button className="btn danger" disabled={busy || (!doMoney && !doTake) || (doMoney && badSum)} onClick={go}>
            {doMoney ? `Вернуть ${badSum ? '' : rub(kop)}${doTake ? ' и отозвать' : ''}` : 'Отозвать покупку'}
          </button>
        </>
      )}
      <button className="btn secondary" onClick={onCancel}>
        Назад
      </button>
    </div>
  )
}

/** Вернуть можно только оплаченное. */
export const refundable = (p: Payment) => p.status === 'succeeded' || (p.status === 'refunded' && !p.withdrawn_at && !!p.applied_at)
