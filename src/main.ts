import './style.css';
import logoUrl from './assets/logo.png';
import { Renderer } from './gl/renderer';
import { App } from './ui/app';

async function boot() {
  const canvas = document.getElementById('gl') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  const img = new Image();
  img.src = logoUrl;
  try { await img.decode(); } catch { /* handled below */ }

  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch (err) {
    console.warn('[Opticore] WebGL2 unavailable, using CSS fallback.', err);
    document.documentElement.classList.add('no-gl');
    (document.getElementById('fallback-logo') as HTMLImageElement).src = logoUrl;
    return;
  }
  renderer.setLogo(img);
  const app = new App(renderer, ui, img.naturalWidth / img.naturalHeight || 1.42);
  (window as unknown as { opticore: App }).opticore = app;
  app.run();

  const fontsReady = (document as Document & { fonts?: FontFaceSet }).fonts?.ready ?? Promise.resolve();
  const pageLoaded = document.readyState === 'complete' ? Promise.resolve() : new Promise((r) => addEventListener('load', r, { once: true }));
  Promise.all([fontsReady, pageLoaded]).then(() => app.markLoaded());

  addEventListener('opticore:continue', (e) => console.info('[Opticore] continue →', (e as CustomEvent).detail));
}

boot();
