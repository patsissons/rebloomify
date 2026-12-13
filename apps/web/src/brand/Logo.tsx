/**
 * The pour-ring mark, moving: the rings turn, a drop of coffee lands in
 * the middle and ripples outwards, and a white dot runs round the rings the way the machine's
 * stream of water circles the bed. Decorative, and still for anyone who
 * asks for reduced motion (see `index.css`).
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      aria-hidden="true"
      data-testid="logo"
      className={className}
    >
      <rect width="64" height="64" rx="14" fill="#1c1410" />
      <g fill="none" stroke="#e8a04c" strokeLinecap="round" strokeWidth="3">
        <circle
          className="logo-ring-outer"
          cx="32"
          cy="32"
          r="21"
          strokeDasharray="100 32"
          transform="rotate(-70 32 32)"
        />
        <circle
          className="logo-ring-inner"
          cx="32"
          cy="32"
          r="13"
          strokeDasharray="58 24"
          transform="rotate(60 32 32)"
        />
      </g>
      {/* A drop of coffee lands in the middle and ripples outwards. */}
      <g fill="none" stroke="#c98a52" strokeWidth="1.5">
        <circle className="logo-ripple" cx="32" cy="32" r="5" />
        <circle
          className="logo-ripple logo-ripple-late"
          cx="32"
          cy="32"
          r="5"
        />
      </g>
      <circle className="logo-coffee" cx="32" cy="32" r="5" fill="#b0703c" />
      <circle className="logo-drop" cx="32" cy="32" r="3" fill="#d6995f" />
      <g className="logo-stream-orbit">
        <circle className="logo-stream" cx="32" cy="32" r="1.8" fill="#fff" />
      </g>
    </svg>
  )
}
