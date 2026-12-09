import { Link } from '@tanstack/react-router';
import { CalendarOff } from 'lucide-react';

import { Card, Skeleton } from '@/components/ui';
import { getApiErrorMessage } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { CellState, getPersonName, type AttendanceCell, type AttendanceGridRow } from '@/services';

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

      {data && data.gatherings.length > 0 && data.rows.length > 0 && (
        <div className="border-border-subtle flex flex-wrap items-baseline gap-x-8 gap-y-3 border-b px-5 py-4">
          <Stat
            value={`${data.summary.averagePresent} з ${data.summary.people}`}
            label="приходить у середньому"
          />
          <Stat
            value={`${data.summary.present} з ${data.summary.counted}`}
            label={`відміток «був» за ${data.gatherings.length} ${meetings(data.gatherings.length)}`}
          />
          <Stat
            value={`${data.attention.length}`}
            label="потребують уваги"
            alarming={data.attention.length > 0}
          />
        </div>
      )}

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
                  <GridRow
                    key={row.person.id}
                    row={row}
                    alarming={data.attention.some(({ person }) => person.id === row.person.id)}
                  />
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
            <Legend state={CellState.BOTH} label="був і в іншій групі" />
            <Legend state={CellState.ABSENT} label="не був" />
            <Legend state={CellState.ELSEWHERE} label="був в іншій групі" />
            <Legend state={CellState.NOT_YET} label="ще не в групі" />
            <Legend state={CellState.UNMARKED} label="не відмічено" />
          </div>

          {data.attention.length > 0 && (
            <div className="border-border-subtle border-t px-5 py-4">
              <span className="eyebrow text-muted-foreground">Потребують уваги</span>
              <ul className="mt-2.5 grid gap-2">
                {data.attention.map(({ person, signal }) => (
                  <li key={person.id} className="flex items-baseline justify-between gap-4">
                    <Link
                      to="/people/$personId"
                      params={{ personId: person.id }}
                      className="hover:text-foreground truncate text-[13.5px] hover:underline"
                    >
                      {getPersonName(person)}
                    </Link>
                    <span className="text-ink-soft shrink-0 text-[12.5px]">{signal.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
};

const Stat = ({
  value,
  label,
  alarming = false,
}: {
  value: string;
  label: string;
  alarming?: boolean;
}) => (
  <span className="flex flex-col gap-0.5">
    <span className={cn('text-[22px] leading-none tabular-nums', alarming && 'text-destructive')}>
      {value}
    </span>
    <span className="text-ink-faint text-[11.5px]">{label}</span>
  </span>
);

/**
 * Підсвітка йде за тим самим сигналом, що й список «Потребують уваги» внизу —
 * окреме правило для кольору розʼїхалося б із ним у перший же день. Поки лідер
 * веде оком по рядках, червоне імʼя він помічає раніше, ніж дочитує до низу.
 */
const GridRow = ({ row, alarming }: { row: AttendanceGridRow; alarming: boolean }) => (
  <tr>
    <td className="max-w-[14rem] truncate px-5 py-1.5">
      <Link
        to="/people/$personId"
        params={{ personId: row.person.id }}
        className={cn('hover:underline', alarming ? 'text-destructive' : 'hover:text-foreground')}
      >
        {getPersonName(row.person)}
      </Link>
      {!row.isMember && <span className="text-ink-faint ml-2 text-[11px]">лідер</span>}
    </td>
    {row.cells.map((cell, index) => (
      <td key={index} className="px-1 py-1.5">
        <span className="flex justify-center">
          <Cell cell={cell} />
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
  // Заливка плюс кільце: присутність, у якої є продовження в іншій групі.
  [CellState.BOTH]: 'bg-primary border-primary ring-1 ring-primary ring-offset-1 ring-offset-card',
  [CellState.ABSENT]: 'border-border-muted',
  [CellState.ELSEWHERE]: 'border-primary border-2',
  [CellState.NOT_YET]:
    'border-transparent bg-[repeating-linear-gradient(45deg,var(--color-border-muted)_0_2px,transparent_2px_4px)]',
  // Не кружечок, а крапка: нічого не записано — отже й обводити нічого.
  [CellState.UNMARKED]: 'border-transparent',
};

const CELL_LABEL: Record<CellState, string> = {
  [CellState.PRESENT]: 'був',
  [CellState.BOTH]: 'був і тут, і в іншій групі',
  [CellState.ABSENT]: 'не був',
  [CellState.ELSEWHERE]: 'був в іншій групі',
  [CellState.NOT_YET]: 'ще не в групі',
  [CellState.UNMARKED]: 'не відмічено',
};

/** У підказці — не лише стан, а й назви груп: інакше «ще десь» нічого не варте. */
const cellTitle = ({ state, groups }: AttendanceCell): string =>
  groups.length === 0 ? CELL_LABEL[state] : `${CELL_LABEL[state]}: ${groups.join(', ')}`;

const Cell = ({ cell }: { cell: AttendanceCell }) => (
  <span
    title={cellTitle(cell)}
    aria-label={cellTitle(cell)}
    role="img"
    className={cn('grid size-3.5 place-items-center rounded-full border', CELL_STYLE[cell.state])}
  >
    {cell.state === CellState.UNMARKED && (
      <span className="bg-border-muted block size-1 rounded-full" />
    )}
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

const meetings = (count: number): string => {
  if (count % 10 === 1 && count % 100 !== 11) return 'зустріч';
  if ([2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)) return 'зустрічі';

  return 'зустрічей';
};
