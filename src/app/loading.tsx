/** Shown while a page's data loads: the page's shape in quiet blocks, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <main aria-busy="true" aria-label="Loading">
      <div className="skeleton skeleton-head" />
      <div className="skeleton skeleton-band" />
      <div className="skeleton skeleton-row" />
      <div className="skeleton skeleton-row" />
      <div className="skeleton skeleton-row" />
    </main>
  );
}
