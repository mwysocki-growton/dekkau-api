// api/orders.js — Vercel Serverless Function
// Pobiera dane z monday.com i zwraca czysty JSON do frontendu
// Token jest bezpieczny — tylko po stronie serwera, nigdy nie trafia do przeglądarki

const BOARD_ID = 9806895585;
const EKIPA_COL = 'color_mm29yzn4';

const GQL = `{
  boards(ids: [${BOARD_ID}]) {
    columns {
      id
      settings_str
    }
    items_page(limit: 500) {
      items {
        id
        name
        url
        column_values(ids: [
          "status9",
          "color_mkwnevts",
          "color_mm1qtcpa",
          "color_mkwj4418",
          "color_mkwjsxje",
          "color_mkwnp06x",
          "color_mm1qa6dc",
          "color_mkwnf17j",
          "date_mm1qt8ds",
          "date_mm1qejwn",
          "date_mm1qvjxa",
          "${EKIPA_COL}"
        ]) {
          id
          text
          value
        }
      }
    }
  }
}`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const token = process.env.MONDAY_TOKEN;
  if (!token) {
    return res.status(500).json({ error: 'Brak MONDAY_TOKEN w zmiennych środowiskowych' });
  }

  try {
    const mondayRes = await fetch('https://api.monday.com/v2', {
      method: 'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': token,
        'API-Version':   '2024-01',
      },
      body: JSON.stringify({ query: GQL }),
    });

    if (!mondayRes.ok) throw new Error(`monday.com HTTP ${mondayRes.status}`);

    const data = await mondayRes.json();
    if (data.errors) throw new Error('GraphQL: ' + data.errors.map(e => e.message).join(', '));

    const board = data?.data?.boards?.[0];
    if (!board) throw new Error('Brak boards w odpowiedzi monday.com');

    // ── Wyciągnij etykiety i kolory kolumny Ekipa dynamicznie ──────────
    // monday zwraca settings_str jako JSON string z kluczem "labels" i "labels_colors"
    let ekipaLabels = {}; // { index -> { label, color } }
    const ekipaCol = (board.columns || []).find(c => c.id === EKIPA_COL);
    if (ekipaCol?.settings_str) {
      try {
        const settings = JSON.parse(ekipaCol.settings_str);
        const labels = settings.labels || {};        // { "0": "Jacek", "1": "Adam", ... }
        const colors = settings.labels_colors || {}; // { "0": { color: "#fdab3d", ... }, ... }

        Object.entries(labels).forEach(([idx, label]) => {
          ekipaLabels[label] = {
            label,
            color: colors[idx]?.color || '#7a8099',
            border: colors[idx]?.border || colors[idx]?.color || '#7a8099',
          };
        });
      } catch(e) {
        console.warn('Błąd parsowania settings_str:', e.message);
      }
    }

    // ── Zamień items na czysty obiekt ──────────────────────────────────
    const items = board.items_page.items.map(item => {
      const cv = {};
      (item.column_values || []).forEach(c => {
        cv[c.id] = c.text || null;
        // Dla kolumny Ekipa zapisz też surową wartość (index) żeby móc mapować kolor
        if (c.id === EKIPA_COL && c.value) {
          try {
            const v = JSON.parse(c.value);
            cv[`${c.id}_index`] = v.index ?? null;
          } catch {}
        }
      });
      return { id: item.id, name: item.name, url: item.url, cv };
    });

    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=10');
    return res.status(200).json({
      items,
      ekipaLabels, // { "Jacek": { label, color, border }, "Adam": { ... }, ... }
      fetchedAt: new Date().toISOString(),
    });

  } catch (err) {
    console.error('[orders.js]', err);
    return res.status(500).json({ error: err.message });
  }
}
