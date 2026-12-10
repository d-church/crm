/** Те, що віддає CRM. Поля названі так само, як у відповіді API. */
export type Status = 'PRESENT' | 'ABSENT';

export type RosterEntry = {
  id: string;
  firstName: string;
  lastName: string | null;
  status: Status | null;
};

export type Gathering = {
  id: string;
  title: string | null;
  startsAt: string;
  typeId: string;
  type?: { name: string };
  homeGroup: { id: string; name: string } | null;
  presentCount?: number;
  /**
   * Скільки відміток уже стоїть — присутніх і відсутніх разом.
   *
   * Саме за цим видно, чи зустріч відмічено: група, де того разу не було
   * нікого, має нуль присутніх, але повний список відміток.
   */
  _count?: { attendances: number };
};

/** Гість зустрічі. Більшого про нього лідеру й не показують — картка не відкривається. */
export type Guest = {
  id: string;
  firstName: string;
  lastName: string | null;
  homeGroupName: string | null;
};

export type Gender = 'MALE' | 'FEMALE';

/** Рядок зведення для того, хто наглядає за кількома групами. */
export type GroupSummary = {
  id: string;
  name: string;
  leaderName: string | null;
  people: number;
  averagePresent: number | null;
  markedGatherings: number;
  pendingGatherings: number;
  lastGathering: { id: string; startsAt: string; marked: boolean; present: number } | null;
};

export type Person = { id: string; firstName: string; lastName: string | null };

/** Відвідуваність групи. З усієї сітки мініапу потрібні лише підсумки й сигнали. */
export type GroupAttendance = {
  homeGroup: { id: string; name: string };
  gatherings: { id: string }[];
  rows: { person: Person; present: number; counted: number; isMember: boolean }[];
  attention: { person: Person; signal: { kind: string; text: string } }[];
  summary: { averagePresent: number; people: number; present: number; counted: number };
};

export const personName = ({
  firstName,
  lastName,
}: {
  firstName: string;
  lastName: string | null;
}): string => (lastName === null ? firstName : `${firstName} ${lastName}`);
