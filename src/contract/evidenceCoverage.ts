import type { EvidenceStrength, Market } from './types.js';

type Source = { grade?: unknown; market_scope?: unknown; publisher?: unknown; url?: unknown };
type Basis = { evidence_index: number[] };

export function summarizeScoreCoverage(evidence: Source[], basis: Record<string, Basis | undefined>) {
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
  return { dimensions: dimensions.size, publishers: publishers.size, hasLocalSource };
}

export function deriveCoverageStrength(evidence: Source[], basis: Record<string, Basis | undefined>, rule: Market['evidence_rule'] = 'scored_coverage_v2'): EvidenceStrength {
  const { dimensions, publishers, hasLocalSource } = summarizeScoreCoverage(evidence, basis);
  if (dimensions === 4 && publishers >= 3 && hasLocalSource) return '高';
  if (dimensions >= 2 && (rule === 'scored_coverage_v2' || publishers >= 2)) return '中';
  return dimensions ? '低' : '不足';
}
