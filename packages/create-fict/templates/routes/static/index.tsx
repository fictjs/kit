import { useRouteData } from '@fictjs/kit/router'

export async function load() {
  return {
    title: 'Fict Kit',
    description: 'Static HTML + hydration + file-based routing',
  }
}

export default function HomePage() {
  const data = useRouteData<Awaited<ReturnType<typeof load>>>()

  return (
    <main style={{ padding: '2rem', fontFamily: 'ui-sans-serif, system-ui' }}>
      <h1>{data()?.title}</h1>
      <p>{data()?.description}</p>
      <p>
        <a href="/about/">About</a>
      </p>
    </main>
  )
}
