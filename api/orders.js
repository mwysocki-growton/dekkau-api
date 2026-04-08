// api/orders.js — Vercel Serverless Function
// Pobiera dane z monday.com i zwraca czysty JSON do frontendu
// Token jest bezpieczny — tylko po stronie serwera, nigdy nie trafia do przeglądarki

const BOARD_ID = 9806895585;

const GQL = `{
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
          "color_mm1q37tr"
        ]) {
          id
          text
        }
      }
    }
  }
}`;

export default async function handler(req, res) {
  // CORS — pozwól frontendowi z GitHub Pages odpytywać to API
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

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

    if (!mondayRes.ok) {
      throw new Error(`monday.com HTTP ${mondayRes.status}`);
    }

    const data = await mondayRes.json();

    if (data.errors) {
      throw new Error('GraphQL: ' + data.errors.map(e => e.message).join(', '));
    }

    const rawItems = data?.data?.boards?.[0]?.items_page?.items;
    if (!rawItems) {
      throw new Error('Brak items w odpowiedzi monday.com');
    }

    // Zamień surowe column_values na wygodny obiekt { id: text }
    const items = rawItems.map(item => {
      const cv = {};
      (item.column_values || []).forEach(c => { cv[c.id] = c.text || null; });
      return { id: item.id, name: item.name, url: item.url, cv };
    });

    // Cache 20 sekund — żeby nie hammować monday API przy wielu userach
    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=10');
    return res.status(200).json({ items, fetchedAt: new Date().toISOString() });

  } catch (err) {
    console.error('[orders.js]', err);
    return res.status(500).json({ error: err.message });
  }
}
