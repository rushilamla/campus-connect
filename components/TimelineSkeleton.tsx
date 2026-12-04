export function TimelineSkeleton({ single = false }: { single?: boolean }) {
  return (
    <div role="status">
      <span className="sr-only">{single ? "Loading post…" : "Loading posts…"}</span>
      <div className="timeline-skeleton" aria-hidden="true">
        {(single ? [0] : [0, 1, 2]).map(row => (
          <div key={row} className="skeleton-row">
            <span className="skeleton-avatar" />
            <div className="skeleton-copy">
              <span className="skeleton-handle" />
              <span />
              <span />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
