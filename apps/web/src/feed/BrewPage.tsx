import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { Avatar, BrewPost, formatDate } from '@/brews/BrewList'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { deleteComment, fetchBrew, postComment } from '@/lib/api'
import { useLoad } from '@/lib/useLoad'
import { signInUrl, useSession } from '@/session/SessionContext'

/** One brew on its own page, with the conversation about it. */
export function BrewPage() {
  const { brewId = '' } = useParams()
  const { user } = useSession()
  const navigate = useNavigate()
  const [version, setVersion] = useState(0)
  const loaded = useLoad(
    `brew:${brewId}`,
    (signal) => fetchBrew(brewId, signal),
    version,
  )
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const reload = () => setVersion((current) => current + 1)

  if (loaded.status === 'loading') return <p>Loading…</p>
  if (loaded.status === 'error') {
    return <p role="alert">That brew could not be found.</p>
  }
  const { brew, comments } = loaded.data

  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground text-sm">
        <Link to="/feed" className="underline-offset-4 hover:underline">
          Feed
        </Link>
      </p>
      {/* Keyed so the counts follow a reload. */}
      <BrewPost
        key={`${brew.id}:${version}`}
        brew={brew}
        onChanged={reload}
        onRemoved={() => navigate('/feed')}
      />
      <section aria-label="Comments" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {comments.length === 1 ? '1 comment' : `${comments.length} comments`}
        </h2>
        <ul className="flex flex-col gap-2">
          {comments.map((comment) => (
            <li
              key={comment.id}
              data-testid="comment"
              className="flex items-start gap-3 rounded-lg border p-3 text-sm"
            >
              <Avatar name={comment.userName} picture={comment.userPicture} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-x-2">
                  <Link
                    to={`/users/${comment.userId}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {comment.userName}
                  </Link>
                  <span className="text-muted-foreground">
                    {formatDate(comment.createdAt)}
                  </span>
                </p>
                <p className="whitespace-pre-line">{comment.body}</p>
              </div>
              {/* Your own comments, and any comment on your own brew. */}
              {user &&
                (user.id === comment.userId || user.id === brew.userId) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove this comment"
                    title="Remove this comment"
                    onClick={async () => {
                      await deleteComment(comment.id).catch(() => {})
                      reload()
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                )}
            </li>
          ))}
        </ul>
        {user ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!text.trim()) return
              setBusy(true)
              setFailed(false)
              try {
                await postComment(brew.id, text)
                setText('')
                reload()
              } catch {
                setFailed(true)
              }
              setBusy(false)
            }}
          >
            <Textarea
              aria-label="Add a comment"
              placeholder="Add a comment"
              value={text}
              maxLength={1000}
              onChange={(event) => setText(event.target.value)}
            />
            {failed && (
              <p role="alert" className="text-destructive text-sm">
                Your comment could not be posted. Please try again.
              </p>
            )}
            <Button
              type="submit"
              className="self-start"
              disabled={busy || !text.trim()}
            >
              {busy ? 'Posting…' : 'Comment'}
            </Button>
          </form>
        ) : (
          <p className="text-sm">
            <a href={signInUrl()} className="underline">
              Sign in
            </a>{' '}
            to comment.
          </p>
        )}
      </section>
    </div>
  )
}
