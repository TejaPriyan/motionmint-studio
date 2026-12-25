/** The MotionMint mark: a mint tile whose "M" is a waveform peak pair, with a playhead ticking through it. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#6de8c2" />
      <path d="M7 23V10.5l4.5 6.2 4.5-8 4.5 8L25 10.5V23" fill="none" stroke="#07241b" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="15" y="5" width="2" height="22" rx="1" fill="#ff5b70" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <Mark />
      <span className="wordmark__text">
        MotionMint <span className="wordmark__sub">Studio</span>
      </span>
    </span>
  );
}
