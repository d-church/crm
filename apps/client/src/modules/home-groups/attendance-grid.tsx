import { Link } from '@tanstack/react-router';
import { CalendarOff } from 'lucide-react';

import { Card, Skeleton } from '@/components/ui';
import { getApiErrorMessage } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { CellState, getPersonName, type AttendanceGridRow } from '@/services';

import { useHomeGroupAttendance } from './hooks';

/**
 * Відвідуваність групи сіткою.
 *
 * Чотири стани замість двох, бо порожня клітинка буває з різних причин, і
 * плутати їх — значить наговорити на людину. «Ще не в групі» не пропуск і не
 * рахується; «був в іншій групі» теж не пропуск — людина була в церкві, просто
 * не тут. «Не відмічено» лишилося тільки в минулому: нові зустрічі не
 * зберігаються, поки відмічені не всі.
 */
export const HomeGroupAttendance = ({ homeGroupId }: { homeGroupId: string }) => {
  const { data, isPending, error } = useHomeGroupAttendance(homeGroupId);

  return (
    <Card className="overflow-hidden">
      <div className="bg-secondary border-border-muted flex items-center justify-between gap-4 border-b px-5 py-3.5">
        <span className="eyebrow text-muted-foreground">Відвідуваність</span>
        {data && data.gatherings.length > 0 && (
          <span className="text-ink-soft text-xs tabular-nums">
            останніх зустрічей: {data.gatherings.length}
          </span>
        )}
      </div>

      {error ? (
        <p className="text-destructive p-6 text-sm">{getApiErrorMessage(error)}</p>
      ) : isPending ? (
        <div className="grid gap-2 p-5">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-9" />
          ))}
        </div>
      ) : data.gatherings.length === 0 || data.rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-14 text-center">
          <CalendarOff className="text-muted-foreground size-6" />
          <span className="text-[14px]">Зустрічей цієї групи ще не відмічали</span>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-border-subtle border-b">
                  <th className="text-ink-faint px-5 py-2 text-left text-[11.5px] font-normal">
                    Людина
                  </th>
                  {data.gatherings.map((gathering) => (
                    <th
                      key={gathering.id}
                      className="text-ink-faint px-1 py-2 text-center text-[11.5px] font-normal"
                    >
                      <Link
                        to="/gatherings/$gatheringId"
                        params={{ gatheringId: gathering.id }}
                        className="hover:text-foreground hover:underline"
                      >
                        {shortDate(gathering.startsAt)}
                      </Link>
                    </th>
                  ))}
                  <th className="text-ink-faint px-5 py-2 text-right text-[11.5px] font-normal">
                    був
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border-subtle divide-y">
                {data.rows.map((row) => (
                  <GridRow key={row.person.id} row={row} />
                ))}
              </tbody>
            </table>
          </div>

          {data.gatherings.some((gathering) => gathering.backfilled) && (
            <p className="text-ink-faint border-border-subtle border-t px-5 py-2.5 text-[11.5px] leading-relaxed">
              Зустрічі до 8 грудня доповнені при переході на повне відмічання: де лідер не поставив
              відмітку, стоїть «не був». Тому відсотки за той період можуть бути нижчими, ніж
              виглядали раніше — це не спад, а повніші дані.
            </p>
          )}

          <div className="border-border-subtle flex flex-wrap gap-x-4 gap-y-2 border-t px-5 py-3">
            <Legend state={CellState.PRESENT} label="був" />
            <Legend state={CellState.ABSENT} label="не був" />
            <Legend state={CellState.ELSEWHERE} label="був в іншій групі" />
            <Legend state={CellState.NOT_YET} label="ще не в групі" />
            <Legend state={CellState.UNMARKED} label="не відмічено" />
          </div>
        </>
      )}
    </Card>
  );
};

const GridRow = ({ row }: { row: AttendanceGridRow }) => (
  <tr>
    <td className="max-w-[14rem] truncate px-5 py-1.5">
      <Link
        to="/people/$personId"
        params={{ personId: row.person.id }}
        className="hover:text-foreground hover:underline"
      >
        {getPersonName(row.person)}
      </Link>
      {!row.isMember && <span className="text-ink-faint ml-2 text-[11px]">лідер</span>}
    </td>
    {row.cells.map((cell, index) => (
      <td key={index} className="px-1 py-1.5">
        <span className="flex justify-center">
          <Cell state={cell} />
        </span>
      </td>
    ))}
    <td className="text-ink-soft px-5 py-1.5 text-right text-[12.5px] tabular-nums">
      {row.counted === 0 ? '—' : `${row.present} з ${row.counted}`}
    </td>
  </tr>
);

/**
 * Стани різняться формою, а не лише кольором: обведення проти заливки проти
 * крапки. Пунктирне обведення тут не годиться — «не відмічено» ставало майже
 * невідрізнимим від «не був», а це рівно та плутанина, яку ми прибираємо.
 */
const CELL_STYLE: Record<CellState, string> = {
  [CellState.PRESENT]: 'bg-primary border-primary',
  [CellState.ABSENT]: 'border-border-muted',
  [CellState.ELSEWHERE]: 'border-primary border-2',
  [CellState.NOT_YET]:
    'border-transparent bg-[repeating-linear-gradient(45deg,var(--color-border-muted)_0_2px,transparent_2px_4px)]',
  // Не кружечок, а крапка: нічого не записано — отже й обводити нічого.
  [CellState.UNMARKED]: 'border-transparent',
};

const CELL_LABEL: Record<CellState, string> = {
  [CellState.PRESENT]: 'був',
  [CellState.ABSENT]: 'не був',
  [CellState.ELSEWHERE]: 'був в іншій групі',
  [CellState.NOT_YET]: 'ще не в групі',
  [CellState.UNMARKED]: 'не відмічено',
};

const Cell = ({ state }: { state: CellState }) => (
  <span
    title={CELL_LABEL[state]}
    aria-label={CELL_LABEL[state]}
    role="img"
    className={cn('grid size-3.5 place-items-center rounded-full border', CELL_STYLE[state])}
  >
    {state === CellState.UNMARKED && <span className="bg-border-muted block size-1 rounded-full" />}
  </span>
);

const Legend = ({ state, label }: { state: CellState; label: string }) => (
  <span className="text-ink-soft inline-flex items-center gap-2 text-[11.5px]">
    <span className={cn('grid size-3 place-items-center rounded-full border', CELL_STYLE[state])}>
      {state === CellState.UNMARKED && (
        <span className="bg-border-muted block size-1 rounded-full" />
      )}
    </span>
    {label}
  </span>
);

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' });
