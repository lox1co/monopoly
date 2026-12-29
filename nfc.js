// Lectura de tarjetas con Web NFC (Chrome en Android, solo por HTTPS).
// Solo se usa el número de serie; nunca se escribe en la tarjeta.

export const supported = 'NDEFReader' in window;
let active = false;
export const isActive = () => active;

export async function permitted() {
  if (!supported) return false;
  try {
    return (await navigator.permissions.query({ name: 'nfc' })).state === 'granted';
  } catch {
    return false;
  }
}

export async function start(onCard, onError) {
  if (active || !supported) return;
  const reader = new NDEFReader();
  let last = '';
  let lastTime = 0;
  reader.onreading = ({ serialNumber }) => {
    // Una tarjeta mal apoyada puede leerse dos veces seguidas: evita cobrar doble.
    const now = Date.now();
    const repeated = serialNumber === last && now - lastTime < 1500;
    last = serialNumber;
    lastTime = now;
    if (!repeated) onCard(serialNumber);
  };
  reader.onreadingerror = onError;
  await reader.scan();
  active = true;
}
