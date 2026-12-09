// Melengkapi abstrak yang belum ada (Crossref dan OpenAlex sering kosong) lewat DOI atau judul.
// Urutan: Semantic Scholar (abstrak + ringkasan TLDR), lalu OpenAlex. Gagal = kosong, bukan error.
import { rebuildAbstract } from "./openalex.js";

export async function enrichAbstract({ doi, title, s2Key, oaKey }) {
  if (doi) {
    try {
      const r = await fetch(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=abstract,tldr,citationCount`,
        { headers: s2Key ? { "x-api-key": s2Key } : {}, signal: AbortSignal.timeout(7000) });
      if (r.ok) {
        const j = await r.json();
        if (j.abstract || j.tldr?.text) return { abstract: j.abstract || "", tldr: j.tldr?.text || "", citationCount: j.citationCount ?? null, absSource: "Semantic Scholar" };
      }
    } catch (_) {}
  }
  try {
    const key = oaKey ? `&api_key=${encodeURIComponent(oaKey)}` : "";
    const q = doi ? `filter=doi:${encodeURIComponent("https://doi.org/" + doi)}` : `search=${encodeURIComponent(title || "")}`;
    const r = await fetch(`https://api.openalex.org/works?${q}&per-page=1&select=abstract_inverted_index,cited_by_count${key}`, { signal: AbortSignal.timeout(7000) });
    if (r.ok) {
      const w = (await r.json()).results?.[0];
      const abstract = rebuildAbstract(w?.abstract_inverted_index);
      if (abstract) return { abstract, tldr: "", citationCount: w.cited_by_count ?? null, absSource: "OpenAlex" };
    }
  } catch (_) {}
  return { abstract: "", tldr: "", citationCount: null, absSource: "" };
}
