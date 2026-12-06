/** The mark: three joined circles of the state map with a person's dot on one of them. */
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#5b4bd6" />
      <path d="M10 21 16 10l7 9" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="10" cy="21" r="3.6" fill="#fff" fillOpacity="0.85" />
      <circle cx="23" cy="19" r="3" fill="#fff" fillOpacity="0.85" />
      <circle cx="16" cy="10" r="4.6" fill="#fff" />
      <circle cx="16" cy="10" r="2" fill="#5b4bd6" />
    </svg>
  );
}
