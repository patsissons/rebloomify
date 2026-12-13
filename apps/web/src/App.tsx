import { Plus } from 'lucide-react'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Button } from '@/components/ui/button'
import { AccountMenu } from './account/AccountMenu'
import { Logo } from './brand/Logo'
import { RecipePage } from './recipes/RecipePage'
import { ComparePage } from './recipes/ComparePage'
import { MePage } from './recipes/MePage'
import {
  EditRecipePage,
  NewRecipePage,
  RemixEntryPage,
  RemixLinkPage,
  RemixPage,
} from './recipes/RemixPage'
import { BrewablePage } from './brewables/BrewablePage'
import { BrewPage } from './feed/BrewPage'
import { FeedPage } from './feed/FeedPage'
import { EntryViewPage } from '@/catalog/EntryViewPage'
import { ProfilePage } from './profiles/ProfilePage'
import { CataloguePage } from './catalog/CataloguePage'
import { SessionProvider } from './session/SessionContext'
import { SettingsPage } from './settings/SettingsPage'

/**
 * The site title: the pour-ring mark and "ReBloomify" with the "Bloom" in a
 * warm crema gradient. Read by assistive tech as the single word.
 */
function Wordmark() {
  return (
    <h1 className="text-xl tracking-tight sm:text-4xl">
      <Link
        to="/"
        aria-label="ReBloomify"
        className="flex items-center gap-1.5 sm:gap-2.5"
      >
        <Logo className="size-8 rounded-lg sm:size-10" />
        <span aria-hidden="true">
          <span className="text-muted-foreground font-light">Re</span>
          <span className="bg-gradient-to-br from-amber-600 to-orange-700 bg-clip-text font-extrabold text-transparent dark:from-amber-300 dark:to-orange-400">
            Bloom
          </span>
          <span className="font-semibold">ify</span>
        </span>
      </Link>
    </h1>
  )
}

function Shell() {
  const query = new URLSearchParams(window.location.search)
  const signInFailed = query.get('signin') === 'failed'

  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-6 p-4 sm:gap-8 sm:p-6">
      <header className="flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex shrink-0 flex-col gap-1">
          <Wordmark />
          <p className="text-muted-foreground hidden sm:block">
            Find recipes for xBloom coffee machines.
          </p>
        </div>
        {/* One row on every phone: the name in the menu shortens first. */}
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="shrink-0 gap-1 px-2 sm:gap-1.5 sm:px-3"
          >
            <Link to="/new" aria-label="New recipe">
              <Plus aria-hidden="true" /> New
            </Link>
          </Button>
          <AccountMenu />
        </div>
      </header>
      {signInFailed && (
        <p role="alert" className="text-destructive text-sm">
          Sign-in did not complete. Please try again.
        </p>
      )}
      <main>
        <Routes>
          <Route path="/" element={<CataloguePage />} />
          <Route path="/new" element={<NewRecipePage />} />
          <Route path="/remix/entry/:entryId" element={<RemixEntryPage />} />
          <Route path="/recipes/entry/:entryId" element={<EntryViewPage />} />
          <Route path="/remix/link" element={<RemixLinkPage />} />
          <Route path="/reblooms/:brewableId" element={<BrewablePage />} />
          <Route path="/users/:userId" element={<ProfilePage />} />
          <Route path="/u/:userId" element={<ProfilePage />} />
          <Route path="/feed" element={<FeedPage />} />
          <Route path="/brews/:brewId" element={<BrewPage />} />
          <Route path="/remix/:iterationId" element={<RemixPage />} />
          <Route path="/edit/:iterationId" element={<EditRecipePage />} />
          <Route path="/recipes/:iterationId" element={<RecipePage />} />
          <Route path="/r/:iterationId" element={<RecipePage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/me" element={<MePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
      <footer className="text-muted-foreground mt-auto text-xs">
        <p>
          ReBloomify is short for Repeatable Blooms, Simplified: brew a recipe
          again, change one thing, and see what it did.
        </p>
        <p>
          It is an independent project and is not affiliated with xBloom.
          Recipes belong to their authors and are linked, not copied.
        </p>
      </footer>
    </div>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Shell />
      </SessionProvider>
    </BrowserRouter>
  )
}
