import { Btn, Scene, Top } from './scene'

/** Страница не загрузилась: чаще всего пропал интернет. */
export function LakeError({ text, retry, back }: { text: string; retry: () => void; back?: string }) {
  const off = !navigator.onLine
  return (
    <Scene pet="offline" level={(m) => m('acts')!.top - 40}>
      <Top back={back} help={!off} />
      <h1 className="two" style={{ marginTop: 14 }}>{off ? 'Нет интернета' : 'Не загрузилось'}</h1>
      <p className="two lead" style={{ marginTop: 12 }}>{off ? 'Проверьте связь и попробуйте ещё раз.' : text.charAt(0).toUpperCase() + text.slice(1)}</p>
      <div className="lk-push" />
      <div className="lk-acts" data-m="acts"><Btn onClick={retry}>Попробовать ещё раз</Btn></div>
    </Scene>
  )
}
