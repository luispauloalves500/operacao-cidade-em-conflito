# OPERAÇÃO: CIDADE EM CONFLITO

FPS policial tático em mundo aberto na cidade fictícia de Santa Guanabara. Three.js + TypeScript + Vite, build estático no GitHub Pages.

- **Jogar:** https://luispauloalves500.github.io/operacao-cidade-em-conflito/
- **GDD:** [docs/GDD.md](docs/GDD.md) · **Versão atual:** [docs/v0.7.5.md](docs/v0.7.5.md) — bairro afastado **Jardim Aurora** a oeste, ligado pela Estrada da Aurora (conjunto habitacional, praça da caixa d'água, quadra, 3 interiores, trânsito/pedestres próprios, 7ª região e marcos para o CP08) (anteriores: [v0.7.4](docs/v0.7.4.md), [v0.7.3](docs/v0.7.3.md)) · **Checkpoint:** [docs/CP07.md](docs/CP07.md) (anteriores: [CP06](docs/CP06.md), [CP05](docs/CP05.md), [CP04](docs/CP04.md), [CP03](docs/CP03.md), [CP02](docs/CP02.md), [CP01](docs/CP01.md))

## Controles
| Ação | Teclado/mouse | Gamepad |
|---|---|---|
| Mover / olhar | WASD / mouse | analógicos |
| Correr / agachar / saltar | Shift / C ou Ctrl / Espaço | L3 / B / A |
| Atirar / mirar / recarregar | botão esq. / dir. / R | RT / LT / X |
| Trocar arma (1 pistola, 2 principal, 3 menos letal) | Q, 1, 2, 3, roda | Y |
| Interagir: viatura, armário, apreender prova, imobilizar quem corre, liberar · segurar: algemar, revistar, atender vítima/refém, socorrer colega, arrombar porta | E | X |
| Ordem verbal (“Polícia! Mãos na cabeça!”) | F (a pé) | D-pad ↑ |
| Equipe: seguir / aguardar / empilhar no ponto mirado (2× = entrar) | Z / X / B | D-pad ← / D-pad → / D-pad ↓ (a pé) |
| Roda de ordens (seguir, aguardar, empilhar/entrar, me cubram, prender, granada da equipe, reagrupar) | segurar Tab + mouse | segurar LB + analógico dir. |
| Granada de luz / kit médico | G / H (a pé) | RB / R3 |
| Pausa / desempenho | Esc / F3 | Start / Select |
| **Viatura:** acelerar / frear-ré / esterçar | W / S / A-D | RT / LT / analógico |
| Freio de mão / sirene / buzina | Espaço / F / H | A / Y / L3 |
| Câmera cabine-externa / recuperar viatura | V ou C / R | B / D-pad ↓ |
| **Operação especial** (Morro do Cruzeiro) | menu principal ou pausa → “Operação especial” | idem |
| Blindado: volante ↔ posto de atirador (o motorista da equipe dirige; atire da escotilha) | T | D-pad ↑ |
| **Carreira:** loja do batalhão (no armário) · residência (cama = descansar/salvar, guarda-roupa, armário pessoal) | E | X |
| GPS até a residência · tela de carreira (exportar/importar save) | Esc → “GPS: ir para a residência” · “Carreira” | Start → idem |
| **Mundo dinâmico:** hora no HUD · dormir até 7h (cama) · mapa regional (crime/confiança/presença) | HUD · E na cama · Esc → “Carreira” → “Mapa regional” | idem · X · Start → idem |
| **Interiores** (mercadinho, padaria/bar, farmácia, prédio com 2 aptos, depósito industrial): entre andando pela porta; suba a escada do prédio | W (andar) | analógico |
| Eventos de rua (briga, veículo suspeito, ferido, perturbação, roubo dentro da loja) · Setor Industrial ao sul | F / segurar E · siga as avenidas para o sul | D-pad ↑ / X |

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
