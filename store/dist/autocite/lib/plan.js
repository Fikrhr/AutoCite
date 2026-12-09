// Model freemium. PAYWALL = true: akun Free dibatasi (10 pencarian/hari, format APA saja);
// akun Premium (setelah membayar lewat Midtrans) tanpa batas dan semua format selama masa aktifnya.
// PAYWALL = false: semua fitur gratis tanpa batas (untuk uji tanpa backend).
export const PAYWALL = true;

// Status Premium berasal dari backend (lihat background.js: SUB_STATUS) dan disimpan di storage.
export async function getSubscription() {
  const { subscription } = await chrome.storage.local.get("subscription");
  return subscription || null;
}

export async function isPremium() {
  if (!PAYWALL) return true;
  const s = await getSubscription();
  return !!s && s.premiumUntil > Date.now();
}
