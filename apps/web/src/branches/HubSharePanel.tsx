import { useEffect, useId, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import type { HubCriteria, HubOption, HubShare } from '@rebloomify/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  checkHubConnect,
  disconnectHub,
  fetchHubConnection,
  fetchHubCriteria,
  shareIterationOnHub,
  startHubConnect,
} from '@/lib/api'
import { useLoad } from '@/lib/useLoad'

const selectClass =
  'border-input bg-background h-9 w-full rounded-md border px-2 text-sm'

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: HubOption[]
  onChange: (value: string) => void
}) {
  // The label sits beside the select rather than around it, so its text is
  // only the field name and not the option names as well.
  const id = useId()
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        className={selectClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.name}
          </option>
        ))}
      </select>
    </div>
  )
}

/**
 * Connect an xBloom hub account by scanning a QR code in the xBloom app.
 * No password is involved: the app approves the login.
 */
export function HubConnect({ onConnected }: { onConnected: () => void }) {
  const [code, setCode] = useState<string | null>(null)
  const [state, setState] = useState<
    'idle' | 'waiting' | 'scanned' | 'expired' | 'failed'
  >('idle')

  async function start() {
    setState('waiting')
    try {
      setCode(await startHubConnect())
    } catch {
      setState('failed')
    }
  }

  // Poll while a code is on screen, as the hub's own page does.
  useEffect(() => {
    if (!code) return
    const timer = setInterval(() => {
      checkHubConnect(code)
        .then((result) => {
          if (result.status === 'approved') {
            setCode(null)
            onConnected()
          } else if (result.status === 'expired') {
            setCode(null)
            setState('expired')
          } else {
            setState(result.status)
          }
        })
        .catch(() => {
          setCode(null)
          setState('failed')
        })
    }, 3000)
    return () => clearInterval(timer)
  }, [code, onConnected])

  if (code) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <div className="rounded-lg bg-white p-3">
          <QRCodeSVG
            value={code}
            size={150}
            level="H"
            title="xBloom app login code"
          />
        </div>
        <div className="flex max-w-xs flex-col gap-1">
          <p className="font-medium">Scan this in the xBloom app</p>
          <p className="text-muted-foreground">
            Approve the login in the app. The code lasts about three minutes.
          </p>
          <p role="status">
            {state === 'scanned'
              ? 'Scanned. Approve it in the app…'
              : 'Waiting for the scan…'}
          </p>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" onClick={start}>
        Connect your xBloom account
      </Button>
      {state === 'expired' && (
        <span role="alert">That code expired. Try again.</span>
      )}
      {state === 'failed' && (
        <span role="alert">The xBloom hub did not respond. Try again.</span>
      )}
    </div>
  )
}

function ShareForm({
  iterationId,
  defaultName,
  defaultDescription,
  criteria,
  onNeedsReconnect,
}: {
  iterationId: string
  defaultName: string
  defaultDescription: string
  criteria: HubCriteria
  onNeedsReconnect: () => void
}) {
  const [name, setName] = useState(defaultName)
  const [coffeeType, setCoffeeType] = useState('')
  const [origin, setOrigin] = useState('')
  const [varietal, setVarietal] = useState('')
  const [process, setProcess] = useState('')
  const [roast, setRoast] = useState('')
  const [flavors, setFlavors] = useState<string[]>([])
  const [flavorFilter, setFlavorFilter] = useState('')
  const [description, setDescription] = useState(defaultDescription)
  const [state, setState] = useState<
    'editing' | 'sending' | 'shared' | 'failed'
  >('editing')

  const complete =
    name.trim() &&
    coffeeType &&
    origin &&
    varietal &&
    process &&
    roast &&
    flavors.length > 0
  const shownFlavors = criteria.flavors.filter(
    (flavor) =>
      flavors.includes(flavor.value) ||
      flavor.name.toLowerCase().includes(flavorFilter.trim().toLowerCase()),
  )

  if (state === 'shared') {
    return (
      <p role="status" className="font-medium">
        Sent to the xBloom Recipe Hub. It may be reviewed before it appears;
        once listed, this iteration links to it automatically.
      </p>
    )
  }

  async function submit() {
    setState('sending')
    const details: HubShare = {
      recipeName: name,
      coffeeTypeId: coffeeType,
      originIds: [origin],
      varietalIds: [varietal],
      processIds: [process],
      flavorIds: flavors,
      roast: Number(roast),
      description,
    }
    const result = await shareIterationOnHub(iterationId, details)
    if (result.ok) setState('shared')
    else if (result.reason === 'not-connected') onNeedsReconnect()
    else setState('failed')
  }

  return (
    <form
      aria-label="Share on the xBloom hub"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Recipe name on the hub</span>
        <Input
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice
          label="Coffee type"
          value={coffeeType}
          options={criteria.coffeeTypes}
          onChange={setCoffeeType}
        />
        <Choice
          label="Origin"
          value={origin}
          options={criteria.origins}
          onChange={setOrigin}
        />
        <Choice
          label="Variety"
          value={varietal}
          options={criteria.varietals}
          onChange={setVarietal}
        />
        <Choice
          label="Processing method"
          value={process}
          options={criteria.processes}
          onChange={setProcess}
        />
        <Choice
          label="Roast level"
          value={roast}
          options={criteria.roasts}
          onChange={setRoast}
        />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-muted-foreground text-sm">
          Flavours (choose at least one)
        </legend>
        <Input
          type="search"
          aria-label="Filter flavours"
          placeholder="Filter flavours"
          value={flavorFilter}
          onChange={(event) => setFlavorFilter(event.target.value)}
        />
        <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
          {shownFlavors.map((flavor) => {
            const chosen = flavors.includes(flavor.value)
            return (
              <button
                key={flavor.value}
                type="button"
                aria-pressed={chosen}
                className={
                  'rounded-md border px-2 py-0.5 text-sm ' +
                  (chosen
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'hover:bg-accent')
                }
                onClick={() =>
                  setFlavors((current) =>
                    chosen
                      ? current.filter((value) => value !== flavor.value)
                      : [...current, flavor.value],
                  )
                }
              >
                {flavor.name}
              </button>
            )
          })}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">Description (optional)</span>
        <Textarea
          value={description}
          maxLength={1000}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      {state === 'failed' && (
        <p role="alert" className="text-destructive">
          The xBloom hub did not accept it. You can try again, or share it by
          hand on the hub’s own page.
        </p>
      )}
      <Button
        type="submit"
        className="self-start"
        disabled={!complete || state === 'sending'}
      >
        {state === 'sending' ? 'Sharing…' : 'Share on the xBloom hub'}
      </Button>
    </form>
  )
}

/**
 * Step 3 of publishing, done for the user: connect their xBloom hub
 * account once (QR code in the xBloom app), fill in the bean details, and
 * ReBloomify submits the hub's share form with the linked recipe.
 *
 * Renders nothing when hub sharing is not available on this server.
 */
export function HubSharePanel({
  iterationId,
  defaultName,
  defaultDescription,
}: {
  iterationId: string
  defaultName: string
  defaultDescription: string
}) {
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((current) => current + 1)
  const connection = useLoad('hub-connection', fetchHubConnection, version)
  const criteria = useLoad('hub-criteria', fetchHubCriteria)

  if (connection.status !== 'ready' || connection.data === null) return null

  return (
    <div
      aria-label="Share with your xBloom account"
      role="group"
      className="flex flex-col gap-3 rounded-lg border p-3"
    >
      {connection.data.connected ? (
        <>
          <p className="flex flex-wrap items-center gap-3">
            <span>
              Connected to xBloom
              {connection.data.userName
                ? ` as ${connection.data.userName}`
                : ''}
              .
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={async () => {
                await disconnectHub().catch(() => {})
                reload()
              }}
            >
              Disconnect
            </Button>
          </p>
          {criteria.status === 'ready' && (
            <ShareForm
              iterationId={iterationId}
              defaultName={defaultName}
              defaultDescription={defaultDescription}
              criteria={criteria.data}
              onNeedsReconnect={reload}
            />
          )}
          {criteria.status === 'error' && (
            <p role="alert">
              The hub’s form could not be loaded. Try again later.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            Or let ReBloomify submit it for you. Connect your xBloom account by
            scanning a code in the xBloom app; no password is needed.
          </p>
          <HubConnect onConnected={reload} />
        </>
      )}
    </div>
  )
}
