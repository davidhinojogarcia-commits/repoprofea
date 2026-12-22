export type ProgramYears = {
  years: string[];
  assigned: Record<string, string>;
  closed: string[];
  preferred: string;
  finished: string[];
};
export type Scope = { year: string; work: string; status: string };
export const allWorks: Scope = { year: '', work: '', status: '' };
export const validYear = (year: string) => /^(19|20|21)\d{2}$/.test(year);
export function workKey(value: string) {
  const name = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const code =
    name.match(/\b(\d{5})[\s./:_-]*(GR|EE)\b/) ||
    name.match(/\b(GR|EE)[\s./:_-]*(\d{5})\b/);
  if (!code) return name ? 'name:' + name : '';
  return /^\d/.test(code[1]) ? code[1] + code[2] : code[2] + code[1];
}
export function normalizeYears(raw?: Partial<ProgramYears>): ProgramYears {
  const years = [
    ...new Set<string>(
      Array.isArray(raw?.years)
        ? raw.years.filter((y) => typeof y === 'string' && validYear(y))
        : [],
    ),
  ]
    .sort()
    .reverse();
  const closed = years.filter(
    (y) => Array.isArray(raw?.closed) && raw.closed.includes(y),
  );
  const assigned = Object.fromEntries(
    Object.entries(raw?.assigned || {}).filter(
      ([k, y]) => k && years.includes(y),
    ),
  );
  const preferred = raw?.preferred || '';
  const finished = Array.isArray(raw?.finished)
    ? [...new Set(raw.finished.filter((k) => typeof k === 'string' && k))]
    : [];
  return {
    years,
    closed,
    assigned,
    finished,
    preferred:
      years.includes(preferred) && !closed.includes(preferred) ? preferred : '',
  };
}
export function matchesProgram(data: ProgramYears, scope: Scope, name: string) {
  const key = workKey(name);
  const year = data.assigned[key] || '?';
  if (scope.work && key !== scope.work) return false;
  if (scope.year && scope.year !== year) return false;
  if (!scope.status) return true;
  if (scope.status === 'closed') return data.closed.includes(year);
  if (scope.status === 'finished') return data.finished.includes(key);
  return (
    year !== '?' && !data.closed.includes(year) && !data.finished.includes(key)
  );
}
