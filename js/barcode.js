// Leitura do código de barras pela câmera, com o BarcodeDetector do Chrome (Android precisa do Google Play Services).

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export async function scannerSupported() {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) return false;
  const supported = await BarcodeDetector.getSupportedFormats().catch(() => []);
  return FORMATS.some((f) => supported.includes(f));
}

/** Abre a câmera no <video> e resolve com o primeiro código lido. `stop()` cancela. */
export function startScanner(video) {
  let stream;
  let stopped = false;
  const stop = () => {
    stopped = true;
    stream?.getTracks().forEach((t) => t.stop());
  };
  const result = (async () => {
    const supported = await BarcodeDetector.getSupportedFormats();
    const detector = new BarcodeDetector({ formats: FORMATS.filter((f) => supported.includes(f)) });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream;
    await video.play();
    while (!stopped) {
      const codes = await detector.detect(video).catch(() => []);
      if (codes.length) {
        stop();
        return codes[0].rawValue;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  })();
  return { result, stop };
}
