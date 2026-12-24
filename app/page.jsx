import Script from 'next/script';

export const metadata = {
  title: 'Banjir Malaysia · Hotspots',
  description: 'See flood hotspots and community reports, including Shah Alam and Puchong.',
};

export default function Hotspots() {
  return (
    <>
      <header className="topbar hotspot-topbar">
        <a className="brand" href="/" aria-label="Banjir Malaysia">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M2 8c3-3 5 3 8 0s5 3 8 0 3 0 4 1M2 15c3-3 5 3 8 0s5 3 8 0 3 0 4 1" /></svg>
          </span>
          <span>Banjir<span className="brand-muted"> Malaysia</span></span>
        </a>
        <div className="header-actions">
          <nav className="site-nav" aria-label="Pages">
            <a href="/" aria-current="page" data-nav="hotspots">Hotspots</a>
            <a href="/map" data-nav="map">Live map</a>
          </nav>
          <button className="language" id="language-toggle" type="button">BM</button>
          <a className="button primary" id="report-button" href="/map?report=1">+ Report flood</a>
        </div>
      </header>
      <div className="alert-strip" id="alert-strip">
        <div className="alert-items" id="alert-items"></div>
        <a className="alert-map" href="/map">Open live map →</a>
      </div>
      <main className="hotspot-home" id="hotspot-home" aria-live="polite">
        <p className="hotspot-loading">Loading hotspots…</p>
      </main>
      <footer className="hotspot-footer">
        <p><span id="footer-official">Official sources:</span> <a href="https://www.met.gov.my/" target="_blank" rel="noopener noreferrer">MET Malaysia</a> · <a href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener noreferrer">Public InfoBanjir</a></p>
      </footer>
      <Script src="/hotspots.js" type="module" strategy="afterInteractive" />
    </>
  );
}
