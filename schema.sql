-- Estructura de la base de datos para el Editor Colaborativo

CREATE TABLE IF NOT EXISTS usuarios (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    color_preferido VARCHAR(7),
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS documentos (
    sala_id VARCHAR(100) PRIMARY KEY,
    titulo VARCHAR(255) DEFAULT 'Documento sin título',
    contenido_text TEXT,
    contenido_yjs BYTEA,
    creado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
