export const Logo = () => (
  <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
    <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#f5b83d" />
      <path d="M9 9V23H23" stroke="#171c22" strokeWidth="2.4" fill="none" />
      <g fill="#171c22"><circle cx="9" cy="9" r="2.6" /><circle cx="9" cy="23" r="2.6" /><circle cx="23" cy="23" r="2.6" /></g>
    </svg>
    ProtoLab
  </span>
);
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
