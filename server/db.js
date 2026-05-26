import { PostgresqlPersistence } from 'y-postgresql';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:JAYaliyev@localhost:5432/Doc';

// Persistencia de Yjs en PostgreSQL
export const ldb = new PostgresqlPersistence({
    connectionString
});

// Pool para consultas generales a la base de datos
const { Pool } = pg;

export const pool = new Pool({
    connectionString
});