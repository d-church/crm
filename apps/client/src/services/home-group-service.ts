import { RestService, type Writable } from './abstracts/rest-service';
import type { PersonChoice } from './person-service';

export const HomeGroupCategory = {
  YOUTH: 'YOUTH',
  FAMILY: 'FAMILY',
  SENIORS: 'SENIORS',
  FRIENDS: 'FRIENDS',
} as const;

export type HomeGroupCategory = (typeof HomeGroupCategory)[keyof typeof HomeGroupCategory];

export type HomeGroupsQuery = { category?: HomeGroupCategory };

export interface HomeGroup {
  id: string;
  name: string;
  category: HomeGroupCategory;
  address: string | null;
  leader: PersonChoice | null;
  peopleCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Стан однієї клітинки сітки відвідуваності.
 *
 * `NOT_YET` і `UNMARKED` обидва порожні на вигляд, але означають різне, і
 * показувати їх однаково не можна: перше — людини тоді ще не було в групі й це
 * не її пропуск, друге — лідер не відмітив.
 */
export const CellState = {
  PRESENT: 'PRESENT',
  /** Був і в своїй, і в чужій того тижня. Для своєї групи — звичайна присутність. */
  BOTH: 'BOTH',
  ABSENT: 'ABSENT',
  ELSEWHERE: 'ELSEWHERE',
  NOT_YET: 'NOT_YET',
  UNMARKED: 'UNMARKED',
} as const;

export type CellState = (typeof CellState)[keyof typeof CellState];

/** Клітинка несе і назви чужих груп, у яких людина була того тижня. */
export interface AttendanceCell {
  state: CellState;
  groups: string[];
}

export interface AttendanceGridRow {
  person: PersonChoice;
  joinedAt: string | null;
  /** Лідер зазвичай не числиться учасником своєї групи, але в сітці він є. */
  isMember: boolean;
  cells: AttendanceCell[];
  present: number;
  /** Скільки зустрічей пішло в знаменник: гостювання й «ще не в групі» не йдуть. */
  counted: number;
}

/** Хто потребує уваги й чому — фраза приходить із сервера готовою. */
export interface AttendanceAttention {
  person: PersonChoice;
  signal: { kind: string; text: string };
}

export interface AttendanceSummary {
  /** Скільки людей приходить у середньому, з кількох у групі. */
  averagePresent: number;
  people: number;
  present: number;
  counted: number;
}

export interface AttendanceGrid {
  homeGroup: { id: string; name: string };
  /** `backfilled` — зустріч до переходу на повне відмічання. */
  gatherings: { id: string; startsAt: string; backfilled: boolean }[];
  rows: AttendanceGridRow[];
  attention: AttendanceAttention[];
  summary: AttendanceSummary;
}

class HomeGroupServiceClass extends RestService<HomeGroup> {
  protected anchor = 'home-groups';

  /** Відвідуваність групи сіткою: люди по рядках, останні зустрічі по стовпцях. */
  public async attendance(id: string, depth?: number): Promise<AttendanceGrid> {
    const response = await this.api.get<AttendanceGrid>(`${this.anchor}/${id}/attendance`, {
      params: depth === undefined ? undefined : { depth },
    });

    return response.data;
  }

  public async list(query: HomeGroupsQuery = {}): Promise<HomeGroup[]> {
    const response = await this.api.get<HomeGroup[]>(this.anchor, { params: query });

    return response.data;
  }

  public createHomeGroup(
    data: Pick<Writable<HomeGroup>, 'name' | 'category' | 'address'>,
  ): Promise<HomeGroup> {
    return this.create(data);
  }

  public updateHomeGroup(
    id: string,
    data: Pick<Writable<HomeGroup>, 'name' | 'category' | 'address'> & { leaderId?: string | null },
  ): Promise<HomeGroup> {
    return this.update(id, data);
  }

  public deleteHomeGroup(id: string): Promise<HomeGroup> {
    return this.delete(id);
  }
}

export const HomeGroupService = new HomeGroupServiceClass();
