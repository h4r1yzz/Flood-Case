'use client';

import { useState } from 'react';
import Script from 'next/script';

export default function MapScripts() {
  const [mapLibrarySettled, setMapLibrarySettled] = useState(false);
  return (
    <>
      <Script
        src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.js"
        onReady={() => setMapLibrarySettled(true)}
        onError={() => setMapLibrarySettled(true)}
      />
      {mapLibrarySettled && <Script src="/app.js" type="module" />}
    </>
  );
}
