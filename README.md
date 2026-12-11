# OPERAÇÃO: CIDADE EM CONFLITO

FPS policial tático em mundo aberto na cidade fictícia de Santa Guanabara. Three.js + TypeScript + Vite, build estático no GitHub Pages.

- **Jogar:** https://luispauloalves500.github.io/operacao-cidade-em-conflito/
- **GDD:** [docs/GDD.md](docs/GDD.md) · **Checkpoint atual:** [docs/CP02.md](docs/CP02.md) (anterior: [CP01](docs/CP01.md))

## Controles
| Ação | Teclado/mouse | Gamepad |
|---|---|---|
| Mover / olhar | WASD / mouse | analógicos |
| Correr / agachar / saltar | Shift / C ou Ctrl / Espaço | L3 / B / A |
| Atirar / mirar / recarregar | botão esq. / dir. / R | RT / LT / X |
| Trocar arma | Q, 1, 2, roda | Y |
| Entrar/sair da viatura | E | X |
| Pausa / desempenho | Esc / F3 | Start / Select |
| **Viatura:** acelerar / frear-ré / esterçar | W / S / A-D | RT / LT / analógico |
| Freio de mão / sirene / buzina | Espaço / F / H | A / Y / L3 |
| Câmera cabine-externa / recuperar viatura | V ou C / R | B / D-pad ↓ |

## Desenvolvimento
```bash
npm ci
npm run dev        # servidor local
npm test           # testes unitários
npm run build      # build de produção (dist/)
npm run smoke      # smoke test headless sobre o build (BASE_URL=... para testar o Pages)
```
URL `?preset=baixo|medio|alto|ultra` força um perfil; `?bench=20` roda o benchmark automaticamente.

Todos os nomes, lugares, marcas, armas e personagens são fictícios. Gráficos e sons são gerados em código.
