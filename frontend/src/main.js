import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/main.css';
import './styles/modulos.css';
import './styles/viguetas.css';
import './styles/linea.css';
import './styles/gestion.css';
import './styles/operaciones.css';
import './styles/comercial.css';
import { iniciarRouter } from './router.js';

iniciarRouter(document.querySelector('#app'));
