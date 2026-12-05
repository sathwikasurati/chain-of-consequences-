/** Original mark: one upstream node linked to two downstream nodes, the links forming a chain. */
export function LogoMark({ size = 30, animated = true }: { size?: number; animated?: boolean }) {
  return (
    <svg className={animated ? "brand-mark" : undefined} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path className="link" d="M16 9.5 L8.5 22.5 M16 9.5 L23.5 22.5" stroke="#a38a59" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path className="link" d="M11.5 24.5 H20.5" stroke="#646b67" strokeWidth="1.4" strokeDasharray="1.5 2.5" fill="none" strokeLinecap="round" />
      <circle className="node" cx="16" cy="8" r="4.6" fill="#ffffff" stroke="#242824" strokeWidth="1.6" />
      <circle className="node" cx="8" cy="24" r="4" fill="#e8efe8" stroke="#242824" strokeWidth="1.5" />
      <circle className="node" cx="24" cy="24" r="4" fill="#eaf0f5" stroke="#242824" strokeWidth="1.5" />
      <circle cx="16" cy="8" r="1.5" fill="#a38a59" />
    </svg>
  );
}
