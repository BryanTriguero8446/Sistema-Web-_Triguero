import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    server: {
      port: 5173,
      proxy: {
        // En desarrollo, /api se redirige al backend Spring Boot.
        '/api': {
          target: env.VITE_BACKEND_URL || 'http://localhost:8080',
          changeOrigin: true,
          // Para el navegador la API es del mismo origen; se quita Origin para que
          // el CORS del backend no rechace el puerto que Vite haya tomado.
          configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
        },
      },
    },
    build: {
      target: 'es2022',
    },
  };
});
