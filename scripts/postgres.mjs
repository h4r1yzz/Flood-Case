import pg from 'pg';

export function postgresDatabase(connectionString) {
  const pool = new pg.Pool({ connectionString });
  function prepare(sql, values = []) {
    let index = 0;
    const query = sql.replaceAll('?', () => '$' + ++index)
      .replace('max(observed_at, coalesce(cleared_at, 0))', 'greatest(observed_at, coalesce(cleared_at, 0))')
      .replace('min(first_at,', 'least(first_at,')
      .replace('max(observed_at,', 'greatest(observed_at,');
    const execute = (client = pool) => client.query({
      text: query,
      values,
      types: { getTypeParser: (oid, format) => oid === 20 ? Number : pg.types.getTypeParser(oid, format) },
    });
    return {
      bind: (...parameters) => prepare(sql, parameters),
      execute,
      first: async () => (await execute()).rows[0] ?? null,
      all: async () => ({ results: (await execute()).rows }),
      run: async () => ({ meta: { changes: (await execute()).rowCount } }),
    };
  }

  return {
    prepare,
    async moderationBatch(statements, observationId, incidentId, version) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('LOCK TABLE public.incidents, public.observations IN SHARE ROW EXCLUSIVE MODE');
        const { rows: [{ allowed }] } = await client.query(`
          SELECT ($1::text IS NULL OR EXISTS (
            SELECT 1 FROM public.observations WHERE id = $1 AND status = 'pending'
          )) AND ($2::text IS NULL OR EXISTS (
            SELECT 1 FROM public.incidents WHERE id = $2 AND version = $3 AND status <> 'hidden'
          )) AS allowed`, [observationId, incidentId, version]);
        if (allowed) {
          for (const statement of statements) await statement.execute(client);
        }
        await client.query('COMMIT');
        return allowed;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
