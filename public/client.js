import * as Y from 'https://jspm.dev/yjs';
import { WebsocketProvider } from 'https://jspm.dev/y-websocket';
import { QuillBinding } from 'https://jspm.dev/y-quill';

const Quill = window.Quill;
const QuillCursors = window.QuillCursors;

Quill.register('modules/cursors', QuillCursors);

// Configuración de Quill con cursores colaborativos
const editor = new Quill('#editor-container', {
    modules: {
        toolbar: [
            [{ header: [1, 2, 3, false] }],
            ['bold', 'italic', 'underline', 'strike'],        
            [{ color: [] }, { background: [] }],             
            [{ script: 'sub' }, { script: 'super' }],         
            [{ list: 'ordered' }, { list: 'bullet' }],       
            [{ align: [] }],                                 
            ['blockquote', 'code-block'],
            ['link', 'image'],                               
            ['clean']                                       
        ],
        cursors: true 
    },
    placeholder: 'Empieza a escribir algo colaborativo...',
    theme: 'snow'
});

console.log("✅ Quill con Módulo de Cursores inicializado");

// Instancia de documento Yjs y textos compartidos
const ydoc = new Y.Doc();
const ytext = ydoc.getText('contenido-quill');
const ytitle = ydoc.getText('titulo-doc'); 

// Extraer ID de la sala desde la ruta de navegación
const pathParts = window.location.pathname.split('/');
let salaId = pathParts[pathParts.length - 1] || 'sala-general';

if (salaId === 'index.html' || !salaId) {
    salaId = 'sala-general';
}

// Conectar con el servidor WebSocket
const serverIP = window.location.hostname || 'localhost';
const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
const serverPort = window.location.port;
const urlCompletaWS = serverPort 
    ? `${protocol}://${serverIP}:${serverPort}/${salaId}`
    : `${protocol}://${serverIP}/${salaId}`;

console.log(`📡 Conectando a servidor WebSocket -> ${urlCompletaWS}`);

const provider = new WebsocketProvider(
    urlCompletaWS,
    salaId,
    ydoc
);

// Vincular Quill con Yjs
const binding = new QuillBinding(ytext, editor, provider.awareness);

// Sincronizar cursores colaborativos en tiempo real
const cursorsModule = editor.getModule('cursors');

provider.awareness.on('change', () => {
    const states = provider.awareness.getStates();
    states.forEach((state, clientID) => {
        if (clientID === ydoc.clientID) return; 
        
        if (state.user && state.user.name) {
            cursorsModule.createCursor(clientID.toString(), state.user.name, state.user.color);
        } else {
            cursorsModule.removeCursor(clientID.toString());
        }
    });
});

// Sincronizar título del documento
const titleInput = document.getElementById('doc-title');

ytitle.observe(() => {
    if (titleInput.value !== ytitle.toString()) {
        titleInput.value = ytitle.toString() || 'Documento sin título';
    }
});

titleInput.addEventListener('input', () => {
    ydoc.transact(() => {
        ytitle.delete(0, ytitle.length);
        ytitle.insert(0, titleInput.value);
    });
});

provider.on('sync', (isSynced) => {
    if (isSynced && ytitle.length === 0) {
        ydoc.transact(() => {
            ytitle.insert(0, 'Documento sin título');
        });
    }
});

// Gestión visual del estado de guardado
const saveStatus = document.getElementById('save-status');
let saveStatusTimer = null;

function mostrarGuardando() {
    if (!saveStatus) return;
    clearTimeout(saveStatusTimer);
    saveStatus.textContent = 'Guardando...';
    saveStatus.className = 'visible saving';
}

function mostrarGuardado() {
    if (!saveStatus) return;
    saveStatus.textContent = 'Guardado';
    saveStatus.className = 'visible saved';
    saveStatusTimer = setTimeout(() => {
        saveStatus.className = '';
    }, 3000);
}

// Activar indicador al cambiar contenido
ydoc.on('update', (update, origin) => {
    if (origin !== provider.ws) {
        mostrarGuardando();
    }
});

// Confirmación de guardado exitoso desde WebSocket
provider.ws && provider.on('status', () => {});
const wsOriginal = provider.ws;
if (wsOriginal) {
    wsOriginal.addEventListener('message', (event) => {
        try {
            const data = JSON.parse(event.data);
            if (data && data.tipo === 'guardado') {
                mostrarGuardado();
            }
        } catch (e) {
            // Mensaje binario de Yjs (se ignora aquí)
        }
    });
}

// Generación única y aleatoria de animal anónimo para el cursor
const animalesAnonimos = ['Lobo', 'Gato', 'Zorro', 'Oso', 'Panda', 'León', 'Tigre', 'Hurón', 'Conejo', 'Koala', 'Delfín', 'Mapache', 'Búho'];
const colors = ['#30a46c', '#11a8cd', '#e5484d', '#8e4ec6', '#eb5757', '#f76b15', '#2b8a3e', '#d9480f'];

const animalesOcupados = new Set();
const coloresOcupados = new Set();

provider.awareness.getStates().forEach((state, clientID) => {
    if (clientID !== ydoc.clientID && state.user) {
        if (state.user.name) {
            const nombreAnimal = state.user.name.split(' ');
            animalesOcupados.add(nombreAnimal);
        }
        if (state.user.color) {
            coloresOcupados.add(state.user.color);
        }
    }
});

const animalesLibres = animalesAnonimos.filter(animal => !animalesOcupados.has(animal));
const coloresLibres = colors.filter(color => !coloresOcupados.has(color));

const miAnimal = animalesLibres.length > 0 
    ? animalesLibres[Math.floor(Math.random() * animalesLibres.length)]
    : animalesAnonimos[Math.floor(Math.random() * animalesAnonimos.length)];

const miColor = coloresLibres.length > 0
    ? coloresLibres[Math.floor(Math.random() * coloresLibres.length)]
    : colors[Math.floor(Math.random() * colors.length)];

const aliasCompleto = `${miAnimal} Anónimo`;

provider.awareness.setLocalStateField('user', {
    name: aliasCompleto,
    inicial: miAnimal.charAt(0),
    color: miColor
});

// Renderizar la barra superior con burbujas de avatares
const usersList = document.getElementById('users-list');

function updateUsersList() {
    if (!usersList) return;
    usersList.innerHTML = ''; 

    provider.awareness.getStates().forEach((state) => {
        if (state.user?.name && state.user?.inicial) {
            const avatar = document.createElement('div');
            avatar.className = 'user-avatar';
            avatar.textContent = state.user.inicial;
            avatar.style.backgroundColor = state.user.color;
            avatar.setAttribute('data-name', state.user.name);
            usersList.appendChild(avatar);
        }
    });
}

provider.awareness.on('change', updateUsersList);

provider.on('status', (event) => {
    console.log(`🟢 WebSocket: ${event.status}`);
});

// Enlace rápido para compartir documento
const btnShare = document.getElementById('btn-share');
if (btnShare) {
    btnShare.addEventListener('click', () => {
        const urlActual = window.location.href;
        navigator.clipboard.writeText(urlActual).then(() => {
            btnShare.textContent = '¡Copiado! ✓';
            btnShare.style.backgroundColor = '#2b8a3e';
            btnShare.style.color = '#ffffff';

            setTimeout(() => {
                btnShare.textContent = 'Compartir';
                btnShare.style.backgroundColor = '#c2e7ff';
                btnShare.style.color = '#001d35';
            }, 2000);
        }).catch(err => {
            console.error('Error al intentar copiar el enlace: ', err);
        });
    });
}

// Descargar documentos en distintos formatos
function obtenerNombreArchivo() {
    return titleInput.value.trim().replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, '').replace(/\s+/g, '_') || 'documento';
}

function descargarPDF() {
    const elemento = document.querySelector('.ql-editor');
    const opciones = {
        margin:       18,
        filename:     `${obtenerNombreArchivo()}.pdf`,
        image:        { type: 'jpeg', quality: 0.98 },
        html2canvas:  { scale: 2, useCORS: true },
        jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };
    html2pdf().set(opciones).from(elemento).save();
}

function descargarWord() {
    const htmlContenido = editor.getSemanticHtml();
    const htmlCompleto = `
      <html xmlns:o='urn:schemas-microsoft-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
      <head><meta charset="utf-8"><title>Exportar Doc</title></head>
      <body>${htmlContenido}</body>
      </html>
    `;
    
    const blob = new Blob([htmlCompleto], { type: 'application/msword' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = `${obtenerNombreArchivo()}.doc`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
}

function descargarTXT() {
    const texto = editor.getText();
    const blob = new Blob([texto], { type: 'text/plain;charset=utf-8' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = `${obtenerNombreArchivo()}.txt`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
}

const btnPdf = document.getElementById('btn-pdf');
const btnWord = document.getElementById('btn-word');
const btnTxt = document.getElementById('btn-txt');

if (btnPdf) btnPdf.addEventListener('click', descargarPDF);
if (btnWord) btnWord.addEventListener('click', descargarWord);
if (btnTxt) btnTxt.addEventListener('click', descargarTXT);

// Lógica de menús interactivos desplegables
const btnDropdown = document.getElementById('btn-dropdown');
const dropdownContent = document.getElementById('dropdown-content');

if (btnDropdown && dropdownContent) {
    btnDropdown.addEventListener('click', (e) => {
        e.stopPropagation();
        const isVisible = dropdownContent.style.display === 'block';
        dropdownContent.style.display = isVisible ? 'none' : 'block';
    });

    document.addEventListener('click', () => {
        dropdownContent.style.display = 'none';
    });
}