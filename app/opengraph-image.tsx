import { ImageResponse } from 'next/og';

// Generates the 1200x630 social card at /opengraph-image (used by
// openGraph + Twitter metadata automatically). A static public/og.png
// would work too, but a generated image keeps the repo binary-free.
export const runtime = 'edge';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          background: '#1a1a2e',
          padding: '80px',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'absolute',
            right: 80,
            top: 90,
            width: 240,
            height: 240,
            borderRadius: 120,
            background: '#ffc442',
          }}
        />
        <div style={{ fontSize: 110, fontWeight: 800, color: '#ffffff', lineHeight: 1 }}>
          Prompt Party
        </div>
        <div style={{ fontSize: 44, color: '#c8cde6', marginTop: 28 }}>
          Gartic Phone, but the AI draws it.
        </div>
        <div style={{ fontSize: 34, color: '#969ebe', marginTop: 18 }}>
          Write a prompt • AI draws • Guess who wrote what
        </div>
      </div>
    ),
    { ...size },
  );
}
