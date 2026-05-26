import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs'; 
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import { pool } from './db.js';

const app = express();
const server = http.createServer(app);

const rootDir = process.cwd();
const publicPath = path.join(rootDir, 'public');

app.use(express.json());

// Ruta para la pantalla de inicio (mis documentos)
app.get('/', (req, res) => { res.sendFile(path.join(publicPath, 'home.html')); });

// Servir recursos estáticos desactivando el index automático
app.use(express.static(publicPath, { index: false }));

// Ruta del editor colaborativo de documentos
app.get('/doc/:salaId', (req, res) => { res.sendFile(path.join(publicPath, 'index.html')); });

// API para obtener la lista de documentos registrados
app.get('/api/documentos', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT sala_id, titulo, actualizado_en 
             FROM documentos 
             ORDER BY actualizado_en DESC`
        );
        res.json(result.rows);
    } catch (e) {
        console.error('[ERROR] Error obteniendo lista de documentos:', e.message);
        res.status(500).json({ error: 'Error al obtener documentos' });
    }
});

// API para crear un nuevo documento con un ID dinámico
app.post('/api/documentos', async (req, res) => {
    try {
        const { titulo = 'Documento sin título' } = req.body;
        const salaId = `doc-${Date.now()}`;
        await pool.query(
            `INSERT INTO documentos (sala_id, titulo, actualizado_en) 
             VALUES ($1, $2, CURRENT_TIMESTAMP)
             ON CONFLICT (sala_id) DO NOTHING`,
            [salaId, titulo]
        );
        res.json({ salaId, titulo });
    } catch (e) {
        console.error('[ERROR] Error creando documento:', e.message);
        res.status(500).json({ error: 'Error al crear documento' });
    }
});

server.listen(3000, () => {
    console.log('Servidor iniciado en el puerto 3000');
    console.log('Localhost: http://localhost:3000');
});

const wss = new WebSocketServer({ server });
const docs = new Map();
const loadingDocs = new Map();
const saveDebounceTimers = new Map();

// Guardar el estado Yjs del documento en la base de datos PostgreSQL
async function guardarEnPostgres(salaId, ydoc, ws = null) {
    try {
        const estadoCompleto = Y.encodeStateAsUpdate(ydoc);
        
        // Evitar guardar actualizaciones vacías o corruptas
        if (estadoCompleto.byteLength <= 2) {
            console.log(`[WARN] Paquete vacío ignorado en sala "${salaId}" (${estadoCompleto.byteLength} bytes).`);
            return;
        }

        const bufferData = Buffer.from(estadoCompleto);

        // Extraer título del documento Yjs
        let titulo = 'Documento sin título';
        try {
            const ytitle = ydoc.getText('titulo-doc');
            if (ytitle && ytitle.length > 0) {
                titulo = ytitle.toString();
            }
        } catch (e) { /* no existe el campo en el doc */ }
        
        await pool.query(`
            INSERT INTO documentos (sala_id, titulo, contenido_yjs, actualizado_en) 
            VALUES ($1, $2, $3, CURRENT_TIMESTAMP) 
            ON CONFLICT (sala_id) 
            DO UPDATE SET titulo = $2, contenido_yjs = $3, actualizado_en = CURRENT_TIMESTAMP
        `, [salaId, titulo, bufferData]);
        
        console.log(`[INFO] Documento guardado: "${salaId}" (${bufferData.length} bytes) | Título: "${titulo}"`);

        // Notificar confirmación de guardado al cliente
        if (ws && ws.readyState === 1) {
            ws.send(JSON.stringify({ tipo: 'guardado' }));
        }
    } catch (e) {
        console.error(`[ERROR] Error al guardar en Postgres para la sala "${salaId}":`, e.message);
    }
}

// Planificar el guardado retrasando el proceso para optimizar la base de datos
function programarGuardado(salaId, ydoc, ws = null) {
    if (saveDebounceTimers.has(salaId)) {
        clearTimeout(saveDebounceTimers.get(salaId));
    }
    const timer = setTimeout(async () => {
        saveDebounceTimers.delete(salaId);
        await guardarEnPostgres(salaId, ydoc, ws);
    }, 1000);
    saveDebounceTimers.set(salaId, timer);
}

// Guardar de forma inmediata ante un vaciado de la RAM por desconexión completa
async function flushGuardado(salaId, ydoc) {
    if (saveDebounceTimers.has(salaId)) {
        clearTimeout(saveDebounceTimers.get(salaId));
        saveDebounceTimers.delete(salaId);
        await guardarEnPostgres(salaId, ydoc);
    }
}

wss.on('connection', async (ws, req) => {
    let salaId = 'sala-general';

    // Parseo de la sala desde la ruta del WebSocket
    try {
        if (req && req.url) {
            const urlFalsa = new URL(req.url, 'http://localhost:3000');
            const partes = urlFalsa.pathname.split('/').filter(Boolean);
            
            if (partes.length > 0) {
                if (partes[0] === 'doc' && partes.length > 1) {
                    salaId = partes[1];
                } else {
                    salaId = partes[partes.length - 1];
                }
            }
        }
    } catch (err) {
        salaId = 'sala-general';
    }

    ws.salaId = salaId;
    console.log(`[INFO] Cliente conectado a la sala: "${salaId}"`);

    try {
        let currentDoc;

        // Inicializar documento en RAM cargando historial de la base de datos
        if (docs.has(salaId)) {
            currentDoc = docs.get(salaId);
        } else {
            if (loadingDocs.has(salaId)) {
                currentDoc = await loadingDocs.get(salaId);
            } else {
                const loadPromise = (async () => {
                    const doc = new Y.Doc();
                    docs.set(salaId, doc);

                    console.log(`[INFO] Inicializando contenedor RAM para la sala: "${salaId}"`);

                    try {
                        console.log(`[INFO] Buscando historial de "${salaId}" en la base de datos...`);
                        const dbResult = await pool.query('SELECT contenido_yjs FROM documentos WHERE sala_id = $1', [salaId]);
                        
                        if (dbResult.rows.length > 0 && dbResult.rows[0].contenido_yjs) {
                            const datosBinarios = Buffer.from(dbResult.rows[0].contenido_yjs);
                            if (datosBinarios.length > 0) {
                                Y.applyUpdate(doc, datosBinarios);
                                console.log(`[INFO] Cargados ${datosBinarios.length} bytes desde la base de datos para la sala "${salaId}"`);
                            }
                        } else {
                            console.log(`[INFO] No se encontraron registros para la sala "${salaId}". Se iniciará limpia.`);
                        }
                    } catch (e) {
                        console.error(`[ERROR] Error al leer la sala "${salaId}" de Postgres:`, e.message);
                    }

                    // Escuchar cambios locales para planificar el guardado automático
                    doc.on('update', (update, origin) => {
                        programarGuardado(salaId, doc, origin instanceof Object ? origin : null);
                    });

                    loadingDocs.delete(salaId);
                    return doc;
                })();

                loadingDocs.set(salaId, loadPromise);
                currentDoc = await loadPromise;
            }
        }

        // Sincronización inicial del cliente (paso 1 del protocolo Yjs)
        if (ws.readyState === 1) {
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, 0); 
            syncProtocol.writeSyncStep1(encoder, currentDoc);
            ws.send(encoding.toUint8Array(encoder));
        }

        // Procesar mensajes en tiempo real (Sync y Awareness)
        ws.on('message', async (message) => {
            try {
                const arrayMsg = new Uint8Array(message);

                if (arrayMsg.length > 0) {
                    const messageType = arrayMsg[0];
                    if (messageType === 0) { 
                        const encoder = encoding.createEncoder();
                        const decoder = decoding.createDecoder(arrayMsg);
                        decoding.readVarUint(decoder); 
                        
                        encoding.writeVarUint(encoder, 0); 
                        syncProtocol.readSyncMessage(decoder, encoder, currentDoc, ws);
                        
                        if (encoding.length(encoder) > 1) {
                            ws.send(encoding.toUint8Array(encoder));
                        }
                        
                        // Retransmitir actualizaciones a otros clientes en la misma sala
                        const syncType = arrayMsg[1];
                        if (syncType === 1 || syncType === 2) {
                            wss.clients.forEach(client => {
                                if (client !== ws && client.readyState === 1 && client.salaId === salaId) {
                                    client.send(message);
                                }
                            });
                        }
                    } else if (messageType === 1) { 
                        // Retransmitir Awareness (cursores)
                        wss.clients.forEach(client => {
                            if (client !== ws && client.readyState === 1 && client.salaId === salaId) {
                                client.send(message);
                            }
                        });
                    }
                }
            } catch (err) {
                console.error(`[ERROR] Error procesando mensaje en sala "${salaId}":`, err.message);
            }
        });

        // Limpieza de memoria al cerrar la conexión
        ws.on('close', async () => {
            console.log(`[INFO] Cliente desconectado de la sala: "${salaId}"`);
            
            const clientesActivosEnSala = Array.from(wss.clients).filter(
                client => client.salaId === salaId && client.readyState === 1
            );
            
            if (clientesActivosEnSala.length === 0) {
                await flushGuardado(salaId, currentDoc);
                docs.delete(salaId);
                console.log(`[INFO] Sala "${salaId}" desalojada de la RAM por inactividad.`);
            }
        });

    } catch (errorGlobal) {
        console.error('[ERROR] Error en el servidor WebSocket:', errorGlobal.message);
    }
});

console.log('Servidor Yjs y sincronización de base de datos inicializados correctamente.');