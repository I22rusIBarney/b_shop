import { get, type NewsItem } from '../lib/api'
import { date } from '../lib/format'
import { safeHTML, useNewsLink } from '../pages/News'
import { PageLoader, useLoad } from '../ui/kit'
import { LakeError } from './error'
import { Btn, Scene, Top } from './scene'

export default function LakeNews() {
  const go = useNewsLink()
  const news = useLoad(() => get<NewsItem[]>('/api/news'))
  if (news.loading && !news.data) return <PageLoader />
  if (news.error && !news.data) return <LakeError text={news.error} retry={news.reload} back="/profile" />
  const items = news.data || []
  if (!items.length)
    return (
      <Scene pet="news" level={(m) => m('acts')!.top - 60}>
        <Top back="/profile" help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>Пока тихо</h1>
        <p className="two lead" style={{ marginTop: 12 }}>Как только будет что рассказать, новость появится здесь.</p>
        <div className="lk-push" />
        <div className="lk-acts" data-m="acts"><Btn to="/">На главную</Btn></div>
      </Scene>
    )
  return (
    <Scene pet="news" level={(m) => m('list')!.top - 34}>
      <Top back="/profile" help={false} />
      <h1 className="two" style={{ fontSize: 44 }}>Новости</h1>
      <div data-m="list" className="lk-news" style={{ marginTop: 84 }}>
        {items.map((n) => (
          <article key={n.id}>
            {n.image && <img src={n.image} alt="" loading="lazy" />}
            <div className="in">
              <div className="when">
                {date(n.date)}
                {n.unread && <span className="lk-dot">новое</span>}
              </div>
              {n.title && <h2>{n.title}</h2>}
              <div className="body" dangerouslySetInnerHTML={{ __html: safeHTML(n.body) }} />
              {n.buttons?.map((b, i) => (
                <Btn key={i} dark onClick={() => go(b.url)}>
                  {b.text}
                </Btn>
              ))}
            </div>
          </article>
        ))}
      </div>
      <div className="lk-push" />
    </Scene>
  )
}
