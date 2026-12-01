import { QueryClient, type QueryKey } from "@tanstack/query-core";
import {
  type QueryCollectionConfig,
  queryCollectionOptions,
  type QueryCollectionUtils,
} from "@tanstack/query-db-collection";
import { createCollection } from "@tanstack/react-db";

/**
 * Creates a QueryClient for client-first TanStack DB collections.
 * Mutations are online-only: failures reject immediately so TanStack DB rolls
 * back the optimistic state without background retries.
 */
export function createCollectionQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: Infinity,
      },
    },
  });
}

type QueryCollectionOptionsInput<
  T extends object,
  TKey extends string | number = string,
  TQueryKey extends QueryKey = QueryKey,
> = Omit<
  QueryCollectionConfig<T, () => T[] | Promise<T[]>, unknown, TQueryKey, TKey>,
  "queryClient" | "queryFn" | "initialData" | "initialDataUpdatedAt" | "schema"
> & {
  queryClient?: QueryClient;
  queryFn?: () => T[] | Promise<T[]>;
  initialData?: T[];
};

/**
 * Wraps `@tanstack/query-db-collection` with consistent defaults for route- and
 * store-scoped metadata collections:
 * - Isolated `QueryClient` by default so collections for different owners never
 *   share cached rows.
 * - `initialData` hydrates immediately without a redundant mount refetch.
 * - Online-only (`retry: false`) so failed mutations roll back promptly.
 */
export function createQueryCollection<
  T extends object,
  TKey extends string | number = string,
  TQueryKey extends QueryKey = QueryKey,
>({
  queryClient = createCollectionQueryClient(),
  queryFn,
  initialData,
  refetchOnMount,
  ...rest
}: QueryCollectionOptionsInput<T, TKey, TQueryKey>) {
  const hasInitialData = initialData !== undefined;
  const fallbackData: T[] = initialData ?? [];
  const options = queryCollectionOptions<T, unknown, TQueryKey, TKey>({
    queryClient,
    queryFn:
      queryFn ??
      (() =>
        queryClient.getQueryData<T[]>(rest.queryKey as QueryKey) ??
        fallbackData),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: refetchOnMount ?? !hasInitialData,
    startSync: true,
    ...(hasInitialData
      ? { initialData, initialDataUpdatedAt: Date.now() }
      : {}),
    ...rest,
  });
  return {
    queryClient,
    collection: createCollection<
      T,
      TKey,
      QueryCollectionUtils<T, TKey, T, unknown>
    >(options),
  };
}
