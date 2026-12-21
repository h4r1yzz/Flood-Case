import MapScripts from '../map-scripts';

export const metadata = {
  title: 'Live map · Banjir Malaysia',
  description: 'Check and submit community flood observations across Malaysia.',
};

export default function LiveMap() {
  return (
    <>
      <header className="topbar">
        <a className="brand" href="/" aria-label="Banjir Malaysia" id="home-link">
          <span className="brand-mark" data-icon="waves"></span><span>Banjir<span className="brand-muted"> Malaysia</span></span>
        </a>
        <div className="header-actions">
          <nav className="site-nav" aria-label="Pages">
            <a href="/" data-nav="hotspots">Hotspots</a>
            <a href="/map" aria-current="page" data-nav="map">Live map</a>
          </nav>
          <button className="language" id="language-toggle" type="button"></button>
          <button className="button primary" id="report-button" type="button"></button>
        </div>
      </header>
      <main className="page">
        <section className="map-layout" aria-label="Flood observations">
          <aside className="reports-panel" id="reports-panel">
            <div className="panel-top">
              <label className="search" htmlFor="search"><span data-icon="search"></span><input id="search" type="search" autoComplete="off" /></label>
              <div id="suggestions" className="suggestions" hidden></div>
              <div id="tabs" className="tabs" aria-label="Report views"></div>
              <div className="panel-heading"><h2 id="list-title"></h2><span id="count" className="count"></span></div>
            </div>
            <div className="reports" id="reports"></div>
            <div className="source-card" id="official"></div>
          </aside>
          <div className="map-panel" id="map-panel">
            <div className="map-canvas" id="map" aria-label="Map of Malaysia"></div>
            <div className="map-fallback" id="map-fallback" hidden></div>
            <div className="map-place" id="map-place"></div>
            <div className="map-controls" id="map-controls"></div>
            <div className="map-legend" id="map-legend"></div>
            <div className="map-detail" id="map-detail" hidden></div>
          </div>
        </section>
        <button className="button secondary mobile-view" id="mobile-view" type="button"></button>
        <footer className="foot" id="footer"></footer>
      </main>
      <dialog id="dialog" className="modal"><div id="modal-body"></div></dialog>
      <div className="toast" id="toast" role="status" hidden></div>
      <MapScripts />
    </>
  );
}
