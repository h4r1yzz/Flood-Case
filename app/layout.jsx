import './global.css';

export const metadata = {
  title: 'Banjir Shah Alam · Community flood map',
  description: 'Check and submit community flood observations in Shah Alam, Selangor.',
};

export const viewport = { themeColor: '#f5f7fa', viewportFit: 'cover' };

export default function Layout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;650;700&family=Manrope:wght@500;600;700;800&display=swap" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
