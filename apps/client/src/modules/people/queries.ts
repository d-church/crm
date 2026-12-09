import { keepPreviousData, queryOptions } from '@tanstack/react-query';

import { CareService, PersonService, type PeopleQuery } from '@/services';

export const PEOPLE_QUERY_KEY = ['people'] as const;

export const PEOPLE_LIST_KEY = [...PEOPLE_QUERY_KEY, 'list'] as const;
export const PEOPLE_STATS_KEY = [...PEOPLE_QUERY_KEY, 'stats'] as const;
export const PEOPLE_CHOICES_KEY = [...PEOPLE_QUERY_KEY, 'choices'] as const;
export const PERSON_KEY = [...PEOPLE_QUERY_KEY, 'detail'] as const;

export const peopleQueryOptions = (query: PeopleQuery) =>
  queryOptions({
    queryKey: [...PEOPLE_LIST_KEY, query],
    queryFn: () => PersonService.list(query),
    refetchInterval: ({ state }) =>
      state.data?.items.some((person) => person.avatarUrl) ? 600_000 : false,
    refetchOnWindowFocus: true,
    // Keeps the previous page on screen while the next one loads, instead of
    // collapsing the table into a skeleton on every page change.
    placeholderData: keepPreviousData,
  });

/** Whole-base totals — independent of the filters, so they get their own key. */
export const peopleStatsQueryOptions = (includeInactive = false, segment?: string) =>
  queryOptions({
    queryKey: [...PEOPLE_STATS_KEY, { includeInactive, segment: segment ?? 'all' }],
    queryFn: () => PersonService.stats(includeInactive, segment),
  });

export const peopleChoicesQueryOptions = () =>
  queryOptions({
    queryKey: PEOPLE_CHOICES_KEY,
    queryFn: () => PersonService.choices(),
  });

export const personTimelineQueryOptions = (id: string) =>
  queryOptions({
    queryKey: [...PERSON_KEY, id, 'timeline'] as const,
    queryFn: () => PersonService.timeline(id),
  });

export const personQueryOptions = (id: string) =>
  queryOptions({
    queryKey: [...PERSON_KEY, id],
    queryFn: () => PersonService.get(id),
    refetchInterval: ({ state }) => (state.data?.avatarUrl ? 600_000 : false),
    refetchOnWindowFocus: true,
  });

export const personAttendanceQueryOptions = (id: string) =>
  queryOptions({
    queryKey: [...PERSON_KEY, id, 'attendance'] as const,
    queryFn: () => PersonService.attendance(id),
  });

export const personCaresQueryOptions = (id: string) =>
  queryOptions({
    queryKey: [...PERSON_KEY, id, 'cares'] as const,
    queryFn: () => CareService.findForPerson(id),
  });
