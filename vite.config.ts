import { defineConfig } from 'vite';
// CP10: pacote dividido — Three.js (vendor, cacheável entre versões), mundo procedural, dados da campanha/história e o jogo.
// index.html carrega só o núcleo; o jogo (import dinâmico) vem em partes paralelas, nenhuma passa do limite de aviso.
export default defineConfig({
  base: './',
  build: {
    target: 'es2020', chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three/, priority: 30 },
            { name: 'campanha', test: /src[\\/](campaign[\\/]|game[\\/]campaignLayer)/, priority: 20 },
            { name: 'mundo', test: /src[\\/](world|vehicles)[\\/]/, priority: 15 },
          ],
        },
      },
    },
  },
});
