import Head from 'next/head';
import { Inter } from 'next/font/google';
import '../styles/globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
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
      {/* next/font registers a hashed family name, so 'Inter' in tokens.css would
          never match it. The name goes on :root, because the token that uses it is
          declared there. */}
      <style>{`:root { --font-sans: ${inter.style.fontFamily}; }`}</style>
      <main>
        <Component {...pageProps} />
      </main>
    </>
  );
}
