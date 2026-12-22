import React, {
  useEffect,
  createContext,
  useContext,
  useMemo,
  useState,
} from 'react';
import {
  allWorks,
  matchesProgram,
  normalizeYears,
  validYear,
  workKey,
  type ProgramYears,
  type Scope,
} from '../src/lib/programYears';
import { getSessionUser, supabase } from '../src/lib/supabase';

export function useProgramYears(owner: string, works: string[]) {
  const [data, setData] = useState(() => normalizeYears());
  const [scope, setScope] = useState<Scope>(allWorks);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const storage = 'profea:program:' + owner;
  useEffect(() => {
    if (scope.work && !works.some((w) => workKey(w) === scope.work))
      setScope((old) => ({ ...old, work: '' }));
  }, [works, scope.work]);
  function hydrate(raw?: ProgramYears) {
    const next = normalizeYears(raw);
    let year = next.preferred;
    try {
      const last = localStorage.getItem(storage);
      if (
        last !== null &&
        (['', '?'].includes(last) || next.years.includes(last))
      )
        year = last;
    } catch {}
    setData(next);
    setScope({ ...allWorks, year });
    setReady(true);
  }
  function choose(next: Scope) {
    setScope(next);
    try {
      localStorage.setItem(storage, next.year);
    } catch {}
  }
  async function save(change: Partial<ProgramYears>) {
    if (!ready || busy) return false;
    setError('');
    setBusy(true);
    try {
      if ((await getSessionUser())?.id !== owner) throw Error();
      const next = normalizeYears({ ...data, ...change });
      await supabase.rpc('patch_user_settings', {
        p_patch: { programYears: next },
      });
      setData(next);
      if (change.preferred !== undefined)
        choose({ ...allWorks, year: next.preferred });
      else if (scope.work) choose({ ...scope, work: '' });
      return true;
    } catch {
      setError(
        'No se guardó la anualidad. Comprueba la conexión y vuelve a intentarlo.',
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  const matches = useMemo(
    () => (name: string) => matchesProgram(data, scope, name),
    [data, scope],
  );
  const filtered = useMemo(() => works.filter(matches), [works, matches]);
  const restricted = !!(scope.year || scope.work || scope.status);
  const isClosed = (work: string) =>
    data.finished.includes(workKey(work)) ||
    data.closed.includes(data.assigned[workKey(work)]);
  return {
    data,
    scope,
    ready,
    busy,
    error,
    hydrate,
    choose,
    save,
    matches,
    filtered,
    restricted,
    isClosed,
    works,
  };
}
export const ProgramContext = createContext<ReturnType<
  typeof useProgramYears
> | null>(null);
export const useProgram = () => useContext(ProgramContext)!;
export const useWorkMatch = () =>
  useContext(ProgramContext)?.matches || matchAll;
const matchAll = (_: string) => true;
const field =
  'block mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-medium text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white';
const button =
  'rounded-lg bg-[#00548E] px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
export function ProgramBar({
  shared,
  locked,
}: {
  shared: boolean;
  locked: boolean;
}) {
  const { scope, data, choose, works, ready, busy, filtered, restricted } =
    useProgram();
  const available = works.filter((w) =>
    matchesProgram(data, { ...scope, work: '' }, w),
  );
  if (!ready) return null;
  return (
    <section
      aria-label="Filtros PROFEA"
      className="print:hidden mx-auto mb-4 max-w-7xl rounded-2xl border border-slate-200 bg-white p-3 text-xs font-bold text-[#00548E] shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-blue-200"
    >
      <fieldset
        disabled={busy || locked}
        className="grid min-w-0 grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_2fr_1fr_auto]"
      >
        <label>
          Anualidad PROFEA
          <select
            className={field}
            value={scope.year}
            onChange={(e) => choose({ ...allWorks, year: e.target.value })}
          >
            <option value="">Todas</option>
            {data.years.map((y) => (
              <option key={y} value={y}>
                {y}
                {data.closed.includes(y) ? ' · Cerrada' : ''}
              </option>
            ))}
            <option value="?">Sin asignar</option>
          </select>
        </label>
        <label className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          Obra
          <select
            className={field}
            value={scope.work}
            onChange={(e) => choose({ ...scope, work: e.target.value })}
          >
            <option value="">Todas las obras ({available.length})</option>
            {available.map((w) => (
              <option key={w} value={workKey(w)}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <label className="col-start-2 row-start-1 sm:col-start-3">
          Estado de obra
          <select
            className={field}
            value={scope.status}
            onChange={(e) =>
              choose({ ...scope, status: e.target.value, work: '' })
            }
          >
            <option value="">Todos</option>
            <option value="open">Activa</option>
            <option value="finished">Finalizada</option>
            <option value="closed">Programa cerrado</option>
          </select>
        </label>
        <button
          type="button"
          className="col-span-2 rounded-lg border border-current p-2 sm:col-span-1"
          onClick={() => choose(allWorks)}
          disabled={!restricted}
        >
          Ver todo
        </button>
      </fieldset>
      {locked && (
        <p>Espera a que se guarde el proyecto para cambiar de filtros.</p>
      )}
      {shared ? (
        <p className="mt-2">Vista compartida entre anualidades.</p>
      ) : restricted && !filtered.length ? (
        <p className="mt-2">Sin obras configuradas para estos filtros.</p>
      ) : null}
    </section>
  );
}
export function ProgramManager() {
  const { data, works, save, error, busy, ready } = useProgram();
  const [year, setYear] = useState('');
  const [target, setTarget] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [onlyPending, setOnlyPending] = useState(true);
  const list = works.filter((w) => !onlyPending || !data.assigned[workKey(w)]);
  const keys = [...new Set(list.map(workKey))];
  const checked = selected.filter((k) => keys.includes(k));
  const pending = works.filter((w) => !data.assigned[workKey(w)]).length;
  return (
    <fieldset
      disabled={!ready || busy}
      className="mt-4 space-y-3 rounded-xl border border-blue-200 p-4 text-sm dark:border-slate-700"
    >
      <legend className="px-2 font-bold">Anualidades PROFEA</legend>
      <p>
        La convocatoria se aplica a todo el histórico de la obra, aunque su
        ejecución abarque dos años naturales. El cierre es manual y conserva el
        acceso a los documentos.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label>
          Nueva convocatoria
          <input
            className={field}
            inputMode="numeric"
            placeholder="AAAA"
            maxLength={4}
            value={year}
            onChange={(e) => setYear(e.target.value.trim())}
          />
        </label>
        <button
          type="button"
          className={button}
          disabled={!validYear(year) || data.years.includes(year)}
          onClick={async () => {
            if (await save({ years: [...data.years, year] })) {
              setTarget(year);
              setYear('');
            }
          }}
        >
          Crear anualidad
        </button>
      </div>
      {data.years.map((y) => {
        const closed = data.closed.includes(y);
        return (
          <div
            key={y}
            className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-2"
          >
            <b>
              {y} ·{' '}
              {works.filter((w) => data.assigned[workKey(w)] === y).length}{' '}
              obras · {closed ? 'Cerrada' : 'Abierta'}
            </b>
            {!closed && (
              <button
                type="button"
                className="underline"
                onClick={() =>
                  save({ preferred: data.preferred === y ? '' : y })
                }
              >
                {data.preferred === y
                  ? 'Quitar predeterminada'
                  : 'Hacer predeterminada'}
              </button>
            )}
            <button
              type="button"
              className="underline"
              onClick={() => {
                if (
                  closed ||
                  window.confirm(
                    '¿Cerrar PROFEA ' +
                      y +
                      '? Se conservará el histórico y se excluirá de las nuevas altas.',
                  )
                )
                  void save({
                    closed: closed
                      ? data.closed.filter((v) => v !== y)
                      : [...data.closed, y],
                  });
              }}
            >
              {closed ? 'Reabrir' : 'Cerrar'}
            </button>
          </div>
        );
      })}
      <label className="block">
        <input
          type="checkbox"
          checked={onlyPending}
          onChange={(e) => {
            setOnlyPending(e.target.checked);
            setSelected([]);
          }}
        />{' '}
        Solo sin asignar ({pending})
      </label>
      {!!keys.length && (
        <>
          <label className="block font-bold">
            <input
              type="checkbox"
              checked={checked.length === keys.length}
              onChange={(e) => setSelected(e.target.checked ? keys : [])}
            />{' '}
            Seleccionar todas las visibles
          </label>
          <div className="max-h-52 overflow-auto">
            {list.map((w) => {
              const key = workKey(w);
              return (
                <label
                  key={w}
                  className="flex items-center gap-2 border-t border-slate-200 py-2"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(key)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, key]
                          : selected.filter((k) => k !== key),
                      )
                    }
                  />
                  <span className="flex-1">{w}</span>
                  <b>
                    {data.assigned[key] || 'Sin asignar'}
                    {data.finished.includes(key) ? ' · Finalizada' : ''}
                  </b>
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label>
              Convocatoria de destino
              <select
                className={field}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="">Seleccionar</option>
                {data.years
                  .filter((y) => !data.closed.includes(y))
                  .map((y) => (
                    <option key={y}>{y}</option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              className={button}
              disabled={
                !checked.length ||
                !data.years.includes(target) ||
                data.closed.includes(target)
              }
              onClick={async () => {
                if (
                  checked.some(
                    (k) => data.assigned[k] && data.assigned[k] !== target,
                  ) &&
                  !window.confirm(
                    '¿Cambiar la convocatoria de las obras seleccionadas y su histórico?',
                  )
                )
                  return;
                if (
                  await save({
                    assigned: {
                      ...data.assigned,
                      ...Object.fromEntries(checked.map((k) => [k, target])),
                    },
                  })
                )
                  setSelected([]);
              }}
            >
              Asignar ({checked.length})
            </button>
            <button
              type="button"
              className={button}
              disabled={!checked.length}
              onClick={async () => {
                if (await save({ finished: [...data.finished, ...checked] }))
                  setSelected([]);
              }}
            >
              Finalizar obras
            </button>
            <button
              type="button"
              className={button}
              disabled={!checked.some((k) => data.finished.includes(k))}
              onClick={async () => {
                if (
                  await save({
                    finished: data.finished.filter((k) => !checked.includes(k)),
                  })
                )
                  setSelected([]);
              }}
            >
              Reactivar obras
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </fieldset>
  );
}
