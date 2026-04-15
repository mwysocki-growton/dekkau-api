// api/orders.js — Vercel Serverless Function

const BOARD_ID  = 9806895585;
const EKIPA_COL = 'color_mm29yzn4';

// Zapytanie 1 — tylko definicje kolumn (lekkie)
const GQL_COLUMNS = `{
  boards(ids: [${BOARD_ID}]) {
    columns {
      id
      settings_str
    }
  }
}`;

// Zapytanie 2 — tylko items z wartościami kolumn
const GQL_ITEMS = `{
  boards(ids: [${BOARD_ID}]) {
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

async function queryMonday(token, query) {
  const res = await fetch('https://api.monday.com/v2', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': token,
      'API-Version':   '2024-01',
    },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`monday.com HTTP ${res.status}`);
  const data = await res.json();
  if (data.errors) throw new Error('GraphQL: ' + data.errors.map(e => e.message).join(', '));
  return data;
}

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
    // Oba zapytania równolegle — szybciej i oba mieszczą się w complexity
    const [colData, itemData] = await Promise.all([
      queryMonday(token, GQL_COLUMNS),
      queryMonday(token, GQL_ITEMS),
    ]);

    // ── Parsuj etykiety i kolory kolumny Ekipa ─────────────────────────
    let ekipaLabels = {};
    const columns   = colData?.data?.boards?.[0]?.columns || [];
    const ekipaCol  = columns.find(c => c.id === EKIPA_COL);

    if (ekipaCol?.settings_str) {
      try {
        const settings = JSON.parse(ekipaCol.settings_str);
        const labels   = settings.labels        || {};
        const colors   = settings.labels_colors || {};

        Object.entries(labels).forEach(([idx, label]) => {
          if (!label) return;
          ekipaLabels[label] = {
            label,
            color:  colors[idx]?.color  || '#7a8099',
            border: colors[idx]?.border || colors[idx]?.color || '#7a8099',
          };
        });
      } catch(e) {
        console.warn('Błąd parsowania settings_str:', e.message);
      }
    }

    // ── Parsuj items ───────────────────────────────────────────────────
    const rawItems = itemData?.data?.boards?.[0]?.items_page?.items;
    if (!rawItems) throw new Error('Brak items w odpowiedzi monday.com');

    const items = rawItems.map(item => {
      const cv = {};
      (item.column_values || []).forEach(c => {
        cv[c.id] = c.text || null;
      });
      return { id: item.id, name: item.name, url: item.url, cv };
    });

    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=10');
    return res.status(200).json({
      items,
      ekipaLabels,
      fetchedAt: new Date().toISOString(),
    });

  } catch (err) {
    console.error('[orders.js]', err);
    return res.status(500).json({ error: err.message });
  }
}
