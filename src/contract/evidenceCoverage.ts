import type { EvidenceStrength } from './types.js';

type Source = { grade?: unknown; market_scope?: unknown; publisher?: unknown; url?: unknown };
type Basis = { evidence_index: number[] };

export function deriveCoverageStrength(evidence: Source[], basis: Record<string, Basis | undefined>): EvidenceStrength {
  const dimensions = new Set<string>();
  const publishers = new Set<string>();
  let hasLocalSource = false;
  for (const key of ['demand_signal', 'product_fit', 'competition_entry', 'feasibility']) {
    for (const index of basis[key]?.evidence_index ?? []) {
      if (!Number.isInteger(index) || index < 0) continue;
      const source = evidence[index];
      if (!source || !['A', 'B'].includes(String(source.grade)) || source.market_scope === 'foreign') continue;
      let publisher = typeof source.publisher === 'string' ? source.publisher : '';
      if (!publisher && typeof source.url === 'string') {
        try { publisher = new URL(source.url).hostname.replace(/^www\./, ''); } catch { continue; }
      }
      if (!publisher) continue;
      dimensions.add(key);
      publishers.add(publisher);
      hasLocalSource ||= source.market_scope === 'local';
    }
  }
  if (dimensions.size === 4 && publishers.size >= 3 && hasLocalSource) return '高';
  if (dimensions.size >= 2 && publishers.size >= 2) return '中';
  return dimensions.size ? '低' : '不足';
}
