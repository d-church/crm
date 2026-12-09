import { Link } from '@tanstack/react-router';

import { Skeleton } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { CellState, type Person } from '@/services';

import { usePersonAttendance } from './hooks';
import { SectionCard } from './section-card';

/**
 * Відвідуваність у картці людини.
 *
 * Стоїть високо й навмисно: лідер відкриває картку з питанням «як у неї
 * справи», а не «що про неї записано». Один рядок відповідає на це швидше,
 * ніж усі нотатки разом.
 *
 * Людині без групи блок не показуємо зовсім: порожня секція з прочерками
 * створює враження, що дані мали б бути, а їх хтось не заповнив.
 */
export const PersonAttendanceSection = ({ person }: { person: Person }) => {
  const { data, isPending } = usePersonAttendance(person.id);

  if (isPending) return <Skeleton className="h-28" />;
  if (data === undefined || data.homeGroup === null || data.cells.length === 0) return null;

  // Чужі групи за показаний період — одним рядком, без повторів. Лідер має
  // бачити, що людина не зникла, а ходить ще кудись, і саме куди.
  const visited = [...new Set(data.cells.flatMap(({ groups }) => groups))];

  return (
    <SectionCard
      title="Відвідуваність"
      action={<span className="text-ink-faint text-[11.5px]">{data.homeGroup.name}</span>}
    >
      <div className="flex items-baseline gap-2.5">
        <span
          className={cn(
            'text-[22px] leading-none tabular-nums',
            data.signal !== null && 'text-destructive',
          )}
        >
          {data.counted === 0 ? '—' : `${data.present} з ${data.counted}`}
        </span>
        <span className="text-ink-soft text-[12.5px]">
          {data.counted === 0 ? 'ще не було зустрічей' : 'останніх зустрічей групи'}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2.5">
        {data.cells.map((cell) => (
          <Link
            key={cell.gatheringId}
            to="/gatherings/$gatheringId"
            params={{ gatheringId: cell.gatheringId }}
            title={
              cell.groups.length === 0
                ? CELL_LABEL[cell.state]
                : `${CELL_LABEL[cell.state]}: ${cell.groups.join(', ')}`
            }
            className="group flex flex-col items-center gap-1.5"
          >
            <span
              className={cn(
                'grid size-5 place-items-center rounded-full border transition-transform group-hover:scale-110',
                CELL_STYLE[cell.state],
              )}
            >
              {cell.state === CellState.UNMARKED && (
                <span className="bg-border-muted block size-1.5 rounded-full" />
              )}
            </span>
            <span className="text-ink-faint text-[10.5px] tabular-nums">
              {shortDate(cell.startsAt)}
            </span>
          </Link>
        ))}
      </div>

      {visited.length > 0 && (
        <p className="text-ink-soft mt-3 text-[12.5px] leading-relaxed">
          Цими тижнями була{data.homeGroup === null ? '' : ' не тільки у своїй групі'}:{' '}
          <span className="text-foreground">{visited.join(', ')}</span>
        </p>
      )}

      {data.signal === null ? (
        data.lastPresentAt !== null && (
          <p className="text-ink-soft mt-3 text-[12.5px]">
            Востаннє {formatDate(data.lastPresentAt)}
          </p>
        )
      ) : (
        <p className="text-destructive mt-3 text-[12.5px] first-letter:uppercase">
          {data.signal.text}
          {data.lastPresentAt !== null && ` · востаннє ${formatDate(data.lastPresentAt)}`}
        </p>
      )}
    </SectionCard>
  );
};

/** Ті самі форми, що й у сітці групи: однакове означає однакове. */
const CELL_STYLE: Record<CellState, string> = {
  [CellState.PRESENT]: 'bg-primary border-primary',
  [CellState.BOTH]: 'bg-primary border-primary ring-1 ring-primary ring-offset-1 ring-offset-card',
  [CellState.ABSENT]: 'border-border-muted',
  [CellState.ELSEWHERE]: 'border-primary border-2',
  [CellState.NOT_YET]:
    'border-transparent bg-[repeating-linear-gradient(45deg,var(--color-border-muted)_0_2px,transparent_2px_4px)]',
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

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' });
