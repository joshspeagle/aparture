import Head from 'next/head';
import { Source_Serif_4, Inter, JetBrains_Mono } from 'next/font/google';
import '../styles/globals.css';

const sourceSerif = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  style: ['normal', 'italic'],
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
});

export default function App({ Component, pageProps }) {
  return (
    <>
      <Head>
        <title>aparture</title>
        <meta name="description" content="Bringing the arXiv into focus" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </Head>
      {/* next/font registers HASHED family names, so the original names in
          tokens.css never match the loaded fonts. Expose the hashed names as
          --font-* on :root, where styles/tokens.css consumes them via
          var(--font-serif, …) fallback chains. Declaring on :root (rather
          than a className on <main>) matters twice over: (1) the
          --aparture-font-* tokens are themselves declared on :root, and
          custom-property var() substitution happens where the token is
          declared, so the --font-* values must be visible there; (2) Radix
          portals (dialogs, overlays) attach to document.body, OUTSIDE any
          wrapper element, and still inherit from :root. This <style> tag is
          server-rendered, so there is no font flash on first paint. */}
      <style>{`:root {
        --font-serif: ${sourceSerif.style.fontFamily};
        --font-sans: ${inter.style.fontFamily};
        --font-mono: ${jetbrainsMono.style.fontFamily};
      }`}</style>
      <main>
        <Component {...pageProps} />
      </main>
    </>
  );
}
