import { AccountMenu } from './account/AccountMenu'
import { ThemeToggle } from './theme/ThemeToggle'
import { CataloguePage } from './catalog/CataloguePage'

/**
 * The site title: the pour-ring mark and "ReBloomify" with the "Bloom" in a
 * warm crema gradient. Read by assistive tech as the single word.
 */
function Wordmark() {
  return (
    <h1
      aria-label="ReBloomify"
      className="flex items-center gap-2.5 text-3xl tracking-tight sm:text-4xl"
    >
      <img src="/favicon.svg" alt="" className="size-9 rounded-lg sm:size-10" />
      <span aria-hidden="true">
        <span className="text-muted-foreground font-light">Re</span>
        <span className="bg-gradient-to-br from-amber-600 to-orange-700 bg-clip-text font-extrabold text-transparent dark:from-amber-300 dark:to-orange-400">
          Bloom
        </span>
        <span className="font-semibold">ify</span>
      </span>
    </h1>
  )
}

export function App() {
  const signInFailed =
    new URLSearchParams(window.location.search).get('signin') === 'failed'

  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-8 p-6">
      <header className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Wordmark />
          <p className="text-muted-foreground">
            Find recipes for xBloom coffee machines.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <AccountMenu />
        </div>
      </header>
      {signInFailed && (
        <p role="alert" className="text-destructive text-sm">
          Sign-in did not complete. Please try again.
        </p>
      )}
      <main>
        <CataloguePage />
      </main>
      <footer className="text-muted-foreground mt-auto text-xs">
        ReBloomify is an independent project and is not affiliated with xBloom.
        Recipes belong to their authors and are linked, not copied.
      </footer>
    </div>
  )
}
