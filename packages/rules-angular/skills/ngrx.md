---
name: ngrx
description: NgRx Store, Effects, selectors and the Signal Store (@ngrx/signals) — structure, patterns and how to test them
requires: ["@ngrx/store|@ngrx/signals"]
---

# NgRx

Check which the project uses (project context "state" / "signal store"): classic Store
(`@ngrx/store`, `@ngrx/effects`) or Signal Store (`@ngrx/signals`). Follow the existing
style of the feature you are in; do not mix both for one piece of state.

## Classic Store

### Actions: one group per source
```ts
export const TransfersActions = createActionGroup({
  source: 'Transfers Page',
  events: {
    'Opened': emptyProps(),
    'Send Clicked': props<{ to: string; amount: number }>(),
  },
});
export const TransfersApiActions = createActionGroup({
  source: 'Transfers API',
  events: {
    'Load Success': props<{ transfers: Transfer[] }>(),
    'Load Failure': props<{ error: string }>(),
  },
});
```
Actions describe events ("Send Clicked"), not commands ("Set Loading").

### Feature state with createFeature
```ts
interface State { transfers: Transfer[]; loading: boolean; error: string | null }
const initialState: State = { transfers: [], loading: false, error: null };

export const transfersFeature = createFeature({
  name: 'transfers',
  reducer: createReducer(
    initialState,
    on(TransfersActions.opened, (s): State => ({ ...s, loading: true, error: null })),
    on(TransfersApiActions.loadSuccess, (s, { transfers }): State => ({ ...s, transfers, loading: false })),
    on(TransfersApiActions.loadFailure, (s, { error }): State => ({ ...s, error, loading: false })),
  ),
  extraSelectors: ({ selectTransfers }) => ({
    selectTotal: createSelector(selectTransfers, (t) => t.reduce((sum, x) => sum + x.amount, 0)),
  }),
});
```
- Register: `provideState(transfersFeature)` in routes or `app.config.ts`; root store with
  `provideStore()`, effects with `provideEffects(...)`.
- Reducers are pure: no side effects, no mutation, no `Date.now()`.
- Keep state normalized for collections (`@ngrx/entity`) when lists are large or shared.

### Effects: functional
```ts
export const loadTransfers = createEffect(
  (actions$ = inject(Actions), api = inject(TransfersApi)) =>
    actions$.pipe(
      ofType(TransfersActions.opened),
      exhaustMap(() =>
        api.list().pipe(
          map((transfers) => TransfersApiActions.loadSuccess({ transfers })),
          catchError((e) => of(TransfersApiActions.loadFailure({ error: messageOf(e) }))),
        ),
      ),
    ),
  { functional: true },
);
```
- Pick the flattening operator on purpose: `switchMap` (latest wins: search), `exhaustMap`
  (ignore while busy: login, load), `concatMap` (in order: saves), `mergeMap` (parallel:
  independent deletes).
- `catchError` inside the inner observable, or the effect dies after the first error.
- Non-dispatching effects: `{ functional: true, dispatch: false }`.

### Reading state in components
- `store.selectSignal(transfersFeature.selectTransfers)` gives a signal for templates.
- Dispatch events from components; keep logic out of components.

## Signal Store (@ngrx/signals)
```ts
export const CartStore = signalStore(
  { providedIn: 'root' },
  withState({ items: [] as Item[], loading: false }),
  withComputed(({ items }) => ({
    total: computed(() => items().reduce((s, i) => s + i.price, 0)),
  })),
  withMethods((store, api = inject(CartApi)) => ({
    add(item: Item) {
      patchState(store, { items: [...store.items(), item] });
    },
    load: rxMethod<void>(
      pipe(
        tap(() => patchState(store, { loading: true })),
        switchMap(() => api.items().pipe(tapResponse({
          next: (items) => patchState(store, { items, loading: false }),
          error: () => patchState(store, { loading: false }),
        }))),
      ),
    ),
  })),
);
```
- State updates only through `patchState` inside the store; expose methods, not setters.
- Use `withEntities` for collections, `withHooks({ onInit })` for initial loads.

## Testing

### Reducers and selectors: plain functions
```ts
it('stores loaded transfers', () => {
  const state = transfersFeature.reducer(undefined, TransfersApiActions.loadSuccess({ transfers: [t1] }));
  expect(state.transfers).toEqual([t1]);
  expect(state.loading).toBe(false);
});

it('sums amounts', () => {
  expect(transfersFeature.selectTotal.projector([t1, t2])).toBe(35);
});
```

### Effects
```ts
let actions$: Observable<Action>;
beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [provideMockActions(() => actions$), { provide: TransfersApi, useValue: api }],
  });
});

it('loads transfers when the page opens', async () => {
  actions$ = of(TransfersActions.opened());
  api.list.mockReturnValue(of([t1]));
  const result = await firstValueFrom(TestBed.runInInjectionContext(() => loadTransfers()));
  expect(result).toEqual(TransfersApiActions.loadSuccess({ transfers: [t1] }));
});
```
(Functional effects can also be called directly with fakes: `loadTransfers(of(action), fakeApi)`.)

### Components with a mock store
```ts
TestBed.configureTestingModule({
  imports: [TransfersComponent],
  providers: [provideMockStore({ selectors: [{ selector: transfersFeature.selectTransfers, value: [t1] }] })],
});
const store = TestBed.inject(MockStore);
// change later:
store.overrideSelector(transfersFeature.selectTransfers, [t1, t2]);
store.refreshState();
// assert dispatches:
const dispatch = jest.spyOn(store, 'dispatch');
```

### Signal Store
- Inject it with real dependencies faked: `TestBed.configureTestingModule({ providers: [CartStore, { provide: CartApi, useValue: fakeApi }] })`,
  call methods, assert signals (`store.total()`).
- For `rxMethod`, drive it and assert after the fake API emits.

## Avoid
- Storing derived data in state (compute it in selectors / `withComputed`).
- Dispatching actions from reducers or effects in loops; one event can update many features.
- Subscribing to the store in services to copy state elsewhere.
- Large "generic" actions (`updateState`) that hide what happened.
