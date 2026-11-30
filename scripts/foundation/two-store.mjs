// The "two-store test" helper (canon D09-033): proves the query layer's store scope by CONSTRUCTION, not by reading code.
// Vendored with the ops scripts; a consumer's test imports it (template: docs/standard/tenant-isolation.md).
//
//   await assertTenantIsolation({
//     createStore: async (label) => storeId,           // fixture: a real store row, label 'A' / 'B'
//     seed: async (storeId) => void,                   // at least one row of the thing under test for that store
//     read: async (storeId) => rows,                   // THROUGH THE LAYER, as that store
//     ownerOf: (row) => storeId,                       // which store owns a returned row
//   });
//
// MUTATION CONTRACT: delete the scope from the layer (drop the `store_id = ?` injection) and this must go red. Run that mutation once when you
// write the test and keep the proof in the PR; `assertTenantIsolation` also refuses a vacuous pass (a read that returns nothing proves nothing).
export async function assertTenantIsolation({ createStore, seed, read, ownerOf }) {
  const a = await createStore('A');
  const b = await createStore('B');
  if (a === b || a == null || b == null) throw new Error('two-store: createStore must return two distinct store ids');
  await seed(a);
  await seed(b);
  for (const [me, other] of [[a, b], [b, a]]) {
    const rows = await read(me);
    if (!rows.length) throw new Error(`two-store: read as ${me} returned no rows; the test is vacuous (seed must create rows the layer returns)`);
    const leaked = rows.filter((r) => ownerOf(r) === other);
    if (leaked.length) throw new Error(`two-store: read as ${me} returned ${leaked.length} row(s) owned by ${other}: the store scope is missing or bypassed`);
    const foreign = rows.filter((r) => ownerOf(r) !== me);
    if (foreign.length) throw new Error(`two-store: read as ${me} returned ${foreign.length} row(s) owned by neither store`);
  }
}

/** An unresolved store id must THROW (or 404), never default to the first store. `read` is the layer entry point; each bad id must reject. */
export async function assertUnresolvedStoreThrows(read, badIds = [undefined, null, '', 'no-such-store']) {
  for (const id of badIds) {
    let rows;
    try { rows = await read(id); } catch { continue; }
    throw new Error(`two-store: read as ${JSON.stringify(id)} did not throw (returned ${Array.isArray(rows) ? rows.length : typeof rows} result): an unresolved store must throw/404, never default`);
  }
}
