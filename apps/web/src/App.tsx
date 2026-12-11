import { AccountMenu } from './account/AccountMenu'
import { ThemeToggle } from './theme/ThemeToggle'
import { CataloguePage } from './catalog/CataloguePage'

export function App() {
  const signInFailed =
    new URLSearchParams(window.location.search).get('signin') === 'failed'

  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-8 p-6">
      <header className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">rebloomify</h1>
          <p className="text-muted-foreground">
            Find recipes for xBloom coffee machines. Recipes open at their
            original source.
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
        rebloomify is an independent project and is not affiliated with xBloom.
        Recipes belong to their authors and are linked, not copied.
      </footer>
    </div>
  )
}
