/** A count as pencil strokes, the way a shift is ticked off on paper. */
export const Tally = ({ n, label }: { n: number; label: string }) => <span className="tally" role="img" aria-label={label}>{Array.from({ length: n }, (_, i) => <i key={i} />)}</span>;
