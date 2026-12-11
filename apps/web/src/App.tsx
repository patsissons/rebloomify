import { useState } from 'react'
import { Button } from '@/components/ui/button'

type Health = 'unknown' | 'ok' | 'error'

export function App() {
  const [health, setHealth] = useState<Health>('unknown')

  async function checkHealth() {
    try {
      const response = await fetch('/api/health')
      setHealth(response.ok ? 'ok' : 'error')
    } catch {
      setHealth('error')
    }
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-4xl font-semibold tracking-tight">rebloomify</h1>
      <p className="text-muted-foreground">
        Recipes, iterations and brews for xBloom coffee machines.
      </p>
      <div className="flex items-center gap-3">
        <Button onClick={checkHealth}>Check API</Button>
        <span role="status">API status: {health}</span>
      </div>
    </main>
  )
}
