import { plural } from './plural';
import type { GroupSummary } from './types';

/**
 * Зведення по групах — екран керівника.
 *
 * Сортування приходить з сервера й воно не алфавітне: зверху ті групи, де
 * зустріч пройшла, а відміток немає. Це єдиний рядок, з яким керівник справді
 * щось зробить сьогодні, тому він і має бути першим, що впаде в око.
 */
export const Groups = ({
  groups,
  onPick,
}: {
  groups: GroupSummary[];
  onPick: (group: GroupSummary) => void;
}) => (
  <main className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-8">
    <h1 className="text-[22px] font-light">Групи</h1>

    <ul className="flex flex-col gap-2">
      {groups.map((group) => (
        <li key={group.id}>
          <button
            type="button"
            onClick={() => onPick(group)}
            className="bg-section border-line flex w-full flex-col gap-1 rounded-xl border px-4 py-3 text-left"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-[15px]">{group.name}</span>
              {group.pendingGatherings > 0 ? (
                <span className="bg-warn/10 text-warn shrink-0 rounded-full px-2.5 py-1 text-[11.5px]">
                  {group.pendingGatherings === 1
                    ? 'не відмічено'
                    : `не відмічено: ${group.pendingGatherings}`}
                </span>
              ) : null}
            </span>

            <span className="text-hint flex items-center gap-2 text-[12.5px]">
              <span className="tabular-nums">
                {group.averagePresent === null
                  ? 'відміток ще немає'
                  : `зазвичай ${group.averagePresent} з ${group.people}`}
              </span>
              {group.leaderName === null ? null : (
                <>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 truncate">{group.leaderName}</span>
                </>
              )}
            </span>

            <span className="text-hint/60 text-[11.5px]">{lastSeen(group)}</span>
          </button>
        </li>
      ))}
    </ul>
  </main>
);

/**
 * Коли група збиралася востаннє.
 *
 * Тижні, а не дата: керівник тримає в голові «давно чи ні», а не число. Група,
 * про яку написано «три тижні тому», помітна навіть коли боргів по відмітках
 * ніде немає.
 */
const lastSeen = (group: GroupSummary): string => {
  if (group.lastGathering === null) return 'зустрічей за два місяці не було';

  const days = Math.floor(
    (Date.now() - new Date(group.lastGathering.startsAt).getTime()) / (24 * 60 * 60 * 1000),
  );

  if (days <= 0) return 'зустріч сьогодні';
  if (days === 1) return 'зустріч учора';
  if (days < 7) return `зустріч ${days} ${plural(days, 'день', 'дні', 'днів')} тому`;

  const weeks = Math.floor(days / 7);

  return weeks === 1
    ? 'зустріч тиждень тому'
    : `зустріч ${weeks} ${plural(weeks, 'тиждень', 'тижні', 'тижнів')} тому`;
};
